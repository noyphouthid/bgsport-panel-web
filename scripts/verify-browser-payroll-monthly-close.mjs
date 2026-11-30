// Local browser verification with mocked Supabase data; no production writes.
// node scripts/verify-browser-payroll-monthly-close.mjs /path/to/playwright/test.mjs
import assert from "node:assert/strict";
import XLSX from "xlsx";
import { calculatePayroll } from "../lib/payroll-demo.ts";

const { chromium, expect } = await import(process.argv[2] || "playwright/test");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const base = process.env.TEST_BASE_URL || "http://localhost:3000";
const user = { id: "00000000-0000-4000-8000-000000000001", email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
const profile = { ...user, auth_user_id: user.id, full_name: "QA Accountant", role: "superadmin", is_active: true, permission_settings: {} };
const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, token_type: "bearer", user };
const first = {
  id: "11111111-1111-4111-8111-111111111111", employee_code: "PT01", full_name: "Employee One", department: "Production", position: "Staff",
  working_days: 26, overtime_hours: 1.5, base_salary: 3990000, overtime_rate: 19183,
  attendance_bonus: 50000, commission: 10000, allowance: 20000, late_penalty: 1000,
  leave_penalty: 2000, social_security: 3000, tax: 4000, other_deduction: 5000, is_active: true,
};
const second = { ...first, id: "22222222-2222-4222-8222-222222222222", employee_code: "PT02", full_name: "Employee Two" };
const inactive = { ...first, id: "33333333-3333-4333-8333-333333333333", employee_code: "PT03", full_name: "Inactive Employee", is_active: false };
const templates = [first, second, inactive];
const periods = new Map([
  ["2026-10", { month_key: "2026-10", status: "closed", draft_employees: structuredClone(templates) }],
  ["2026-11", { month_key: "2026-11", status: "draft", draft_employees: structuredClone(templates) }],
]);
const initialRun = { id: "oct-r1", month_key: "2026-10", revision: 1, payment_date: "2026-11-02", closed_at: "2026-11-01T12:00:00Z", closed_by_name: "QA Accountant", entries: templates.filter(row => row.is_active).map(calculatePayroll) };
const runs = [structuredClone(initialRun)];
const writes = [];
let failSave = false, holdSave = false, releaseSave;
let missingCancel = false, failCancel = false, holdCancel = false, releaseCancel;
let missingReclose = false, failReclose = false, holdReclose = false, releaseReclose;
let failClose = false, holdClose = false, releaseClose;
let missingRecovery = false;
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Vientiane" });
  await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session });
  await context.route(`${backend.origin}/**`, async route => {
    const request = route.request(), url = new URL(request.url()), table = url.pathname.split("/").pop();
    let data = [];
    if (url.pathname.includes("/rpc/")) {
      assert.equal(request.method(), "POST");
      assert.ok(["save_payroll_month_employees", "reopen_payroll_month", "close_payroll_month", "close_payroll_month_with_restored_employees", "cancel_payroll_run_employee", "reclose_payroll_run_employee"].includes(table), `Unexpected RPC: ${table}`);
      const body = request.postDataJSON();
      writes.push({ name: table, body });
      const month = body.p_month_key;
      if (table === "save_payroll_month_employees") {
        assert.notEqual(periods.get(month)?.status, "closed", "Closed months cannot be edited");
        assert.equal(body.p_employees.length, 1, "Edit saves only the selected employee");
        if (failSave) {
          await route.fulfill({ status: 403, json: { message: "Payroll permission denied" } });
          return;
        }
        if (holdSave) await new Promise(resolve => { releaseSave = resolve; });
        const period = periods.get(month) ?? { month_key: month, status: "draft", draft_employees: structuredClone(templates) };
        const [employee] = body.p_employees;
        period.draft_employees = period.draft_employees.map(row => row.id === employee.id ? employee : row);
        periods.set(month, period);
      } else if (table === "reopen_payroll_month") {
        periods.get(month).status = "draft";
      } else if (table === "close_payroll_month" || table === "close_payroll_month_with_restored_employees") {
        if (table === "close_payroll_month_with_restored_employees" && missingRecovery) {
          await route.fulfill({ status: 404, json: { message: "Could not find public.close_payroll_month_with_restored_employees in the schema cache" } });
          return;
        }
        if (failClose) {
          await route.fulfill({ status: 403, json: { message: "Payroll close denied" } });
          return;
        }
        if (holdClose) await new Promise(resolve => { releaseClose = resolve; });
        const period = periods.get(month);
        assert.equal(period.status, "draft");
        assert.deepEqual(body.p_expected_employees, period.draft_employees, "Close uses the refreshed saved draft");
        assert.match(body.p_payment_date, /^\d{4}-\d{2}-\d{2}$/);
        const monthRuns = runs.filter(run => run.month_key === month).sort((a, b) => b.revision - a.revision);
        const revision = (monthRuns[0]?.revision ?? 0) + 1;
        if (table === "close_payroll_month_with_restored_employees") {
          assert.equal(body.p_expected_run_id, monthRuns[0].id);
          for (const id of body.p_restore_employee_ids) {
            assert.ok(monthRuns[0].entries.some(entry => entry.id === id && entry.cancelled_at));
            assert.ok(period.draft_employees.some(entry => entry.id === id && !entry.is_active));
          }
          period.draft_employees = period.draft_employees.map(employee => body.p_restore_employee_ids.includes(employee.id) ? { ...employee, is_active: true } : employee);
        }
        runs.push({ ...initialRun, id: `${month}-r${revision}`, month_key: month, revision, payment_date: body.p_payment_date,
          entries: period.draft_employees.filter(row => row.is_active).map(calculatePayroll) });
        period.status = "closed";
      } else if (table === "reclose_payroll_run_employee") {
        if (missingReclose || failReclose) {
          await route.fulfill({ status: missingReclose ? 404 : 409, json: { message: missingReclose
            ? "Could not find public.reclose_payroll_run_employee in the schema cache" : "Payroll changed; refresh and review before continuing" } });
          return;
        }
        if (holdReclose) await new Promise(resolve => { releaseReclose = resolve; });
        const period = periods.get(month);
        assert.equal(period.status, "closed");
        const latest = runs.filter(run => run.month_key === month).sort((a, b) => b.revision - a.revision)[0];
        assert.equal(body.p_expected_run_id, latest.id);
        const selected = latest.entries.find(row => row.id === body.p_employee_id);
        assert.ok(selected?.cancelled_at);
        const entries = latest.entries.map(row => {
          const entry = { ...row, payment_date: row.payment_date ?? latest.payment_date };
          if (row.id !== selected.id) return entry;
          delete entry.cancelled_at; delete entry.cancelled_by_name; delete entry.cancelled_by_user_id;
          return { ...entry, payment_date: body.p_payment_date, reclosed_at: "2026-12-01T05:00:00Z", reclosed_by_name: profile.full_name, reclosed_by_user_id: user.id };
        });
        runs.push({ ...latest, id: `${month}-r${latest.revision + 1}`, revision: latest.revision + 1,
          payment_date: body.p_payment_date, closed_at: "2026-12-01T05:00:00Z", closed_by_name: profile.full_name, entries });
        period.draft_employees = period.draft_employees.map(row => row.id === selected.id ? { ...row, is_active: true } : row);
      } else {
        if (missingCancel || failCancel) {
          await route.fulfill({ status: missingCancel ? 404 : 403, json: { message: missingCancel
            ? "Could not find public.cancel_payroll_run_employee in the schema cache" : "Payroll cancellation denied" } });
          return;
        }
        if (holdCancel) await new Promise(resolve => { releaseCancel = resolve; });
        const period = periods.get(month);
        assert.equal(period.status, "closed");
        const latest = runs.filter(run => run.month_key === month).sort((a, b) => b.revision - a.revision)[0];
        assert.equal(body.p_expected_run_id, latest.id, "Cancellation checks the displayed revision");
        const selected = latest.entries.find(row => row.id === body.p_employee_id);
        assert.ok(selected && !selected.cancelled_at);
        const entries = latest.entries.map(row => row.id === selected.id
          ? { ...row, cancelled_at: "2026-12-01T05:00:00Z", cancelled_by_name: profile.full_name, cancelled_by_user_id: user.id } : row);
        runs.push({ ...latest, id: `${month}-r${latest.revision + 1}`, revision: latest.revision + 1, entries });
        period.draft_employees = period.draft_employees.map(row => row.id === selected.id ? { ...row, is_active: false } : row);
      }
      await route.fulfill({ json: null });
      return;
    }
    if (url.pathname.startsWith("/rest/v1/")) assert.equal(request.method(), "GET", "No direct table mutations");
    if (url.pathname === "/auth/v1/user") data = user;
    else if (table === "users") data = [profile];
    else if (table === "payroll_employees") data = structuredClone(templates);
    else if (table === "payroll_months") {
      const month = url.searchParams.get("month_key")?.replace(/^eq\./, "");
      data = month ? (periods.has(month) ? [periods.get(month)] : []) : [...periods.values()];
    } else if (table === "payroll_runs") {
      const month = url.searchParams.get("month_key")?.replace(/^eq\./, "");
      const id = url.searchParams.get("id")?.replace(/^eq\./, "");
      data = runs.filter(run => (!month || run.month_key === month) && (!id || run.id === id)).sort((a, b) => b.revision - a.revision);
      if (url.searchParams.get("payroll_months.status") === "eq.closed") {
        data = data.filter(run => periods.get(run.month_key)?.status === "closed")
          .map(run => ({ ...run, payroll_months: { status: "closed" } }));
      }
    }
    if (request.headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] ?? null;
    await route.fulfill({ json: data });
  });
  await context.route("**/api/**", route => route.fulfill({ json: { counts: {} } }));
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-12-01T05:00:00Z"));
  await page.goto(`${base}/payroll/monthly-close?month=2026-11`, { waitUntil: "networkidle" });
  const edit = name => page.getByRole("button", { name: `ແກ້ໄຂເງິນເດືອນ ${name}`, exact: true });
  const row = name => page.getByRole("row").filter({ hasText: name });
  const dialog = page.getByRole("dialog", { name: "ແກ້ໄຂເງິນເດືອນ", exact: true });
  const save = () => dialog.getByRole("button", { name: "ບັນທຶກການແກ້ໄຂ", exact: true });
  await expect(edit(first.full_name)).toBeEnabled();
  await expect(page.getByText(inactive.full_name, { exact: true })).toHaveCount(0);
  await expect(row(first.full_name)).toContainText("4,083,774.5");

  // Cancel and Escape discard changes; reopening the form restores saved values.
  await edit(first.full_name).click();
  await expect(save()).toBeDisabled();
  await expect(dialog.getByLabel("ເງິນເດືອນພື້ນຖານ", { exact: true })).toHaveValue("3990000");
  await dialog.getByLabel("ເງິນເດືອນພື້ນຖານ", { exact: true }).fill("4200000");
  await dialog.getByRole("button", { name: "ຍົກເລີກ", exact: true }).click();
  assert.equal(writes.length, 0);
  await expect(row(first.full_name)).toContainText("4,083,774.5");
  await edit(first.full_name).click();
  await expect(dialog.getByLabel("ເງິນເດືອນພື້ນຖານ", { exact: true })).toHaveValue("3990000");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await edit(first.full_name).click();
  for (const value of ["-1", "0.001", "1000000000000"]) {
    await dialog.getByLabel("ເງິນເດືອນພື້ນຖານ", { exact: true }).fill(value);
    await save().click();
    assert.equal(writes.length, 0, "Invalid amounts must not be submitted");
    await expect(dialog).toBeVisible();
  }
  const edits = [
    ["ມື້ເຮັດວຽກ", "working_days", 25], ["ເງິນເດືອນພື້ນຖານ", "base_salary", 4200000],
    ["ເບ້ຍຂະຫຍັນ", "attendance_bonus", 60000], ["ຄອມມິດຊັນ", "commission", 20000],
    ["ເງິນເພີ່ມ / ຄ່າຊ່ວຍເຫຼືອ", "allowance", 30000], ["ອັດຕາ OT / ຊົ່ວໂມງ (₭)", "overtime_rate", 20000],
    ["ຊົ່ວໂມງ OT ລວມ", "overtime_hours", 2.5], ["ຫັກມາສາຍ", "late_penalty", 1500],
    ["ຫັກລາຂາດ", "leave_penalty", 2500], ["ປະກັນສັງຄົມ", "social_security", 3500],
    ["ພາສີ", "tax", 4500], ["ລາຍການຫັກອື່ນ", "other_deduction", 5500],
  ];
  for (const [label, , value] of edits) await dialog.getByLabel(label, { exact: true }).fill(String(value));
  await expect(dialog.getByText("₭ 4,342,500", { exact: true })).toBeVisible();
  failSave = true;
  await save().click();
  await expect(dialog.getByRole("alert")).toHaveText("Payroll permission denied");
  await expect(save()).toBeEnabled();
  assert.deepEqual(periods.get("2026-11").draft_employees, templates, "Failed save preserves the saved draft");

  // A pending save disables edits, cancellation and duplicate submission.
  failSave = false; holdSave = true;
  await save().click();
  await expect(dialog.getByRole("button", { name: "ກຳລັງບັນທຶກ...", exact: true })).toBeDisabled();
  await expect(dialog.getByLabel("ເງິນເດືອນພື້ນຖານ", { exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "ຍົກເລີກ", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect.poll(() => typeof releaseSave).toBe("function");
  releaseSave(); holdSave = false;
  await expect(dialog).toHaveCount(0);
  await expect(row(first.full_name)).toContainText("4,342,500");
  const updated = { ...first, ...Object.fromEntries(edits.map(([, key, value]) => [key, value])) };
  assert.deepEqual(periods.get("2026-11").draft_employees, [updated, second, inactive]);
  assert.equal(writes.at(-1).body.p_month_key, "2026-11");
  await page.reload({ waitUntil: "networkidle" });
  await expect(row(first.full_name)).toContainText("4,342,500");

  // Closed history is read-only until reopened; saving and reclosing keeps revision 1.
  await page.getByLabel("ເດືອນເງິນເດືອນ", { exact: true }).selectOption("2026-10");
  await expect(edit(first.full_name)).toBeDisabled();
  await expect(row(first.full_name)).toContainText("4,083,774.5");
  page.once("dialog", prompt => prompt.accept());
  await page.getByRole("button", { name: "ເປີດເດືອນນີ້ອີກຄັ້ງ", exact: true }).click();
  await expect(edit(first.full_name)).toBeEnabled();
  await edit(first.full_name).click();
  await dialog.getByLabel("ເງິນເດືອນພື້ນຖານ", { exact: true }).fill("4300000");
  await save().click();
  await expect(dialog).toHaveCount(0);
  await expect(row(first.full_name)).toContainText("4,393,774.5");
  // The primary close action opens a payment-date dialog before any write.
  const closeDialog = page.getByRole("dialog", { name: "ປິດຍອດເງິນເດືອນ", exact: true });
  const confirmClose = () => closeDialog.getByRole("button", { name: "ຢືນຢັນປິດຍອດ", exact: true });
  const beforeCloseWrites = writes.length;
  await page.getByRole("button", { name: "ຢືນຢັນປິດຍອດ", exact: true }).click();
  await expect(closeDialog).toBeVisible();
  await expect(closeDialog.getByLabel("ວັນທີຊຳລະ", { exact: true })).toHaveValue("");
  await expect(confirmClose()).toBeDisabled();
  await closeDialog.getByRole("button", { name: "ເລືອກວັນທີມື້ນີ້", exact: true }).click();
  await expect(closeDialog.getByLabel("ວັນທີຊຳລະ", { exact: true })).toHaveValue("2026-12-01");
  await expect(closeDialog).toContainText("8,477,549");
  assert.equal(writes.length, beforeCloseWrites, "Opening the payment picker must not close the month");
  if (process.env.PAYROLL_QA_SCREENSHOT) await page.screenshot({ path: process.env.PAYROLL_QA_SCREENSHOT });
  await closeDialog.getByRole("button", { name: "ຍົກເລີກ", exact: true }).click();
  await expect(closeDialog).toHaveCount(0);
  assert.equal(writes.length, beforeCloseWrites);
  await page.getByRole("button", { name: "ຢືນຢັນປິດຍອດ", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(closeDialog).toHaveCount(0);
  await page.getByRole("button", { name: "ຢືນຢັນປິດຍອດ", exact: true }).click();
  await closeDialog.getByLabel("ວັນທີຊຳລະ", { exact: true }).fill("");
  await expect(confirmClose()).toBeDisabled();
  await closeDialog.getByLabel("ວັນທີຊຳລະ", { exact: true }).fill("2026-12-03");
  failClose = true;
  await confirmClose().click();
  await expect(closeDialog.getByRole("alert")).toHaveText("Payroll close denied");
  await expect(closeDialog.getByLabel("ວັນທີຊຳລະ", { exact: true })).toHaveValue("2026-12-03");
  failClose = false; holdClose = true;
  await confirmClose().click();
  await expect(closeDialog.getByLabel("ວັນທີຊຳລະ", { exact: true })).toBeDisabled();
  await expect(closeDialog.getByRole("button", { name: "ຍົກເລີກ", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(closeDialog).toBeVisible();
  await expect.poll(() => typeof releaseClose).toBe("function");
  releaseClose(); holdClose = false;
  await expect(closeDialog).toHaveCount(0);
  await expect(edit(first.full_name)).toBeDisabled();
  assert.deepEqual(runs[0], initialRun, "The original closed snapshot remains unchanged");
  assert.equal(runs.at(-1).revision, 2);
  assert.equal(runs.at(-1).entries[0].base_salary, 4300000);
  assert.equal(runs.at(-1).payment_date, "2026-12-03");
  await expect(row(first.full_name)).toContainText("ວັນທີຊຳລະ 2026-12-03");
  assert.deepEqual(periods.get("2026-11").draft_employees, [updated, second, inactive], "Editing October preserves November");

  // A new month can edit seeded employees, including at a narrow mobile viewport.
  await page.getByLabel("ເດືອນເງິນເດືອນ", { exact: true }).selectOption("2026-12");
  await expect(edit(second.full_name)).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await edit(second.full_name).click();
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390, "Editor fits the mobile viewport");
  await dialog.getByLabel("ເງິນເດືອນພື້ນຖານ", { exact: true }).fill("4500000");
  await save().click();
  await expect(dialog).toHaveCount(0);
  await expect(row(second.full_name)).toContainText("4,593,774.5");
  assert.equal(writes.at(-1).body.p_month_key, "2026-12");
  assert.deepEqual(periods.get("2026-12").draft_employees[0], first);

  // Cancellation is available per person only in a closed month, with explicit
  // confirmation, a schema hint, failure recovery, and pending-action protection.
  const cancel = name => page.getByRole("button", { name: `ຍົກເລີກເງິນເດືອນ ${name}`, exact: true });
  await expect(cancel(first.full_name)).toHaveCount(0);
  await page.getByLabel("ເດືອນເງິນເດືອນ", { exact: true }).selectOption("2026-10");
  await expect(cancel(first.full_name)).toBeEnabled();
  const beforeCancellation = structuredClone(runs.at(-1));
  const writeCount = writes.length;
  page.once("dialog", prompt => {
    assert.ok(prompt.message().includes(first.full_name));
    assert.ok(prompt.message().includes("4,393,774.5"));
    return prompt.dismiss();
  });
  await cancel(first.full_name).click();
  assert.equal(writes.length, writeCount, "Dismissing confirmation performs no write");
  missingCancel = true;
  page.once("dialog", prompt => prompt.accept());
  await cancel(first.full_name).click();
  await expect(page.getByRole("alert").filter({ hasText: "20261201_cancel_payroll_run_employee.sql" })).toBeVisible();
  missingCancel = false; failCancel = true;
  page.once("dialog", prompt => prompt.accept());
  await cancel(first.full_name).click();
  await expect(page.getByRole("alert").filter({ hasText: "Payroll cancellation denied" })).toBeVisible();
  await expect(cancel(first.full_name)).toBeEnabled();
  assert.deepEqual(runs.at(-1), beforeCancellation, "Failed cancellation leaves history unchanged");
  failCancel = false; holdCancel = true;
  page.once("dialog", prompt => prompt.accept());
  await cancel(first.full_name).click();
  await expect(cancel(first.full_name)).toBeDisabled();
  await expect(cancel(second.full_name)).toBeDisabled();
  await expect(page.getByLabel("ເດືອນເງິນເດືອນ", { exact: true })).toBeDisabled();
  await expect.poll(() => typeof releaseCancel).toBe("function");
  releaseCancel(); holdCancel = false;
  await expect(row(first.full_name)).toContainText("ຍົກເລີກແລ້ວ");
  await expect(row(first.full_name)).toContainText(profile.full_name);
  await expect(cancel(first.full_name)).toHaveCount(0);
  await expect(cancel(second.full_name)).toBeEnabled();
  await expect(page.getByText("ເງິນສຸດທິທັງເດືອນ", { exact: true }).locator("..")).toContainText("4,083,774.5");
  await expect(page.getByText("ພະນັກງານທັງໝົດ", { exact: true }).locator("..")).toContainText("1 ຄົນ");
  assert.deepEqual(runs[0], initialRun);
  const octoberRuns = runs.filter(run => run.month_key === "2026-10");
  assert.deepEqual(octoberRuns[1], beforeCancellation, "Cancellation preserves the preceding revision");
  assert.deepEqual(periods.get("2026-11").draft_employees, [updated, second, inactive]);
  await page.reload({ waitUntil: "networkidle" });
  await expect(row(first.full_name)).toContainText("ຍົກເລີກແລ້ວ");

  // Latest payroll reports and expense totals exclude cancellations. Selecting
  // the original report revision still shows its untouched historical entries.
  await page.goto(`${base}/reports/payroll?month=2026-10`, { waitUntil: "networkidle" });
  await expect(row(second.full_name)).toBeVisible();
  await expect(row(first.full_name)).toHaveCount(0);
  await page.getByLabel("ສຳເນົາເງິນເດືອນ", { exact: true }).selectOption(initialRun.id);
  await expect(row(first.full_name)).toContainText("4,083,774.5");
  await page.goto(`${base}/reports/income-expense`, { waitUntil: "networkidle" });
  await page.getByLabel("ຈາກວັນທີ", { exact: true }).fill("2026-12-01");
  await page.getByLabel("ຫາວັນທີ", { exact: true }).fill("2026-12-31");
  await expect(page.getByText("ລາຍຈ່າຍລວມ", { exact: true }).first().locator("../..")).toContainText("4,083,774.5");
  await expect(page.getByRole("table").first()).not.toContainText(first.full_name);

  // Cancelling the final employee keeps the month closed with zero payable
  // totals and both cancellation records visible, without reviving older runs.
  await page.goto(`${base}/payroll/monthly-close?month=2026-10`, { waitUntil: "networkidle" });
  await expect(cancel(second.full_name)).toBeEnabled();
  page.once("dialog", prompt => prompt.accept());
  await cancel(second.full_name).click();
  await expect(row(second.full_name)).toContainText("ຍົກເລີກແລ້ວ");
  await expect(page.getByText("ເງິນສຸດທິທັງເດືອນ", { exact: true }).locator("..")).toContainText("₭ 0");
  await expect(page.getByText("ພະນັກງານທັງໝົດ", { exact: true }).locator("..")).toContainText("0 ຄົນ");
  await expect(page.getByRole("button", { name: "ເປີດເດືອນນີ້ອີກຄັ້ງ", exact: true })).toBeEnabled();
  await page.goto(`${base}/reports/income-expense`, { waitUntil: "networkidle" });
  await page.getByLabel("ຈາກວັນທີ", { exact: true }).fill("2026-12-01");
  await page.getByLabel("ຫາວັນທີ", { exact: true }).fill("2026-12-31");
  await expect(page.getByText("ລາຍຈ່າຍລວມ", { exact: true }).first().locator("../..")).toContainText("₭ 0");

  // Cancelled employees can reclose directly on chosen dates, including from
  // zero payable employees. Cancel/error/pending paths preserve the last run.
  await page.goto(`${base}/payroll/monthly-close?month=2026-10`, { waitUntil: "networkidle" });
  const reclose = name => page.getByRole("button", { name: `ປິດຍອດໃໝ່ ${name}`, exact: true });
  const recloseDialog = page.getByRole("dialog", { name: "ປິດຍອດໃໝ່", exact: true });
  const confirmReclose = () => recloseDialog.getByRole("button", { name: "ຢືນຢັນປິດຍອດໃໝ່", exact: true });
  await expect(reclose(first.full_name)).toBeEnabled();
  const fullyCancelledRun = structuredClone(runs.at(-1));
  const beforeRestoreWrites = writes.length;
  await reclose(first.full_name).click();
  await expect(recloseDialog.getByLabel("ວັນທີຊຳລະ", { exact: true })).toHaveValue("");
  await expect(confirmReclose()).toBeDisabled();
  const restoreBounds = await recloseDialog.boundingBox();
  assert.ok(restoreBounds.x >= 0 && restoreBounds.x + restoreBounds.width <= 390, "Reclose dialog fits mobile");
  await recloseDialog.getByRole("button", { name: "ຍົກເລີກ", exact: true }).click();
  await expect(recloseDialog).toHaveCount(0);
  assert.equal(writes.length, beforeRestoreWrites);
  await reclose(first.full_name).click();
  await page.keyboard.press("Escape");
  await expect(recloseDialog).toHaveCount(0);
  await reclose(first.full_name).click();
  await recloseDialog.getByLabel("ວັນທີຊຳລະ", { exact: true }).fill("");
  await expect(confirmReclose()).toBeDisabled();
  await recloseDialog.getByLabel("ວັນທີຊຳລະ", { exact: true }).fill("2026-10-30");
  missingReclose = true;
  await confirmReclose().click();
  await expect(recloseDialog.getByRole("alert")).toContainText("20261201_reclose_payroll_on_date.sql");
  missingReclose = false; failReclose = true;
  await confirmReclose().click();
  await expect(recloseDialog.getByRole("alert")).toContainText("Payroll changed");
  await expect(recloseDialog.getByLabel("ວັນທີຊຳລະ", { exact: true })).toHaveValue("2026-10-30");
  assert.deepEqual(runs.at(-1), fullyCancelledRun);
  failReclose = false; holdReclose = true;
  await confirmReclose().click();
  await expect(recloseDialog.getByLabel("ວັນທີຊຳລະ", { exact: true })).toBeDisabled();
  await expect(recloseDialog.getByRole("button", { name: "ຍົກເລີກ", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(recloseDialog).toBeVisible();
  await expect.poll(() => typeof releaseReclose).toBe("function");
  releaseReclose(); holdReclose = false;
  await expect(recloseDialog).toHaveCount(0);
  await expect(cancel(first.full_name)).toBeEnabled();
  await expect(reclose(first.full_name)).toHaveCount(0);
  await expect(row(first.full_name)).not.toContainText("ຍົກເລີກແລ້ວ");
  await expect(row(first.full_name)).toContainText("2026-10-30");
  await expect(row(first.full_name)).toContainText(`ປິດຍອດໃໝ່ໂດຍ ${profile.full_name}`);
  await expect(row(second.full_name)).toContainText("ຍົກເລີກແລ້ວ");
  await expect(page.getByText("ເງິນສຸດທິທັງເດືອນ", { exact: true }).locator("..")).toContainText("4,393,774.5");
  await expect(row(second.full_name)).toContainText("ວັນທີຊຳລະ 2026-12-03");
  assert.deepEqual(runs.find(run => run.id === fullyCancelledRun.id), fullyCancelledRun);
  await page.reload({ waitUntil: "networkidle" });
  await expect(row(first.full_name)).toContainText("ວັນທີຊຳລະ 2026-10-30");
  await expect(cancel(first.full_name)).toBeEnabled();

  await reclose(second.full_name).click();
  await recloseDialog.getByLabel("ວັນທີຊຳລະ", { exact: true }).fill("2026-11-05");
  await confirmReclose().click();
  await expect(recloseDialog).toHaveCount(0);
  await expect(row(first.full_name)).toContainText("2026-10-30");
  await expect(row(second.full_name)).toContainText("2026-11-05");
  await expect(page.getByText("ເງິນສຸດທິທັງເດືອນ", { exact: true }).locator("..")).toContainText("8,477,549");
  assert.deepEqual(runs[0], initialRun);
  assert.deepEqual(periods.get("2026-11").draft_employees, [updated, second, inactive]);

  await page.goto(`${base}/reports/payroll?month=2026-10`, { waitUntil: "networkidle" });
  await expect(row(first.full_name)).toContainText("2026-10-30");
  await expect(row(second.full_name)).toContainText("2026-11-05");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export Excel", exact: true }).click()]);
  const workbook = XLSX.readFile(await download.path());
  const exported = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
  assert.deepEqual(exported.map(entry => [entry.employee_code, entry.payment_date]), [
    ["PT01", "2026-10-30"], ["PT02", "2026-11-05"],
  ]);
  await page.goto(`${base}/reports/income-expense`, { waitUntil: "networkidle" });
  await page.getByLabel("ຈາກວັນທີ", { exact: true }).fill("2026-10-01");
  await page.getByLabel("ຫາວັນທີ", { exact: true }).fill("2026-11-30");
  await expect(page.getByText("ລາຍຈ່າຍລວມ", { exact: true }).first().locator("../..")).toContainText("8,477,549");
  await page.getByLabel("ຫາວັນທີ", { exact: true }).fill("2026-10-30");
  await page.getByLabel("ຈາກວັນທີ", { exact: true }).fill("2026-10-30");
  await expect(page.getByText("ລາຍຈ່າຍລວມ", { exact: true }).first().locator("../..")).toContainText("4,393,774.5");
  await page.getByLabel("ຫາວັນທີ", { exact: true }).fill("2026-11-05");
  await page.getByLabel("ຈາກວັນທີ", { exact: true }).fill("2026-11-05");
  await expect(page.getByText("ລາຍຈ່າຍລວມ", { exact: true }).first().locator("../..")).toContainText("4,083,774.5");
  await page.getByLabel("ຫາວັນທີ", { exact: true }).fill("2026-12-03");
  await page.getByLabel("ຈາກວັນທີ", { exact: true }).fill("2026-12-03");
  await expect(page.getByText("ລາຍຈ່າຍລວມ", { exact: true }).first().locator("../..")).toContainText("₭ 0");

  // Reproduce the user's November state: seven cancellations, revision 8,
  // reopened draft, zero active employees. The main button still opens the
  // payment picker and explicitly offers recovery, without changing live data.
  const recoveryEmployees = Array.from({ length: 7 }, (_, index) => ({ ...first,
    id: `66666666-6666-4666-8666-${String(index + 1).padStart(12, "0")}`,
    employee_code: `REC${index + 1}`, full_name: `Recovery Employee ${index + 1}`, base_salary: 1000000 * (index + 1) }));
  const cancelledNovember = { ...initialRun, id: "nov-cancelled-8", month_key: "2026-11", revision: 8, payment_date: "2026-12-01",
    entries: recoveryEmployees.map(employee => ({ ...calculatePayroll(employee), cancelled_at: "2026-12-01T05:00:00Z", cancelled_by_name: profile.full_name })) };
  runs.push(structuredClone(cancelledNovember));
  periods.set("2026-11", { month_key: "2026-11", status: "draft", draft_employees: recoveryEmployees.map(employee => ({ ...employee, is_active: false })) });
  await page.goto(`${base}/payroll/monthly-close?month=2026-11`, { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: "ຢືນຢັນປິດຍອດ", exact: true })).toBeEnabled();
  await expect(page.getByText("ພົບ 7 ລາຍການທີ່ຍົກເລີກ ແລະເດືອນນີ້ເປີດແກ້ໄຂຢູ່", { exact: true })).toBeVisible();
  await expect(row(recoveryEmployees[0].full_name)).toContainText("ຍົກເລີກແລ້ວ");
  const beforeRecoveryWrites = writes.length;
  await page.getByRole("button", { name: "ຢືນຢັນປິດຍອດ", exact: true }).click();
  await expect(closeDialog).toBeVisible();
  await expect(closeDialog.getByLabel("ວັນທີຊຳລະ", { exact: true })).toHaveValue("");
  const recoveryChoices = closeDialog.getByRole("checkbox");
  if (process.env.PAYROLL_RECOVERY_SCREENSHOT) await page.screenshot({ path: process.env.PAYROLL_RECOVERY_SCREENSHOT });
  await expect(recoveryChoices).toHaveCount(7);
  for (const choice of await recoveryChoices.all()) await expect(choice).toBeChecked();
  await expect(confirmClose()).toBeDisabled();
  assert.equal(writes.length, beforeRecoveryWrites);
  await closeDialog.getByLabel("ວັນທີຊຳລະ", { exact: true }).fill("2026-11-30");
  for (const choice of await recoveryChoices.all()) await choice.uncheck();
  await expect(confirmClose()).toBeDisabled();
  for (const choice of await recoveryChoices.all()) await choice.check();
  const recoveryTotal = recoveryEmployees.map(calculatePayroll).reduce((sum, employee) => sum + employee.netSalary, 0);
  await expect(closeDialog).toContainText(recoveryTotal.toLocaleString("en-US"));
  await closeDialog.getByRole("button", { name: "ຍົກເລີກ", exact: true }).click();
  await expect(closeDialog).toHaveCount(0);
  assert.equal(writes.length, beforeRecoveryWrites);
  assert.ok(periods.get("2026-11").draft_employees.every(employee => !employee.is_active));
  await page.getByRole("button", { name: "ຢືນຢັນປິດຍອດ", exact: true }).click();
  await closeDialog.getByLabel("ວັນທີຊຳລະ", { exact: true }).fill("2026-11-30");
  missingRecovery = true;
  await confirmClose().click();
  await expect(closeDialog.getByRole("alert")).toContainText("20261201_recover_payroll_month.sql");
  missingRecovery = false;
  await confirmClose().click();
  await expect(closeDialog).toHaveCount(0);
  await expect(row(recoveryEmployees[0].full_name)).not.toContainText("ຍົກເລີກແລ້ວ");
  await expect(row(recoveryEmployees[0].full_name)).toContainText("ວັນທີຊຳລະ 2026-11-30");
  assert.equal(runs.at(-1).revision, 9);
  assert.equal(runs.at(-1).payment_date, "2026-11-30");
  assert.equal(runs.at(-1).entries.length, 7);
  assert.deepEqual(runs.find(run => run.id === cancelledNovember.id), cancelledNovember);
  await page.goto(`${base}/reports/income-expense`, { waitUntil: "networkidle" });
  await page.getByLabel("ຈາກວັນທີ", { exact: true }).fill("2026-11-30");
  await page.getByLabel("ຫາວັນທີ", { exact: true }).fill("2026-11-30");
  await expect(page.getByText("ລາຍຈ່າຍລວມ", { exact: true }).first().locator("../..")).toContainText(recoveryTotal.toLocaleString("en-US"));
  await expect(page.getByRole("table").first()).toContainText(recoveryEmployees[0].full_name);
  assert.deepEqual(errors, []);
  console.log("Payroll monthly-close browser checks passed: required payment picker, seven-employee reopened recovery, cancellation/restoration, frozen history, failed/pending actions, Excel exports, expense dates and mobile layout");
  await context.close();
} finally {
  await browser.close();
}
