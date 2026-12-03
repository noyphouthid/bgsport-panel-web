// Local browser QA with mocked backend calls; does not write production data.
// node scripts/verify-browser-deposit-print-status.mjs /path/to/playwright/test.mjs
import assert from "node:assert/strict";
const { chromium, expect } = await import(process.argv[2] || "playwright/test");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = { id: uid(1), email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
const profile = { ...user, auth_user_id: user.id, role: "superadmin", full_name: "QA Printer", is_active: true, permission_settings: {} };
const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };
const orders = [10, 11, 12].map((number, index) => ({
  id: uid(number), deposit_no: `DP-${index + 1}`, order_code: `BG26-${index + 1}`, status: "submitted",
  customer_name: "QA Customer", created_by_user_id: user.id, agent_user_id: null,
  net_total: 100, initial_deposit: 20, design_deposit: 0, balance: 80, production_items: [], pants_items: [],
}));
const stamp = (id, status) => ({ deposit_order_id: id, status, printed_by_user_id: user.id, printed_at: "2026-12-01T05:00:00+00:00", confirmed_by_user_id: status === "confirmed" ? user.id : null, confirmed_at: status === "confirmed" ? "2026-12-01T05:30:00+00:00" : null });
const statuses = new Map([[uid(10), stamp(uid(10), "printed")], [uid(11), stamp(uid(11), "confirmed")]]);
const history = [], calls = [], errors = [];
let failure = null;
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(({ key, session }) => {
    localStorage.setItem(key, JSON.stringify(session));
    window.print = () => window.dispatchEvent(new Event("afterprint"));
  }, { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session });
  await context.route(`${backend.origin}/**`, async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split("/").pop();
    let data = [];
    if (url.pathname.includes("/rpc/")) {
      const body = req.postDataJSON();
      calls.push({ name: table, body });
      if (table === "cancel_factory_deposit_print_stage") {
        if (failure) return route.fulfill({ status: failure.status, json: failure.error });
        const previous = statuses.get(body.p_deposit_id);
        assert.equal(body.p_expected_status, previous.status);
        assert.equal(body.p_expected_printed_at, previous.printed_at);
        assert.equal(body.p_expected_confirmed_at, previous.confirmed_at);
        statuses.delete(body.p_deposit_id);
        history.push({ id: uid(history.length + 50), deposit_order_id: body.p_deposit_id, action: "cancel_print", detail: "ສະຖານະການພິມ: ພິມ → ຍັງບໍ່ທັນພິມ", from_status: null, to_status: null, action_by_user_id: user.id, action_at: "2026-12-01T06:00:00Z" });
        data = true;
      } else if (table === "set_factory_deposit_print_stage") {
        for (const id of body.p_deposit_ids) statuses.set(id, stamp(id, body.p_stage));
        data = body.p_deposit_ids.length;
      } else throw new Error(`Unexpected RPC ${table}`);
    } else {
      assert.equal(req.method(), "GET", `Print reset must never edit or delete deposit rows: ${req.method()} ${table}`);
      if (url.pathname === "/auth/v1/user") data = user;
      else if (table === "users") data = [profile];
      else if (table === "factory_deposit_order_print_confirmations") data = Array.from(statuses.values());
      else if (table === "factory_deposit_order_history") data = history.filter(row => `eq.${row.deposit_order_id}` === url.searchParams.get("deposit_order_id"));
      else if (table === "factory_deposit_orders") {
        const ids = url.searchParams.get("id");
        data = ids?.startsWith("in.(") ? orders.filter(row => ids.includes(row.id)) : orders;
      }
    }
    if (req.headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] || null;
    await route.fulfill({ status: 200, json: data });
  });
  await context.route("**/api/**", route => route.fulfill({ status: 200, json: { counts: {} } }));
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${process.env.TEST_BASE_URL || "http://localhost:3000"}/factory-deposit-orders`, { waitUntil: "networkidle" });
  const row = code => page.locator("tbody tr").filter({ hasText: code });
  const cancelMenu = () => page.getByRole("menuitem", { name: "ຍົກເລີກການພິມ", exact: true });
  const openCancel = async code => { await row(code).getByRole("button", { name: "ຈັດການ", exact: true }).click(); await cancelMenu().click(); };
  const confirm = () => page.locator(".swal2-confirm").click();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await row("BG26-3").getByRole("button", { name: "ຈັດການ", exact: true }).click();
  await expect(cancelMenu()).toHaveCount(0);
  await page.keyboard.press("Escape");

  await openCancel("BG26-1");
  await page.locator(".swal2-cancel").click();
  assert.equal(calls.length, 0, "Dismissing confirmation must not send a mutation");
  await openCancel("BG26-1");
  await confirm();
  await expect(row("BG26-1")).toContainText("ຍັງບໍ່ທັນພິມ");
  await expect(row("BG26-1")).toContainText("ສົ່ງແລ້ວ");
  await row("BG26-1").getByRole("button", { name: "ພິມໃບສັ່ງຜະລິດ BG26-1", exact: true }).click();
  await expect.poll(() => statuses.get(uid(10))?.status).toBe("printed");
  await expect(row("BG26-1").locator('span[title]')).toContainText("ພິມ");

  for (const error of [
    { status: 403, error: { code: "42501", message: "Deposit access denied" }, match: /ບໍ່ມີສິດຍົກເລີກການພິມ/ },
    { status: 404, error: { code: "PGRST202", message: "Could not find cancel_factory_deposit_print_stage in the schema cache" }, match: /20261201_cancel_deposit_print_stage.sql/ },
    { status: 409, error: { code: "40001", message: "Print status changed; reload and try again" }, match: /ສະຖານະການພິມຖືກປ່ຽນແລ້ວ/ },
  ]) {
    failure = error;
    await openCancel("BG26-2");
    await confirm();
    await expect(page.getByText(error.match)).toBeVisible();
    await expect(row("BG26-2")).toContainText("ຢືນຢັນພິມສຳເລັດ");
  }
  failure = null;
  await page.locator("main select").selectOption("print:done");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await openCancel("BG26-2");
  await confirm();
  await expect(page.locator("tbody")).toContainText("ຍັງບໍ່ມີລາຍການ");
  await page.locator("main select").selectOption("print:pending");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(row("BG26-2")).toContainText("ຍັງບໍ່ທັນພິມ");
  await row("BG26-2").getByRole("button", { name: "ຈັດການ", exact: true }).click();
  await page.getByRole("menuitem", { name: "ປະຫວັດການດຳເນີນການ", exact: true }).click();
  await expect(page.getByText("ຍົກເລີກການພິມ", { exact: true })).toBeVisible();
  await expect(page.getByText("QA Printer", { exact: true }).last()).toBeVisible();
  assert.deepEqual(errors, []);
  assert.equal(history.length, 2);
  console.log("PASS: print cancellation menu, pending rows, confirmation dismissal, printed/confirmed resets, reprint, permission/missing migration/stale errors, print filters and actor history; deposit rows never mutated");
} finally {
  await browser.close();
}
