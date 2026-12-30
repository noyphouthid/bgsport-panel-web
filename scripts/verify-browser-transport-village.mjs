// Run against the local dev server. All backend requests are mocked; no production sessions or writes.
import assert from "node:assert/strict";
const { chromium } = await import(process.argv[2] || "playwright");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const user = { id: "00000000-0000-4000-8000-000000000001", email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const profile = { ...user, auth_user_id: user.id, full_name: "QA Admin", role: "superadmin", is_active: true, permission_settings: {} };
const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };
const branch = (id, name, code, villageCode, lat, lon, extra = {}) => ({ id, name, code, district: "ໄຊທານີ", province: "ນະຄອນຫຼວງວຽງຈັນ", districtCode: "0106", villageCode, lat, lon, ...extra });
const luang = { district: "ຫຼວງພະບາງ", province: "ຫຼວງພະບາງ", districtCode: "0601" };
const directories = {
  hal: [branch("h1", "HAL ຫຼວງພະບາງ", "H1", null, 19.89, 102.13, luang), branch("h2", "HAL ຕານມີໄຊ", "H2", "0106040", 18.0371, 102.6285), branch("h3", "HAL ດົງໂດກ", "H3", "0106039", 18.0392, 102.6318)],
  anousith: [branch("a1", "ANS ສະພັງເມິກ", "A1", "0106032", 18.0355, 102.6494)],
  unitel: [branch("u1", "UNI ບໍ່ມີພິກັດ", "U1", null, null, null), branch("u2", "UNI ຫຼວງພະບາງ", "U2", null, 19.89, 102.13, luang)],
};
const order = { id: "00000000-0000-4000-8000-000000000002", order_code: "PK26-QA", factory_bill_code: null, production_completed_at: "2026-10-01T00:00:00Z", status: "in_progress", shipment_status: "pending", balance: 0, net_total: 1000000, short_qty: 10, long_qty: 0, initial_deposit: 1000000, design_deposit: 0 };
const qr = { id: "00000000-0000-4000-8000-000000000003", order_id: order.id, order_code: order.order_code, label_status: "received", received_at: "2026-10-02T00:00:00Z" };
let note = null, migrated = true;
const writes = [], errors = [], calls = [];
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1300 } });
  await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session });
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await context.route(`${backend.origin}/**`, (route) => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split("/").pop();
    if (!migrated && /village/.test(url.searchParams.get("select") || "")) return json(route, { code: "42703", message: "column does not exist" }, 400);
    let data = table === "user" ? user : table === "users" ? [profile] : table === "orders" ? [order] : table === "order_qr_labels" ? [qr] : table === "transport_notes" && note && !url.searchParams.has("delivery_request_id") ? [note] : [];
    if (["POST", "PATCH"].includes(req.method())) {
      const body = req.postDataJSON();
      writes.push({ table, body });
      data = { ...body, id: "00000000-0000-4000-8000-0000000000aa", created_at: new Date().toISOString() };
      if (table === "transport_notes" && !body.delivery_request_id) note = { ...note, ...data };
    }
    return json(route, req.headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data) ? data[0] || null : data);
  });
  await context.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/api/transport-branches") return json(route, { counts: {} });
    const provider = url.searchParams.get("provider");
    calls.push(provider);
    return json(route, { provider, branches: directories[provider], fetchedAt: new Date().toISOString(), stale: false });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("dialog", (dialog) => dialog.accept());
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://localhost:3000/shipments/transport-note", { waitUntil: "networkidle" });
  const picker = page.locator("[data-transport-branch-picker]");
  const field = (name) => picker.getByLabel(name, { exact: true });
  assert.equal(calls.length, 0, "no directory is loaded before a destination is known");
  const chooseVillage = async () => {
    await field("ຄົ້ນຫາບ້ານ").fill("ບ້ານ ດົງໂດກ ໄຊທານີ");
    await picker.getByRole("list", { name: "ຜົນຄົ້ນຫາບ້ານ" }).getByRole("button").first().click();
  };
  await chooseVillage();
  assert.equal(await field("ແຂວງ").inputValue(), "ນະຄອນຫຼວງວຽງຈັນ");
  assert.equal(await field("ເມືອງ").inputValue(), "ໄຊທານີ");
  assert.equal(await field("ບ້ານ").inputValue(), "0106039");
  // Carriers are compared on /shipments/branches; a bill loads only its own carrier, nearest branch first.
  assert.equal(await page.getByText(/ທຽບສາຂາ|ສາຂາໃກ້ ບ້ານ/).count(), 0);
  await page.waitForTimeout(300);
  assert.deepEqual(calls, []);
  await field("ຝາກຂົນສົ່ງ").selectOption("HAL Logistic");
  await field("ສາຂາ").locator("option", { hasText: "HAL ດົງໂດກ" }).waitFor({ state: "attached" });
  assert.deepEqual((await field("ສາຂາ").locator("option").allInnerTexts()).slice(1, 3).map((text) => text.split(" · ").slice(0, 2)), [["ຢູ່ບ້ານນີ້", "HAL ດົງໂດກ"], ["ບໍ່ຮອດ 1 ກມ", "HAL ຕານມີໄຊ"]]);
  assert.deepEqual(calls, ["hal"]);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/village-1.png`, fullPage: true });

  // A branch in the same district keeps the customer's village.
  await field("ຝາກຂົນສົ່ງ").selectOption("Anousith Express");
  await field("ສາຂາ").selectOption("a1");
  assert.equal(await field("ຝາກຂົນສົ່ງ").inputValue(), "Anousith Express");
  assert.equal(await field("ສາຂາ").inputValue(), "a1");
  assert.equal(await field("ບ້ານ").inputValue(), "0106039");
  await page.getByPlaceholder("ລະບຸຊື່ຜູ້ຮັບ").fill("QA");
  await page.getByPlaceholder("20 xxxx xxxx").fill("02012345678");
  await page.getByRole("button", { name: "ບັນທຶກ", exact: true }).click();
  await page.getByText("ບັນທຶກໃບຝາກເຄື່ອງແລ້ວ").waitFor();
  const saved = writes.at(-1).body;
  assert.deepEqual([saved.branch_code, saved.city, saved.village, saved.village_code], ["A1", "ໄຊທານີ", "ດົງໂດກ", "0106039"]);

  // Reopened: the village is kept, and only the chosen carrier loads.
  calls.length = 0;
  await page.goto(`http://localhost:3000/shipments/transport-note?id=${note.id}`, { waitUntil: "networkidle" });
  assert.equal(await field("ບ້ານ").inputValue(), "0106039");
  assert.deepEqual(calls, ["anousith"]);
  // Another district drops the picked branch; a branch elsewhere moves the address.
  await field("ເມືອງ").selectOption("ໄຊເສດຖາ");
  assert.equal(await field("ສາຂາ").inputValue(), "");
  assert.equal(await field("ບ້ານ").inputValue(), "");
  await field("ຝາກຂົນສົ່ງ").selectOption("HAL Logistic");
  await field("ສາຂາ").selectOption("h1");
  assert.equal(await field("ເມືອງ").inputValue(), "ຫຼວງພະບາງ");

  // Shipment page, before the migration: the bill is saved without the village.
  migrated = false;
  await page.goto("http://localhost:3000/shipments", { waitUntil: "networkidle" });
  await page.getByPlaceholder("ວາງ QR ໂຮງງານ, QR ຂອງຮ້ານ, ລະຫັດບິນໂຮງງານ ຫຼື ລະຫັດອໍເດີ").fill(order.order_code);
  const openOrder = async () => { await page.getByRole("button", { name: "ເປີດອໍເດີ", exact: true }).click(); await page.getByRole("button", { name: "ຝາກຂົນສົ່ງ", exact: true }).click(); };
  await openOrder();
  await page.getByLabel("ຊື່ຜູ້ຮັບ", { exact: true }).fill("QA");
  await page.getByLabel("ເບີຜູ້ຮັບ", { exact: true }).fill("02012345678");
  await chooseVillage();
  await field("ຝາກຂົນສົ່ງ").selectOption("HAL Logistic");
  await field("ສາຂາ").selectOption("h3");
  if (process.env.SHOT_DIR) await picker.screenshot({ path: `${process.env.SHOT_DIR}/village-2.png` });
  const save = page.getByRole("button", { name: "ບັນທຶກບິນ ແລະ ການຈັດສົ່ງ", exact: true });
  await save.click();
  await page.getByText(/20270103_add_transport_village.sql/).waitFor();
  const last = (table) => writes.filter((write) => write.table === table).at(-1).body;
  assert.equal(last("shipment_delivery_requests").transport_branch_code, "H3");
  assert.ok(!("transport_village" in last("shipment_delivery_requests")) && !("village" in last("transport_notes")));
  migrated = true;
  await chooseVillage();
  await save.click();
  await page.waitForFunction(() => true); await page.waitForTimeout(500);
  assert.equal(last("shipment_delivery_requests").transport_village_code, "0106039");
  assert.equal(last("transport_notes").village_code, "0106039");
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling on a phone");
  assert.deepEqual(errors, []);
  console.log("ok");
} catch (error) {
  if (process.env.SHOT_DIR) await browser.contexts()[0]?.pages()[0]?.screenshot({ path: `${process.env.SHOT_DIR}/village-fail.png` });
  throw error;
} finally { await browser.close(); }
