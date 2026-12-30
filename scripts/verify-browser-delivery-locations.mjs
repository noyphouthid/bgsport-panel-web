// Run against the local dev server. All backend requests are mocked; no production sessions or writes.
import assert from "node:assert/strict";
const { chromium } = await import(process.argv[2] || "playwright");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const user = { id: "00000000-0000-4000-8000-000000000001", email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const profile = { ...user, auth_user_id: user.id, full_name: "QA Admin", role: "superadmin", is_active: true, permission_settings: {} };
const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };
const bill = (n, province, district, branchCode = null) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, requestNo: `REQ-${n}`, orderCode: `PK26-${n}`, scheduledAt: "2026-10-05T10:00:00Z", branch: `ສາຂາ ${n}`, carriers: ["HAL Logistic"], province, district, branchCode });
const bills = [
  bill(1, '"', '"', "0106"), bill(2, '"', '"'), bill(3, "ນະຄອນຫຼວງວຽງຈັນ", "ວັງວຽງ"), bill(4, "ນະຄອນຫຼວງວຽງຈັນ", "ວັງວຽງ"),
  bill(5, "ນະຄອນຫລວງ", "ສີໂຄດ"), bill(6, "ສະຫວັນນະເຂດ", "ນະຄອນໄກສອນ"), bill(7, "ນະຄອນຫຼວງວຽງຈັນ", "ໄຊທານີ"), bill(8, "ນະຄອນຫຼວງວຽງຈັນ", "ໄຊເສດຖາ", "0106"),
];
let corrections = [], ready = true, failSave = false;
const writes = [], errors = [];
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
try {
  const context = await browser.newContext({ timezoneId: "Asia/Vientiane", viewport: { width: 1440, height: 1100 } });
  await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session });
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await context.route(`${backend.origin}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path === "/auth/v1/user" ? user : path === "/rest/v1/users" ? [profile] : [];
    return json(route, route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data) ? data[0] || null : data);
  });
  await context.route("**/api/**", (route) => json(route, { counts: {} }));
  await context.route("**/api/delivery-locations**", (route) => {
    const req = route.request();
    if (req.method() === "GET") return json(route, { ready, migration: "20270102_delivery_location_corrections.sql", corrections, bills });
    const body = req.postDataJSON();
    if (failSave) return json(route, { error: "QA save failed" }, 500);
    writes.push({ method: req.method(), body });
    if (req.method() === "DELETE") { corrections = corrections.filter((row) => row.match_key !== body.key); return json(route, { ok: true }); }
    const saved = body.items.map((item) => ({ match_key: item.kind === "bill" ? `bill:${item.requestId}` : `text:${JSON.stringify([item.province, item.district])}`, district_code: item.code, updated_by_name: "QA Admin", updated_at: new Date().toISOString() }));
    corrections = [...corrections.filter((row) => !saved.some((next) => next.match_key === row.match_key)), ...saved];
    return json(route, { corrections: saved });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://localhost:3000/settings/delivery-locations", { waitUntil: "networkidle" });
  const tab = (name) => page.getByRole("group", { name: "ສະຖານະ" }).getByRole("button", { name });
  const group = (name) => page.getByRole("article", { name, exact: true });
  await tab(/^ເຊື່ອມບໍ່ໄດ້ 2 ແບບ · 4 ໃບ/).waitFor();
  await tab(/^ລະບົບແປງໃຫ້ 2 ແບບ · 2 ໃບ/).waitFor();
  await tab(/^ຂັດກັບສາຂາ 1 ແບບ/).waitFor();
  await tab(/^ຕົງຊື່ທາງການ 1 ແບບ/).waitFor();

  // Whole group: pick province then district.
  const wrong = group("ວັງວຽງ / ນະຄອນຫຼວງວຽງຈັນ");
  assert.ok(await wrong.getByRole("button", { name: "ບັນທຶກທັງກຸ່ມ" }).isDisabled());
  await wrong.getByLabel(/^ແຂວງ:/).selectOption({ label: "ວຽງຈັນ" });
  await wrong.getByLabel(/^ເມືອງ:/).selectOption({ label: "ວັງວຽງ" });
  failSave = true;
  await wrong.getByRole("button", { name: "ບັນທຶກທັງກຸ່ມ" }).click();
  await page.getByText("QA save failed").waitFor();
  assert.equal(await wrong.getByLabel(/^ເມືອງ:/).inputValue(), "1005", "a failed save keeps the choice");
  failSave = false;
  await wrong.getByRole("button", { name: "ບັນທຶກທັງກຸ່ມ" }).click();
  await tab(/^ກວດແລ້ວ 1 ແບບ · 2 ໃບ/).waitFor();
  assert.deepEqual(writes.at(-1).body.items, [{ kind: "text", province: "ນະຄອນຫຼວງວຽງຈັນ", district: "ວັງວຽງ", code: "1005" }]);

  // Meaningless text: one bill at a time, using the carrier branch hint.
  const junk = group('" / "');
  assert.equal(await junk.getByRole("button", { name: "ບັນທຶກທັງກຸ່ມ" }).count(), 0);
  const first = junk.getByRole("listitem", { name: "REQ-1" });
  await first.getByRole("button", { name: "ໃຊ້ເມືອງນີ້" }).click();
  await first.getByRole("button", { name: "ບັນທຶກໃບນີ້" }).click();
  await first.getByText("ແກ້ສະເພາະໃບນີ້: ໄຊທານີ · ນະຄອນຫຼວງວຽງຈັນ").waitFor();
  assert.deepEqual(writes.at(-1).body.items, [{ kind: "bill", requestId: bills[0].id, code: "0106" }]);
  await page.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/locations-1.png` : "/tmp/bgsport-delivery-locations.png" });

  // Confirm several automatic matches at once.
  await tab(/^ລະບົບແປງໃຫ້/).click();
  await page.getByLabel("ເລືອກທັງໝົດທີ່ສະແດງ").check();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/locations-2.png` });
  await page.getByRole("button", { name: "ຢືນຢັນທີ່ເລືອກ (2)" }).click();
  await tab(/^ລະບົບແປງໃຫ້ 0 ແບບ/).waitFor();
  assert.deepEqual(writes.at(-1).body.items.map((item) => item.code), ["0102", "1301"]);

  // Undo restores the automatic match.
  await tab(/^ກວດແລ້ວ/).click();
  await group("ສີໂຄດ / ນະຄອນຫລວງ").getByRole("button", { name: "ຍົກເລີກ" }).click();
  await tab(/^ລະບົບແປງໃຫ້ 1 ແບບ/).waitFor();
  assert.equal(writes.at(-1).method, "DELETE");

  // Search by order, and the mobile layout.
  await tab(/^ທັງໝົດ/).click();
  await page.getByLabel("ຄົ້ນຫາ", { exact: true }).fill("PK26-8");
  assert.equal(await page.getByRole("article").count(), 1);
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling on a phone");

  // Without the migration the page is a read-only preview.
  ready = false; corrections = [];
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("alert").filter({ hasText: "20270102_delivery_location_corrections.sql" }).waitFor();
  assert.ok(await group("ວັງວຽງ / ນະຄອນຫຼວງວຽງຈັນ").getByLabel(/^ແຂວງ:/).isDisabled());
  assert.deepEqual(errors, []);
  console.log("ok");
} finally { await browser.close(); }
