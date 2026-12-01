// Local browser QA: all backend and image requests are mocked.
// node scripts/verify-browser-design-queue-assets.mjs /path/to/playwright/test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import XLSX from "xlsx";
const { chromium, expect } = await import(process.argv[2] || "playwright/test");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = { id: uid(1), email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };
const queues = ["sports", "sports", "automotive", "custom_event", null, "legacy_event", "other", "sports"].map((category, index) => ({
  id: uid(index + 10), queue_number: String(index + 1), order_no: String(index + 1), type_code: index === 1 ? "PK" : "BG",
  work_category: category, queue_date: "2026-12-01", customer_phone: "2099999999", style_name: index === 1 ? "ງານດ່ວນ" : "ງານປົກກະຕິ",
  notes: "", is_designed: index !== 6, designed_at: index === 7 ? "2026-11-20T05:00:00Z" : "2026-12-01T05:00:00Z",
  graphic_user_id: index === 1 ? uid(3) : uid(2), updated_at: "2026-12-01T05:00:00Z",
}));
const mockups = queues.map((queue, index) => ({
  id: uid(index + 30), queue_entry_id: queue.id, file_name: `design-${index + 1}.png`, file_path: `mockups/${index + 1}.png`,
  file_url: `https://design-assets.example.invalid/${index + 1}.png`, uploaded_at: "2026-12-01T05:00:00Z",
}));
mockups.push({ ...mockups[0], id: uid(40), file_name: "sports-back.png", file_url: "https://design-assets.example.invalid/back.png" });
const graphics = [{ id: uid(2), full_name: "Graphic One" }, { id: uid(3), full_name: "Graphic Two" }];
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCfkAAAAASUVORK5CYII=", "base64");
const errors = [], requests = [];
let failCategories = false;
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });

async function openViewer(role = "superadmin") {
  const profile = { ...user, id: role === "graphic" ? uid(2) : user.id, auth_user_id: user.id, role, full_name: "QA Viewer", is_active: true, permission_settings: {} };
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Vientiane" });
  await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session });
  await context.route(`${backend.origin}/**`, async route => {
    const req = route.request(), url = new URL(req.url()), table = url.pathname.split("/").pop();
    assert.equal(req.method(), "GET", "Gallery filters must not write backend data");
    let data = [];
    if (url.pathname === "/auth/v1/user") data = user;
    else if (table === "users") data = url.searchParams.has("auth_user_id") ? [profile] : graphics;
    else if (table === "design_queue_entries") {
      requests.push({ role, params: url.searchParams });
      assert.ok(url.searchParams.get("select").split(",").includes("work_category"));
      data = queues.filter(queue => queue.is_designed);
      const graphic = url.searchParams.get("graphic_user_id");
      if (graphic) data = data.filter(queue => `eq.${queue.graphic_user_id}` === graphic);
    } else if (table === "design_queue_mockups") data = mockups;
    else if (table === "internal_work_categories") {
      if (failCategories) return route.fulfill({ status: 500, json: { message: "QA category load failed" } });
      data = [{ code: "sports", label: "Configured Sports" }, { code: "automotive", label: "Cars" }, { code: "custom_event", label: "Custom Event", is_active: false }];
    }
    if (req.headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) data = data[0] || null;
    await route.fulfill({ status: 200, json: data });
  });
  await context.route("https://design-assets.example.invalid/**", route => route.fulfill({ status: 200, contentType: "image/png", body: png }));
  await context.route("**/api/**", route => route.fulfill({ status: 200, json: { counts: {} } }));
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${process.env.TEST_BASE_URL || "http://localhost:3000"}/design-queue/assets`, { waitUntil: "networkidle" });
  await page.getByLabel("ປີທີ່ອອກແບບສຳເລັດ", { exact: true }).selectOption("2026");
  await page.getByLabel("ເດືອນທີ່ອອກແບບສຳເລັດ", { exact: true }).selectOption("12");
  await page.getByLabel("ເດືອນທີ່ອອກແບບສຳເລັດ", { exact: true }).selectOption("12");
  return { page, context };
}

try {
  const { page, context } = await openViewer();
  const category = page.getByLabel("ປະເພດງານ", { exact: true });
  const cards = page.locator("article");
  const zipButton = page.getByRole("button", { name: /\.zip/ });
  await expect(cards).toHaveCount(7);
  await category.selectOption("sports");
  await expect(cards).toHaveCount(3);
  await expect(cards.first()).toContainText("Configured Sports");
  const zipDownload = page.waitForEvent("download");
  await zipButton.click();
  const zip = await JSZip.loadAsync(await readFile(await (await zipDownload).path()));
  const files = Object.values(zip.files).filter(file => !file.dir);
  assert.equal(files.length, 3);
  assert.ok(files.every(file => /^(BG-1|PK-2)-/.test(file.name)));
  for (const file of files) assert.deepEqual(await file.async("nodebuffer"), png);

  const excelDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export Excel", exact: true }).click();
  const book = XLSX.read(await readFile(await (await excelDownload).path()));
  const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]);
  assert.equal(rows.length, 3);
  assert.ok(rows.every(row => row.work_category === "sports" && row.work_category_label === "Configured Sports"));
  await page.getByLabel("TYPE", { exact: true }).selectOption("PK");
  await expect(cards).toHaveCount(1);
  await category.selectOption("automotive");
  await expect(cards).toHaveCount(0);
  await expect(zipButton).toBeDisabled();
  await page.getByLabel("TYPE", { exact: true }).selectOption("ALL");
  await expect(cards).toHaveCount(1);
  for (const value of ["custom_event", "legacy_event", "__UNSPECIFIED__"]) {
    await category.selectOption(value);
    await expect(cards).toHaveCount(1);
  }
  await category.selectOption("ALL");
  await expect(cards).toHaveCount(7);
  const search = page.getByPlaceholder(/ຄົ້ນຫາເລກຄິວ/);
  await search.fill("Custom Event");
  await expect(cards).toHaveCount(1);
  await search.fill("");
  await category.selectOption("sports");
  await page.getByLabel("ເດືອນທີ່ອອກແບບສຳເລັດ", { exact: true }).selectOption("ALL");
  await expect(cards).toHaveCount(4);

  failCategories = true;
  await page.getByRole("button", { name: "ໂຫຼດຄືນ", exact: true }).click();
  await expect(page.getByText("QA category load failed", { exact: true })).toBeVisible();
  await expect(cards).toHaveCount(0);
  await expect(zipButton).toBeDisabled();
  await expect(page.getByRole("button", { name: "Export Excel", exact: true })).toBeDisabled();
  failCategories = false;
  await page.getByRole("button", { name: "ໂຫຼດຄືນ", exact: true }).click();
  await expect(cards).toHaveCount(4);
  await page.setViewportSize({ width: 390, height: 844 });
  await category.selectOption("custom_event");
  await expect(cards).toHaveCount(1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  await context.close();

  const graphic = await openViewer("graphic");
  await graphic.page.getByLabel("ປະເພດງານ", { exact: true }).selectOption("sports");
  await expect(graphic.page.locator("article")).toHaveCount(2);
  assert.equal(requests.find(request => request.role === "graphic").params.get("graphic_user_id"), `eq.${uid(2)}`);
  await graphic.context.close();
  assert.deepEqual(errors, []);
  console.log("PASS: configured/custom/legacy/unspecified categories, combined TYPE/month/search filters, ZIP contents, Excel categories, reload failures/recovery, mobile and graphic ownership; no backend writes");
} finally {
  await browser.close();
}
