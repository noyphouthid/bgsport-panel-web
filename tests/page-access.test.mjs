import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
function load(path, deps = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
  const compiled = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => { assert.ok(name in deps, name); return deps[name]; }, compiled, compiled.exports);
  return compiled.exports;
}
const permissions = load("../lib/user-permissions.ts", { "@/lib/app-navigation": load("../lib/app-navigation.ts") });
const access = load("../lib/access-control.ts", { "@/lib/user-permissions": permissions });
const pages = ["/shipments/branches", "/settings/shipping-branches", "/settings/delivery-locations"];

async function allowed(page, role, permission_settings = {}, error = null) {
  const single = async () => ({ data: error ? null : { permission_settings }, error });
  const { getPageActor } = load("../lib/page-access.ts", {
    "@/lib/access-control": access, "@/lib/user-permissions": permissions,
    "@/lib/admin-api-auth": { getActorFromAuthHeader: async () => (role ? { role, profileId: "u1" } : null) },
    "@/lib/supabase-admin": { getSupabaseAdmin: () => ({ from: () => ({ select: () => ({ eq: () => ({ single }) }) }) }) },
  });
  return !!(await getPageActor("Bearer x", page));
}

test("the new pages can be granted and denied per employee in /users/permissions", () => {
  for (const page of pages) {
    assert.ok(permissions.ACCESS_PERMISSION_ITEMS.some((item) => item.key === page), page);
    assert.equal(access.isRoleLockedPath(page), false, page);
  }
});

test("the API follows role defaults, grants and denials", async () => {
  const [directory, branches, locations] = pages;
  assert.equal(await allowed(directory, "staff"), true);
  assert.equal(await allowed(directory, "staff", { access: { [directory]: "deny" } }), false);
  assert.equal(await allowed(branches, "manager"), true);
  assert.equal(await allowed(branches, "manager", { access: { [branches]: "deny" } }), false);
  for (const page of [branches, locations]) {
    assert.equal(await allowed(page, "staff"), false);
    assert.equal(await allowed(page, "staff", { access: { [page]: "allow" } }), true);
    assert.equal(await allowed(page, "agent", { access: { [page]: "allow" } }), false);
    assert.equal(await allowed(page, "superadmin", { access: { [page]: "deny" } }), true);
    assert.equal(await allowed(page, null), false);
    assert.equal(await allowed(page, "staff", { access: { [page]: "allow" } }, { message: "down" }), false, "a failed lookup refuses");
  }
  assert.equal(await allowed(locations, "manager", { access: { [branches]: "allow" } }), false, "a grant covers one page");
});
