// Run against the local dev server. All backend requests are mocked; no production sessions or writes.
// Checks /shipments/branches: menu position, search, filters, copied text, retry and phone layout.
import assert from "node:assert/strict";
const { chromium } = await import(process.argv[2] || "playwright");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const user = { id: "00000000-0000-4000-8000-000000000001", email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const profile = { ...user, auth_user_id: user.id, full_name: "QA Staff", role: "staff", is_active: true, permission_settings: {} };
const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };
const target = { id: "88", name: "ສາຂາ ວົງສຳພັນ(ເມືອງພູວົງ)", code: "FCS-DP-0088", village: "ວົງສຳພັນ", district: "ພູວົງ", province: "ອັດຕະປື", districtCode: "1705", villageCode: "1705001", lat: 14.6891, lon: 106.8421 };
const branches = {
  anousith: [target, ...Array.from({ length: 60 }, (_, i) => ({ id: `a${i}`, name: `ສາຂາ ທົດລອງ ${i}`, code: `T-${i}`, village: "", district: "ໄຊທານີ", province: "ນະຄອນຫຼວງວຽງຈັນ" }))],
  hal: [{ id: "88", name: "ພູວົງ", code: "HL17", village: "ພູວົງ", district: "ພູວົງ", province: "ອັດຕະປື", districtCode: "1705", villageCode: null, lat: null, lon: null }],
};
const carriers = [["hal", "HAL Express"], ["anousith", "Anousith Express"], ["unitel", "Unitel Logistic"]].map(([id, name]) => ({ id, company: id.toUpperCase(), name, transporter: name, sourceUrl: "", isActive: true, isCustom: false }));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const shot = async (page, name) => { if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` }); };
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ["clipboard-read", "clipboard-write"] });
  await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session });
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const errors = [];
  let unitelFails = true;
  await context.route(`${backend.origin}/**`, (route) => {
    const table = new URL(route.request().url()).pathname.split("/").pop();
    const data = table === "user" ? user : table === "users" ? [profile] : [];
    return json(route, route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data) ? data[0] || null : data);
  });
  await context.route("**/api/**", (route) => {
    const url = new URL(route.request().url()), provider = url.searchParams.get("provider");
    if (url.pathname === "/api/shipping-carriers") return json(route, { carriers, ready: true });
    if (url.pathname !== "/api/transport-branches") return json(route, { counts: {} });
    if (provider === "unitel" && unitelFails) return json(route, { message: "ໂຫຼດບໍ່ໄດ້" }, 503);
    return json(route, { provider, branches: branches[provider] ?? [], fetchedAt: "", stale: false, sourceUrl: "" });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://localhost:3000/shipments/branches");
  const status = (text) => page.getByRole("status").filter({ hasText: text }).waitFor();
  await status(/^62 ສາຂາ$/);
  const links = await page.locator('a[href^="/shipments"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
  assert.equal(links[links.indexOf("/shipments") + 1], "/shipments/branches");
  assert.equal(await page.locator("tbody tr").count(), 50);
  await page.getByRole("button", { name: /ສະແດງເພີ່ມ/ }).click();
  assert.equal(await page.locator("tbody tr").count(), 62);
  await page.evaluate(() => scrollTo(0, 0));
  await shot(page, "directory-desktop");

  unitelFails = false;
  await page.getByRole("button", { name: "ລອງໃໝ່" }).click();
  await page.getByText("ໂຫຼດບໍ່ໄດ້").waitFor({ state: "detached" });

  // The nearest branches of each carrier to one village.
  const near = page.getByRole("region", { name: "ສາຂາໃກ້ບ້ານ" });
  await near.getByLabel("ຄົ້ນຫາບ້ານ ຫຼືເມືອງ").fill("ເມືອງ ພູວົງ");
  const found = near.getByRole("list", { name: "ຜົນຄົ້ນຫາບ້ານ ແລະເມືອງ" });
  await found.getByRole("button", { name: /^ເມືອງ ພູວົງ/ }).click();
  await near.getByRole("heading", { name: /ສາຂາໃນເມືອງ ພູວົງ/ }).waitFor();
  assert.match(await near.getByRole("group", { name: "Anousith Express" }).getByRole("listitem").innerText(), /ບ້ານ ວົງສຳພັນ/);
  assert.match(await near.getByRole("group", { name: "HAL Express" }).innerText(), /1 ສາຂາ/);
  await page.evaluate(() => scrollTo(0, 0));
  await shot(page, "nearby-district");
  await near.getByLabel("ເລືອກບ້ານ").selectOption("1705001");
  await near.getByRole("heading", { name: "ສາຂາໃກ້ບ້ານ ວົງສຳພັນ" }).waitFor();
  await near.getByRole("button", { name: "ລ້າງ" }).click();
  await near.getByLabel("ຄົ້ນຫາບ້ານ ຫຼືເມືອງ").fill("ພູວົງ ວົງສຳພັນ");
  await found.getByRole("button", { name: /^ບ້ານ ວົງສຳພັນ/ }).first().click();
  assert.match(await near.getByRole("group", { name: "Anousith Express" }).getByRole("listitem").innerText(), /ຢູ່ບ້ານນີ້/);
  assert.match(await near.getByRole("group", { name: "HAL Express" }).getByRole("listitem").innerText(), /ເມືອງດຽວກັນ/);
  assert.equal(await near.getByRole("group", { name: "Unitel Logistic" }).count(), 0, "a carrier without branches is left out");
  await near.getByRole("button", { name: "ຄັດລອກ ພູວົງ" }).click();
  await page.waitForFunction(async () => (await navigator.clipboard.readText()).startsWith("ຂົນສົ່ງ HAL"));
  await page.evaluate(() => scrollTo(0, 0));
  await shot(page, "nearby-desktop");
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nearby branches fit a phone");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await near.getByRole("button", { name: "ລ້າງ" }).click();
  assert.equal(await near.getByRole("group").count(), 0);

  await page.getByLabel("ກອງແຂວງ").selectOption({ label: "ອັດຕະປື" });
  await page.getByLabel("ກອງເມືອງ").selectOption("ພູວົງ");
  await status(/^2 ສາຂາ$/);
  await page.getByLabel("ຄົ້ນຫາສາຂາ").fill("ພູວົງ anousith");
  await status(/^1 ສາຂາ$/);
  await page.getByRole("button", { name: `ຄັດລອກ ${target.name}` }).click();
  await page.getByText("ຄັດລອກທີ່ຢູ່ສາຂາແລ້ວ").first().waitFor();
  await page.waitForFunction(async () => (await navigator.clipboard.readText()).startsWith("ຂົນສົ່ງ Anousith"));
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "ຂົນສົ່ງ Anousith\nຝາກສາຂາ: ສາຂາ ວົງສຳພັນ(ເມືອງພູວົງ)\nລະຫັດສາຂາ: FCS-DP-0088\nເມືອງ: ພູວົງ\nແຂວງ: ອັດຕະປື");
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling on a phone");
  await page.waitForTimeout(400);
  await shot(page, "directory-phone");
  assert.deepEqual(errors, []);
  console.log("ok");
} catch (error) {
  await shot(browser.contexts()[0].pages().at(-1), "directory-fail");
  throw error;
} finally { await browser.close(); }
