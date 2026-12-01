// Run against a local development server; all backend and image requests are mocked.
// node scripts/verify-browser-factory-deposit-assets.mjs /path/to/playwright/test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import XLSX from "xlsx";

const { chromium, expect } = await import(process.argv[2] || "playwright/test");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const base = process.env.TEST_BASE_URL || "http://localhost:3000";
const uid = number => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const user = { id: uid(1), email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 86400, token_type: "bearer", user };
const image = name => ({ mockup_url: `https://deposit-assets.example.invalid/${name}`, mockup_file_name: name });
const orders = Array.from({ length: 505 }, (_, index) => ({
  id: uid(index + 10), deposit_no: `DP-${index + 1}`, deposit_date: "2026-12-01", order_code: `BG26-${index + 1}`,
  status: index === 2 ? "draft" : "approved", customer_name: `Customer ${index + 1}`, customer_phone: "2099999999", team_name: "QA Team",
  production_priority: index === 0 ? "urgent" : "normal", work_category: index === 1 ? "automotive" : "sports", work_category_label: "",
  created_by_user_id: index === 29 ? uid(2) : user.id, agent_user_id: null,
  production_items: index < 30 ? [image(`shirt-${index + 1}.png`)] : [], pants_items: [],
}));
orders[0].production_items.push(image("back.webp"));
orders[0].pants_items = [image("pants.png")];
orders[502].work_category = "automotive";
orders[502].production_items = [image("car.png")];
orders[503].work_category = null;
orders[503].production_items = [image("uncategorized.png")];
Object.assign(orders[504], { work_category: "custom_event", work_category_label: "Historical Custom Event", deposit_date: "2025-11-30", production_items: [image("last-page.png")] });
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCfkAAAAASUVORK5CYII=", "base64");
const errors = [], requests = [];
let failData = false, failImage = false;
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });

async function openViewer(role = "superadmin", fixture = orders) {
  const profile = { ...user, auth_user_id: user.id, full_name: "QA Viewer", role, is_active: true, permission_settings: {} };
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Vientiane" });
  await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session });
  await context.route(`${backend.origin}/**`, async route => {
    const request = route.request(), url = new URL(request.url()), table = url.pathname.split("/").pop();
    assert.ok(["GET", "HEAD"].includes(request.method()), `Unexpected backend write: ${request.method()} ${table}`);
    let data = [];
    if (url.pathname === "/auth/v1/user") data = user;
    else if (table === "users") data = [profile];
    else if (table === "internal_work_categories") data = [{ code: "sports", label: "Configured Sports" }, { code: "automotive", label: "Cars" }, { code: "inactive_category", label: "Inactive Category" }];
    else if (table === "factory_deposit_orders") {
      requests.push({ role, params: url.searchParams });
      if (failData) return route.fulfill({ status: 500, json: { message: "QA gallery load failed" } });
      let filtered = fixture;
      for (const key of ["agent_user_id", "created_by_user_id"]) {
        const filter = url.searchParams.get(key);
        if (filter === "is.null") filtered = filtered.filter(row => row[key] == null);
        else if (filter?.startsWith("eq.")) filtered = filtered.filter(row => row[key] === filter.slice(3));
      }
      const offset = Number(url.searchParams.get("offset") || 0), limit = Number(url.searchParams.get("limit") || 1000);
      data = filtered.slice(offset, offset + limit);
    }
    if (request.headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] || null;
    await route.fulfill({ status: 200, json: data });
  });
  await context.route("https://deposit-assets.example.invalid/**", route => route.fulfill({ status: failImage ? 500 : 200, contentType: "image/png", body: png }));
  await context.route("**/api/**", route => route.fulfill({ status: 200, json: { counts: {} } }));
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/factory-deposit-orders/assets`, { waitUntil: "networkidle" });
  return { page, context };
}

try {
  const { page, context } = await openViewer();
  const cards = page.locator("article");
  const category = page.getByLabel("ປະເພດງານ", { exact: true });
  const zipButton = () => page.getByRole("button", { name: /\.zip/ });
  const reset = () => page.getByRole("button", { name: "ລ້າງຕົວກອງ", exact: true }).click();
  await expect(cards).toHaveCount(24);
  await expect(page.getByRole("status").filter({ hasText: "Export" })).toContainText("35");
  assert.ok(requests.some(request => request.params.get("offset") === "500"), "Gallery must include orders beyond the first database page");
  await page.getByRole("button", { name: "ໜ້າຖັດໄປ", exact: true }).click();
  await expect(cards).toHaveCount(11);
  await expect(cards.last()).toContainText("BG26-505");

  await category.selectOption("automotive");
  await expect(cards).toHaveCount(2);
  const allZipDownload = page.waitForEvent("download");
  await zipButton().click();
  const allZip = await JSZip.loadAsync(await readFile(await (await allZipDownload).path()));
  const files = Object.values(allZip.files).filter(file => !file.dir);
  assert.equal(files.length, 2);
  assert.ok(files.every(file => file.name.startsWith("automotive/shirt/")));
  for (const file of files) assert.deepEqual(await file.async("nodebuffer"), png);

  await category.selectOption("sports");
  await expect(cards).toHaveCount(24);
  await cards.first().getByRole("checkbox").check();
  const subsetDownload = page.waitForEvent("download");
  await zipButton().click();
  const subsetZip = await JSZip.loadAsync(await readFile(await (await subsetDownload).path()));
  assert.equal(Object.values(subsetZip.files).filter(file => !file.dir).length, 1);
  await page.getByRole("checkbox", { name: "ເລືອກທຸກຮູບຕາມຕົວກອງ", exact: true }).check();
  await expect(page.getByRole("status").filter({ hasText: "Export" })).toContainText("31");
  await page.getByRole("button", { name: "ໜ້າຖັດໄປ", exact: true }).click();
  await expect(cards).toHaveCount(7);
  await expect(cards.last().getByRole("checkbox")).toBeChecked();
  const crossPageDownload = page.waitForEvent("download");
  await zipButton().click();
  const crossPageZip = await JSZip.loadAsync(await readFile(await (await crossPageDownload).path()));
  assert.equal(Object.values(crossPageZip.files).filter(file => !file.dir).length, 31);
  await page.getByLabel("ສິນຄ້າ", { exact: true }).selectOption("pants");
  await expect(cards).toHaveCount(1);
  await cards.getByRole("checkbox").check();
  await expect(page.getByRole("status").filter({ hasText: "Export" })).toContainText("1");
  const selectedDownload = page.waitForEvent("download");
  await zipButton().click();
  const selectedZip = await JSZip.loadAsync(await readFile(await (await selectedDownload).path()));
  assert.deepEqual(Object.keys(selectedZip.files).filter(name => !selectedZip.files[name].dir).map(name => name.split("/").slice(0, 2).join("/")), ["sports/pants"]);
  const excelDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export Excel", exact: true }).click();
  const workbook = XLSX.read(await readFile(await (await excelDownload).path()));
  const excelRows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
  assert.equal(excelRows.length, 1);
  assert.equal(excelRows[0].product, "pants");
  assert.equal(excelRows[0].work_category, "sports");

  const singleDownload = page.waitForEvent("download");
  await cards.getByRole("button", { name: "ດາວໂຫລດຮູບ", exact: true }).click();
  assert.deepEqual(await readFile(await (await singleDownload).path()), png);
  await reset();
  await category.selectOption("custom_event");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Historical Custom Event");
  await page.getByLabel("ປີໃບມັດຈຳ", { exact: true }).selectOption("2026");
  await expect(cards).toHaveCount(0);
  await expect(zipButton()).toBeDisabled();
  await reset();
  await category.selectOption("__UNSPECIFIED__");
  await expect(cards).toHaveCount(1);
  await reset();
  await page.getByLabel("ຄວາມດ່ວນ", { exact: true }).selectOption("urgent");
  await expect(cards).toHaveCount(3);
  await reset();
  await page.getByLabel("ສະຖານະໃບມັດຈຳ", { exact: true }).selectOption("draft");
  await expect(cards).toHaveCount(1);
  await reset();
  await page.getByLabel("ໃບມັດຈຳຈາກວັນທີ", { exact: true }).fill("2025-11-30");
  await page.getByLabel("ໃບມັດຈຳເຖິງວັນທີ", { exact: true }).fill("2025-11-30");
  await expect(cards).toHaveCount(1);
  await reset();
  await page.getByLabel("ຄົ້ນຫາຮູບ", { exact: true }).fill("BG26-505");
  await expect(cards).toHaveCount(1);

  failImage = true;
  await zipButton().click();
  await expect(page.getByText(/ດາວໂຫລດຮູບ DP-505:.*ບໍ່ສຳເລັດ/)).toBeVisible();
  await expect(zipButton()).toBeEnabled();
  failImage = false;
  failData = true;
  await page.getByRole("button", { name: "ດຶງຂໍ້ມູນໃໝ່", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("QA gallery load failed");
  await expect(zipButton()).toBeDisabled();
  failData = false;
  await page.getByRole("button", { name: "ດຶງຂໍ້ມູນໃໝ່", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await reset();
  const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(horizontalOverflow, false, "Gallery should fit mobile width");
  await category.selectOption("automotive");
  await expect(cards).toHaveCount(2);
  await context.close();

  for (const role of ["staff", "accountant", "agent"]) {
    const fixture = [
      { ...orders[0], agent_user_id: role === "agent" ? user.id : null },
      { ...orders[1], agent_user_id: role === "agent" ? uid(2) : null, created_by_user_id: uid(2) },
    ];
    const result = await openViewer(role, fixture);
    await expect(result.page.locator("article")).toHaveCount(role === "staff" ? 4 : 3);
    const request = requests.filter(request => request.role === role).at(-1);
    if (role === "agent") assert.equal(request.params.get("agent_user_id"), `eq.${user.id}`);
    if (role === "accountant") assert.equal(request.params.get("created_by_user_id"), `eq.${user.id}`);
    if (role === "staff") assert.equal(request.params.get("agent_user_id"), "is.null");
    await result.context.close();
  }
  assert.deepEqual(errors, []);
  console.log("PASS: paginated loading, all filters, ZIP bytes and folders, selected export, Excel, individual download, failures/retry, mobile and staff/accountant/agent ownership; no backend writes");
} finally {
  await browser.close();
}
