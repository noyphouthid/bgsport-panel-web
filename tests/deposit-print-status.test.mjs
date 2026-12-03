import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

const { outputText } = ts.transpileModule(readFileSync(new URL("../lib/deposit-print-status.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
});
const compiled = { exports: {} };
new Function("module", "exports", outputText)(compiled, compiled.exports);
const { cancelDepositPrintError, CANCEL_DEPOSIT_PRINT_MIGRATION } = compiled.exports;

test("missing cancellation RPC identifies the migration, while permission and stale state errors are readable", () => {
  assert.match(cancelDepositPrintError({ message: "Could not find public.cancel_factory_deposit_print_stage in the schema cache" }), /20261201_cancel_deposit_print_stage\.sql/);
  assert.match(cancelDepositPrintError({ code: "PGRST202", message: "Function not found" }), new RegExp(CANCEL_DEPOSIT_PRINT_MIGRATION.replaceAll(".", "\\.")));
  assert.match(cancelDepositPrintError({ code: "42501", message: "Deposit access denied" }), /ບໍ່ມີສິດ/);
  assert.match(cancelDepositPrintError({ message: "Print status changed; reload and try again" }), /ຖືກປ່ຽນແລ້ວ/);
  assert.equal(cancelDepositPrintError({ message: "Network unavailable" }), "Network unavailable");
  assert.ok(cancelDepositPrintError({}));
});
