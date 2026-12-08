// Browser check for /factory-production-queue/my-work and /board with mocked auth and API data; no live database requests.
// Usage: node scripts/verify-browser-my-work.mjs /path/to/playwright/test.mjs   (TEST_BASE_URL defaults to http://localhost:3000)
import assert from "node:assert/strict";
const { chromium, expect } = await import(process.argv[2] || "playwright/test");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const baseUrl = process.env.TEST_BASE_URL || "http://localhost:3000";
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [superadmin, workerA, workerB] = [
  { id: id(1), full_name: "QA Superadmin", role: "superadmin", is_active: true },
  { id: id(2), full_name: "ຜູ້ວາງ A", role: "production", is_active: true },
  { id: id(3), full_name: "ຜູ້ວາງ B", role: "production", is_active: true },
];
const people = [superadmin, workerA, workerB];
const laosDay = offset => new Date(Date.now() + 7 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const stamp = `${laosDay(0)}T03:00:00Z`;
const job = (n, owner, sent, extra = {}, deposit = {}) => ({
  id: id(n + 10), queue_date: laosDay(-10), queue_year: 2026, queue_month: 12, queue_number: `000${n}`, queue_sequence: n, order_no: `ORD${n}`,
  planner_user_id: owner, pattern_user_id: owner, print_user_id: owner, dispatch_user_id: owner, pattern_completed_at: null, print_started_at: null,
  production_started_at: null, production_completed_at: null, sent_to_factory_at: null, status: "queued", workload_piece_qty: n * 10,
  on_hold_at: null, on_hold_reason: null, on_hold_by_user_id: null, planner_reassigned_at: null, updated_at: stamp, ...extra,
  deposit: { id: id(n + 100), deposit_no: `DP-${n}`, order_code: `ORDER-${n}`, status: "submitted", production_queue_legacy: false,
    production_queue_entered_at: stamp, customer_name: `Customer ${n}`, team_name: `Team ${n}`, production_priority: "normal",
    production_sent_date: sent, delivery_date: laosDay(14), ...deposit },
});
const seed = [
  job(1, workerA.id, laosDay(3)),
  job(2, workerA.id, laosDay(-2)),
  job(3, workerA.id, laosDay(5), {}, { production_priority: "urgent" }),
  job(4, workerA.id, laosDay(1), { status: "awaiting_factory", pattern_completed_at: stamp, print_started_at: stamp, production_completed_at: stamp }),
  job(5, workerA.id, laosDay(0), { on_hold_at: stamp, on_hold_reason: "ລໍຖ້າລູກຄ້າຢືນຢັນໄຊ້", on_hold_by_user_id: workerA.id }),
  job(6, workerB.id, laosDay(2)),
  job(7, null, laosDay(4)),
];
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const errors = [], mutations = [];

async function open(viewer, viewport = { width: 1440, height: 1000 }, path = "/my-work") {
  const rows = structuredClone(seed);
  const authUser = { id: viewer.id, email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: stamp };
  const profile = { ...viewer, auth_user_id: viewer.id, email: authUser.email, permission_settings: {} };
  const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user: authUser };
  const context = await browser.newContext({ viewport });
  await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session });
  await context.route(`${backend.origin}/**`, async route => {
    const url = new URL(route.request().url());
    let data = url.pathname === "/auth/v1/user" ? authUser : url.pathname.endsWith("/users") ? [profile] : [];
    if (route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] ?? null;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(data) });
  });
  await context.route("**/api/**", async route => {
    const req = route.request(), url = new URL(req.url());
    let data = { counts: {} };
    if (url.pathname === "/api/factory-production/queue" && req.method() === "PATCH") {
      const body = req.postDataJSON(); mutations.push(body);
      const row = rows.find(item => item.id === body.id);
      if (body.action === "set_hold") Object.assign(row, body.hold ? { on_hold_at: stamp, on_hold_reason: body.reason, on_hold_by_user_id: viewer.id } : { on_hold_at: null, on_hold_reason: null, on_hold_by_user_id: null });
      else if (body.action === "complete_pattern") row.pattern_completed_at = stamp;
      else if (body.action === "start_print") row.print_started_at = stamp;
      else if (body.action === "update_status") {
        row.status = body.targetStatus;
        if (body.targetStatus === "in_production") row.production_started_at = stamp;
        if (body.targetStatus === "awaiting_factory") row.production_completed_at = new Date().toISOString();
      }
      data = { ok: true };
    } else if (url.pathname === "/api/factory-production/queue") {
      data = { rows: viewer.role === "superadmin" ? rows : rows.filter(row => [row.pattern_user_id, row.print_user_id, row.dispatch_user_id].includes(viewer.id)), users: people, profile, startedAt: stamp };
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(data) });
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${baseUrl}/factory-production-queue${path}`, { waitUntil: "networkidle" });
  return { context, page };
}

try {
  const { context, page } = await open(workerA);
  await expect(page.getByRole("heading", { level: 1, name: "ວຽກຂອງຂ້ອຍ" })).toBeVisible();
  const next = page.getByRole("region", { name: "ງານຖັດໄປທີ່ຕ້ອງເລີ່ມ" });
  const current = page.getByRole("region", { name: "ງານທີ່ກຳລັງເຮັດ" });
  const upcoming = page.getByRole("region", { name: "ງານຖັດໄປ", exact: true });
  // Overdue first, then urgent, then the earliest send date; other workers' jobs stay out.
  await expect(next).toContainText("ORDER-2");
  await expect(next).toContainText("ເລີຍກຳນົດ 2 ມື້");
  assert.deepEqual((await upcoming.locator("li").allInnerTexts()).map(text => text.match(/ORDER-\d/)[0]), ["ORDER-3", "ORDER-1"]);
  await expect(page.getByText("ORDER-6")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "ງານທີ່ພັກໄວ້" })).toContainText("ລໍຖ້າລູກຄ້າຢືນຢັນໄຊ້");
  await expect(page.getByRole("region", { name: "ລໍຖ້າສົ່ງໂຮງງານ" })).toContainText("ORDER-4");
  await expect(page.getByRole("region", { name: "ສະຫຼຸບ" })).toContainText("5 ງານ");
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/my-work-desktop.png`, fullPage: true });

  // One big button walks the job through every step.
  const shot = async (locator, name) => { if (process.env.SCREENSHOT_DIR) await locator.getByRole("list", { name: "ຂັ້ນຕອນ" }).screenshot({ path: `${process.env.SCREENSHOT_DIR}/${name}.png`, animations: "allow" }); };
  await shot(next, "steps-next");
  await next.getByRole("button", { name: "ເລີ່ມວາງ Pattern" }).click();
  await shot(current, "steps-now");
  await current.getByRole("button", { name: "ວາງ Pattern ສຳເລັດແລ້ວ" }).click();
  await shot(next, "steps-done-next");
  if (process.env.SCREENSHOT_DIR) await page.getByRole("region", { name: "ງານຖັດໄປ", exact: true }).screenshot({ path: `${process.env.SCREENSHOT_DIR}/upcoming-list.png`, animations: "allow" });
  await next.getByRole("button", { name: "ເລີ່ມວາງພ້ອມພິມ" }).click();
  await current.getByRole("button", { name: "ວາງພ້ອມພິມສຳເລັດແລ້ວ" }).click();
  await expect(next).toContainText("ORDER-3");
  assert.deepEqual(mutations.splice(0).map(m => [m.action, m.targetStatus ?? null]), [
    ["update_status", "in_production"], ["complete_pattern", null], ["start_print", null], ["update_status", "awaiting_factory"],
  ]);
  await expect(page.getByRole("region", { name: "ລໍຖ້າສົ່ງໂຮງງານ" }).locator("li")).toHaveCount(2);

  // Holding the head job hands the focus to the next one; resuming restores the held job.
  await next.getByRole("button", { name: "ພັກງານ" }).click();
  const dialog = page.getByRole("dialog", { name: /ພັກງານ ORDER-3/ });
  await expect(dialog.getByRole("button", { name: "ພັກງານ", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "ລໍຖ້າແບບຈາກກຣາຟິກ" }).click();
  await dialog.getByRole("button", { name: "ພັກງານ", exact: true }).click();
  await expect(next).toContainText("ORDER-1");
  assert.deepEqual(mutations.splice(0), [{ action: "set_hold", hold: true, reason: "ລໍຖ້າແບບຈາກກຣາຟິກ", id: seed[2].id }]);
  const held = page.getByRole("region", { name: "ງານທີ່ພັກໄວ້" });
  await expect(held.locator("li")).toHaveCount(2);
  await held.locator("li", { hasText: "ORDER-5" }).getByRole("button", { name: "ກັບເຂົ້າຄິວ" }).click();
  await expect(held.locator("li")).toHaveCount(1);
  assert.deepEqual(mutations.splice(0), [{ action: "set_hold", hold: false, id: seed[4].id }]);
  await context.close();

  // Phone width: nothing scrolls sideways.
  const phone = await open(workerA, { width: 390, height: 844 });
  await expect(phone.page.getByRole("region", { name: "ງານຖັດໄປທີ່ຕ້ອງເລີ່ມ" })).toBeVisible();
  if (process.env.SCREENSHOT_DIR) await phone.page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/my-work-phone.png`, fullPage: true });
  assert.ok(await phone.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "No horizontal overflow on a phone");
  await phone.context.close();

  // A superadmin can look at any worker's queue.
  const admin = await open(superadmin);
  await admin.page.getByLabel("ເບິ່ງວຽກຂອງ").selectOption(workerB.id);
  await expect(admin.page.getByRole("region", { name: "ງານຖັດໄປທີ່ຕ້ອງເລີ່ມ" })).toContainText("ORDER-6");
  await admin.context.close();

  // Overview board: every live job by step, queue order inside each column, superadmin only.
  const boardView = await open(superadmin, { width: 1440, height: 1000 }, "/board");
  const bp = boardView.page;
  await expect(bp.getByRole("heading", { level: 1, name: "ພາບລວມຄິວ" })).toBeVisible();
  const column = name => bp.getByRole("group", { name, exact: true });
  const codes = async name => (await column(name).locator("article").allInnerTexts()).map(text => text.match(/ORDER-\d/)[0]);
  assert.deepEqual(await codes("ລໍຖ້າວາງ"), ["ORDER-2", "ORDER-3", "ORDER-6", "ORDER-1"]);
  assert.deepEqual(await codes("ລໍຖ້າມອບໝາຍ"), ["ORDER-7"]);
  assert.deepEqual(await codes("ລໍຖ້າສົ່ງໂຮງງານ"), ["ORDER-4"]);
  assert.deepEqual(await codes("ພັກງານ"), ["ORDER-5"]);
  await expect(column("ພັກງານ")).toContainText("ລໍຖ້າລູກຄ້າຢືນຢັນໄຊ້");
  await expect(column("ລໍຖ້າວາງ").locator("article").first()).toContainText("ເລີຍກຳນົດ 2 ມື້");
  const stats = bp.getByRole("region", { name: "ຕົວເລກສຳຄັນ" });
  await expect(stats).toContainText("ງານຄ້າງທັງໝົດ7");
  await expect(stats).toContainText("ເລີຍວັນສົ່ງຜະລິດ1");
  const loadA = bp.getByRole("region", { name: "ພາລະງານລາຍຄົນ" }).getByRole("button", { name: /ຜູ້ວາງ A/ });
  await expect(loadA).toContainText("ຄ້າງ 5 ງານ");
  await loadA.click();
  await expect(loadA).toHaveAttribute("aria-pressed", "true");
  await expect(column("ລໍຖ້າວາງ").locator("article")).toHaveCount(3);
  await expect(bp.getByRole("navigation", { name: "ໜ້າວາງຜະລິດ" }).getByRole("link", { name: "ພາບລວມຄິວ" })).toBeVisible();
  if (process.env.SCREENSHOT_DIR) { await loadA.click(); await bp.screenshot({ path: `${process.env.SCREENSHOT_DIR}/board-desktop.png`, fullPage: true }); }
  await boardView.context.close();

  // Production staff neither see the board link nor get the board.
  const worker = await open(workerA, { width: 1440, height: 1000 }, "/board");
  await expect(worker.page.getByRole("heading", { level: 1, name: "ພາບລວມຄິວ" })).toHaveCount(0);
  await worker.page.goto(`${baseUrl}/factory-production-queue/my-work`, { waitUntil: "networkidle" });
  await expect(worker.page.getByRole("navigation", { name: "ໜ້າວາງຜະລິດ" }).getByRole("link", { name: "ພາບລວມຄິວ" })).toHaveCount(0);
  await worker.context.close();

  assert.deepEqual(errors, []);
  console.log("Production board browser passed: step columns in queue order, unassigned and held columns, totals, worker load filter, superadmin-only board. My-work browser passed: send-date/urgent ordering, one-button step flow, hold and resume, dispatch list, worker isolation, superadmin worker switch and phone layout.");
} finally {
  await browser.close();
}
