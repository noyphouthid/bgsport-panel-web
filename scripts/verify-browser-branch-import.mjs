// Run against the local dev server. All backend requests are mocked; no production sessions or writes.
// Adds a carrier, fills the downloaded template, previews and imports it, then uses the carrier on a bill.
// The mocked import runs the app's own checking code.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import * as XLSX from "xlsx";
const { chromium } = await import(process.argv[2] || "playwright");
process.loadEnvFile(new URL("../.env.local", import.meta.url));
const modules = {};
const load = (id) => {
  if (modules[id]) return modules[id];
  const compiled = { exports: {} };
  new Function("require", "module", "exports", ts.transpileModule(readFileSync(new URL(`../${id.slice(2)}.ts`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(load, compiled, compiled.exports);
  return (modules[id] = compiled.exports);
};
const { planBranchImport } = load("@/lib/branch-import"), { toManagedBranch } = load("@/lib/branch-settings"), { mergeCarriers } = load("@/lib/shipping-carriers");
const villages = load("@/lib/laos-villages").parseLaosVillages(JSON.parse(readFileSync(new URL("../lib/data/laos-villages.json", import.meta.url), "utf8")));
const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const user = { id: "00000000-0000-4000-8000-000000000001", email: "qa@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const profile = { ...user, auth_user_id: user.id, full_name: "QA Manager", role: "manager", is_active: true, permission_settings: {} };
const session = { access_token: "qa-token", refresh_token: "qa-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };
const files = mkdtempSync(join(tmpdir(), "branch-import-"));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const shot = async (page, name) => { if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true }); };
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  await context.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: `sb-${backend.hostname.split(".")[0]}-auth-token`, session });
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const carriers = [], branches = [], commits = [], errors = [];
  await context.route(`${backend.origin}/**`, (route) => {
    const table = new URL(route.request().url()).pathname.split("/").pop();
    const data = table === "user" ? user : table === "users" ? [profile] : [];
    return json(route, route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data) ? data[0] || null : data);
  });
  await context.route("**/api/**", (route) => {
    const req = route.request(), url = new URL(req.url()), body = req.method() === "GET" ? null : req.postDataJSON();
    if (url.pathname === "/api/shipping-carriers") {
      if (req.method() === "POST") carriers.push({ company: "C-1", name: body.name, is_custom: true, is_active: true });
      if (req.method() === "PATCH") {
        if (body.name) return json(route, { error: "ມີໃບບິນໃຊ້ຊື່ນີ້ແລ້ວ ຈຶ່ງປ່ຽນຊື່ບໍ່ໄດ້" }, 409);
        const saved = carriers.find((row) => row.company === body.id);
        if (saved) saved.is_active = body.isActive; else carriers.push({ company: body.id.toUpperCase(), name: "", is_custom: false, is_active: body.isActive });
      }
      return json(route, { carriers: mergeCarriers(carriers), ready: true });
    }
    if (url.pathname === "/api/shipping-branches/import") {
      const { planned, writes } = planBranchImport(body.rows, branches, mergeCarriers(carriers).find((item) => item.id === body.provider), villages);
      if (body.commit) { commits.push(writes); branches.push(...writes.map((row, index) => ({ ...row, id: `b${index}`, is_custom: true, address: null, latitude: null, longitude: null }))); }
      return json(route, { rows: planned, saved: body.commit ? writes.length : 0 });
    }
    const managed = branches.map((row) => toManagedBranch(row, villages));
    if (url.pathname === "/api/shipping-branches") return json(route, { branches: managed });
    if (url.pathname === "/api/transport-branches") {
      const provider = url.searchParams.get("provider");
      return json(route, { provider, sourceUrl: "", branches: managed.filter((row) => row.provider === provider).map((row) => ({ ...row, district: row.place.split(" · ")[0], province: row.place.split(" · ")[1], lat: null, lon: null })) });
    }
    return json(route, { counts: {} });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://localhost:3000/settings/shipping-branches");

  await page.getByRole("button", { name: "ຈັດການຂົນສົ່ງ", exact: true }).click();
  const manager = page.getByRole("region", { name: "ຈັດການຂົນສົ່ງ" });
  await manager.getByLabel("ຊື່ຂົນສົ່ງໃໝ່").fill("DHL Laos");
  await manager.getByRole("button", { name: "ເພີ່ມຂົນສົ່ງ", exact: true }).click();
  await manager.getByRole("listitem", { name: "DHL Laos" }).waitFor();
  await manager.getByRole("listitem", { name: "Mixay Express" }).getByRole("checkbox").click();
  await page.getByText("ປິດໃຊ້ງານແລ້ວ").waitFor();
  await manager.getByRole("button", { name: "ແກ້ຊື່ DHL Laos" }).click();
  await manager.getByLabel("ຊື່ຂົນສົ່ງ", { exact: true }).fill("DHL 2");
  await manager.getByRole("button", { name: "ບັນທຶກຊື່" }).click();
  await page.getByText("ມີໃບບິນໃຊ້ຊື່ນີ້ແລ້ວ").waitFor();
  await shot(page, "import-carriers");

  await page.getByRole("button", { name: "ນຳເຂົ້າ Excel", exact: true }).click();
  const panel = page.getByRole("region", { name: "ນຳເຂົ້າສາຂາ" });
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "ດາວໂຫຼດ Template" }).click();
  const template = join(files, "template.xlsx");
  await (await download).saveAs(template);
  const book = XLSX.read(readFileSync(template), { cellNF: true });
  assert.deepEqual(book.SheetNames, ["ສາຂາ", "ຕົວຢ່າງ", "ແຂວງ-ເມືອງ"]);
  const sheet = book.Sheets[book.SheetNames[0]];
  assert.deepEqual(["A1", "B1", "C1", "D1", "E1"].map((cell) => sheet[cell].v), ["ຊື່ສາຂາ", "ລະຫັດສາຂາ", "ແຂວງ", "ເມືອງ", "ບ້ານ"]);
  assert.equal(sheet.B2?.z, "@", "branch codes are text cells");

  await panel.getByLabel("ຂົນສົ່ງ", { exact: true }).selectOption({ label: "DHL Laos" });
  await panel.getByLabel("ໄຟລ໌ສາຂາ").setInputFiles(template);
  await panel.getByText("ບໍ່ມີຂໍ້ມູນສາຂາໃນໄຟລ໌").waitFor();
  XLSX.utils.sheet_add_aoa(sheet, [["ດົງໂດກ", "0007", "ນະຄອນຫຼວງວຽງຈັນ", "ໄຊທານີ", "ດົງໂດກ"], ["ພູວົງ", "", "ອັດຕະປື", "ພູວົງ", ""], ["ຜິດ", "", "ອັດຕະປື", "ໄຊທານີ", ""]], { origin: "A2" });
  const filled = join(files, "filled.xlsx");
  XLSX.writeFile(book, filled);
  await panel.getByLabel("ໄຟລ໌ສາຂາ").setInputFiles(filled);
  await panel.getByRole("status").filter({ hasText: "ຜິດພາດ 1" }).filter({ hasText: "ເພີ່ມໃໝ່ 2" }).waitFor();
  assert.equal(commits.length, 0, "a preview saves nothing");
  await shot(page, "import-preview");
  await panel.getByRole("button", { name: "ນຳເຂົ້າ 2 ສາຂາ" }).click();
  await page.getByRole("article", { name: "ດົງໂດກ" }).getByText("0007").waitFor();
  assert.deepEqual(commits[0].map((row) => [row.company, row.branch_name, row.branch_code, row.district]), [["C-1", "ດົງໂດກ", "0007", "ໄຊທານີ"], ["C-1", "ພູວົງ", null, "ພູວົງ"]]);
  const csv = Buffer.from("ຊື່ສາຂາ,ລະຫັດສາຂາ,ແຂວງ,ເມືອງ,ບ້ານ\nດົງໂດກ,0007,ນະຄອນຫຼວງວຽງຈັນ,ໄຊທານີ,ດົງໂດກ\n");
  await panel.getByLabel("ໄຟລ໌ສາຂາ").setInputFiles({ name: "again.csv", mimeType: "text/csv", buffer: csv });
  await panel.getByRole("status").filter({ hasText: "ຄືເກົ່າ 1" }).waitFor();
  assert.ok(await panel.getByRole("button", { name: "ນຳເຂົ້າ 0 ສາຂາ" }).isDisabled());
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling on a phone");
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.goto("http://localhost:3000/shipments/transport-note");
  const carrier = page.getByLabel("ຝາກຂົນສົ່ງ");
  await carrier.locator("option", { hasText: "DHL Laos" }).waitFor({ state: "attached" });
  assert.deepEqual(await carrier.locator("option").allTextContents(), ["ເລືອກຂົນສົ່ງ", "Anousith Express", "HAL Express", "Unitel Logistic", "DHL Laos", "ລົດໂດຍສານ"]);
  await carrier.selectOption("DHL Laos");
  const branch = page.getByLabel("ສາຂາ", { exact: true });
  await branch.locator("option", { hasText: "0007" }).waitFor({ state: "attached" });
  await branch.selectOption({ index: 1 });
  assert.notEqual(await branch.inputValue(), "");
  assert.equal(await carrier.inputValue(), "DHL Laos");
  await shot(page, "import-bill");
  assert.deepEqual(errors, []);
  console.log("ok");
} catch (error) {
  await shot(browser.contexts()[0].pages().at(-1), "import-fail");
  throw error;
} finally { await browser.close(); rmSync(files, { recursive: true, force: true }); }
