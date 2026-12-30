// Run against the local dev server. All backend requests are mocked; no production sessions or writes.
// Checks /settings/shipping-branches, and that every label variant fits 80 × 100 mm.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const { chromium } = await import(process.argv[2] || "playwright");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const user = { id: "00000000-0000-4000-8000-000000000001", email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const profile = { ...user, auth_user_id: user.id, full_name: "QA Manager", role: "manager", is_active: true, permission_settings: {} };
const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };
const imported = { id: "00000000-0000-4000-8000-0000000000b1", provider: "hal", name: "HAL ດົງໂດກ", code: "H1", districtCode: "0106", place: "ໄຊທານີ · ນະຄອນຫຼວງວຽງຈັນ", villageCode: null, village: "", villageChosen: false, isCustom: false, isActive: true };
const notes = { exports: {} };
new Function("module", "exports", ts.transpileModule(readFileSync(new URL("../lib/transport-notes.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(notes, notes.exports);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const shot = async (page, name) => { if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true }); };
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(({ key, session }) => { localStorage.setItem(key, JSON.stringify(session)); window.print = () => {}; }, { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session });
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const writes = [], errors = [];
  await context.route(`${backend.origin}/**`, (route) => {
    const table = new URL(route.request().url()).pathname.split("/").pop();
    const data = table === "user" ? user : table === "users" ? [profile] : [];
    return json(route, route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data) ? data[0] || null : data);
  });
  await context.route("**/api/**", (route) => {
    const req = route.request();
    if (new URL(req.url()).pathname !== "/api/shipping-branches") return json(route, { counts: {} });
    if (req.method() === "GET") return json(route, { branches: [imported] });
    const body = req.postDataJSON();
    writes.push({ method: req.method(), body });
    if (body.name === "ຊ້ຳ") return json(route, { error: "ມີສາຂານີ້ຢູ່ແລ້ວ" }, 409);
    return json(route, { branch: req.method() === "PATCH" ? { ...imported, villageCode: body.villageCode, village: "ດົງໂດກ", villageChosen: true, isActive: body.isActive } : { ...imported, ...body, id: "00000000-0000-4000-8000-0000000000b2", isCustom: true } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("dialog", (dialog) => dialog.accept());
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://localhost:3000/settings/shipping-branches", { waitUntil: "networkidle" });
  await page.getByRole("article", { name: imported.name }).getByText("ຍັງບໍ່ຮູ້ບ້ານ").waitFor();
  await page.getByRole("button", { name: "ເພີ່ມສາຂາ", exact: true }).click();
  const form = page.getByRole("region", { name: "ເພີ່ມສາຂາ" }), field = (scope, name) => scope.getByLabel(name, { exact: true });
  await field(form, "ຂົນສົ່ງ").selectOption("bus");
  assert.ok(await field(form, "ລະຫັດສາຂາ (ຖ້າມີ)").isDisabled());
  await field(form, "ຊື່ສາຂາ").fill("ຊ້ຳ");
  await form.getByRole("button", { name: "ບັນທຶກ", exact: true }).click();
  await page.getByText("ກະລຸນາເລືອກແຂວງ ແລະ ເມືອງ", { exact: true }).waitFor();
  assert.equal(writes.length, 0);
  await field(form, "ແຂວງ").selectOption({ label: "ນະຄອນຫຼວງວຽງຈັນ" });
  await field(form, "ເມືອງ").selectOption("0106");
  await field(form, "ບ້ານ").selectOption("0106039");
  await form.getByRole("button", { name: "ບັນທຶກ", exact: true }).click();
  await page.getByText("ມີສາຂານີ້ຢູ່ແລ້ວ").waitFor();
  await field(form, "ຊື່ສາຂາ").fill("ສະຖານີ ສາຍໃຕ້");
  await shot(page, "branches-form");
  await form.getByRole("button", { name: "ບັນທຶກ", exact: true }).click();
  await page.getByRole("article", { name: "ສະຖານີ ສາຍໃຕ້" }).getByText("ຮ້ານເພີ່ມເອງ").waitFor();
  assert.deepEqual(writes.at(-1), { method: "POST", body: { provider: "bus", name: "ສະຖານີ ສາຍໃຕ້", code: "", districtCode: "0106", villageCode: "0106039", isActive: true } });
  await page.getByRole("button", { name: `ແກ້ໄຂ ${imported.name}` }).click();
  const edit = page.getByRole("region", { name: "ແກ້ໄຂສາຂາ" });
  for (const name of ["ຂົນສົ່ງ", "ຊື່ສາຂາ", "ແຂວງ", "ເມືອງ"]) assert.ok(await field(edit, name).isDisabled(), `${name} of an imported branch is locked`);
  await field(edit, "ບ້ານ").selectOption("0106039");
  await edit.getByRole("button", { name: "ບັນທຶກ", exact: true }).click();
  await page.getByRole("article", { name: imported.name }).getByText("ບ້ານ ດົງໂດກ").waitFor();
  assert.equal(writes.at(-1).method, "PATCH");
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling on a phone");
  assert.deepEqual(errors, []);

  // Printed labels: ordinary and very long details, each carrier kind, with and without COD.
  const short = { branch: "ດົງໂດກ", village: "ດົງໂດກ", city: "ໄຊທານີ", province: "ນະຄອນຫຼວງວຽງຈັນ", receiver_name: "ນາງ ຄຳ" };
  const long = { branch: "ບ້ານ ຕານມີໄຊ  ໜ້າຮ້ານລ້າງລົດ ທູບີຄາແຄ ເສັ້ນທາງຫວຍຫົງ - ເມືອງ ໄຊທານີ", village: "ວັງປະງໍ(ຢຶບ-ອຸ່ນ-ປຣາຍ-ຈະນ່ອຍ)", city: "ໄຊທານີ", province: "ນະຄອນຫຼວງວຽງຈັນ", receiver_name: "ທ້າວ ສົມສະໜຸກ ວົງປະເສີດສຸກສະຫວັນ" };
  const labels = [short, long, { ...short, branch: null }, { ...long, branch: null }].flatMap((place) => ["HAL Logistic", "ລົດໂດຍສານ"].flatMap((carrier) => [false, true].map((cod) => ({
    ...place, receiver_phone: "+856 20 98 034 103", branch_code: "VIC0603", transporters: [carrier], cod_enabled: cod, cod_amount: 12500000,
    note_no: "TN-20261230-0001", created_at: "2026-12-30T03:00:00Z", created_by_name: "QA Admin", shipping_charge_mode: "destination", barcode_svg_markup: '<svg viewBox="0 0 10 1"></svg>',
  }))));
  const sheet = await context.newPage();
  await sheet.setContent(notes.exports.getTransportNotePrintHtml(labels, "http://localhost:3000/"), { waitUntil: "load" });
  await sheet.evaluate(() => Promise.all([document.fonts.ready, ...Array.from(document.images, (image) => image.decode())]));
  const spare = await sheet.locator(".note").evaluateAll((notes) => notes.map((note) => {
    const box = (name) => note.querySelector(name).getBoundingClientRect(), previous = note.querySelector(".route-footer").previousElementSibling.getBoundingClientRect();
    return Math.round(Math.min(note.getBoundingClientRect().bottom - 8 - box(".route-footer").bottom, box(".route-footer").top - previous.bottom));
  }));
  await shot(sheet, "labels");
  console.log("spare px per label", spare);
  assert.ok(spare.every((px) => px >= 0), "a label overflows");
  console.log("ok");
} catch (error) {
  await shot(browser.contexts()[0].pages().at(-1), "branches-fail");
  throw error;
} finally { await browser.close(); }
