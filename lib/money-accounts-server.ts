import type { SupabaseClient } from "@supabase/supabase-js";
import {
  computeAccountBalances,
  moneyAccountsError,
  type MoneyAccountBalance,
  type MoneyAccountEntry,
} from "@/lib/money-accounts";

// Server-only helpers for /api/money: reading the money views and working
// out account balances. They use the service-role client.

const PAGE = 1000;
export const MAX_FLOW_ROWS = 20000;

export type RawFlow = { id: string; source: string; method: string; amount: number | string; occurred_at: string; order_id: string | null; note: string | null; account_id: string | null };
type FlowQuery = { start?: string; end?: string; taggedOnly?: boolean; accountId?: string };
type BalanceEntryRow = Pick<MoneyAccountEntry, "entry_type" | "from_account_id" | "to_account_id" | "amount_lak" | "occurred_at" | "cancelled_at">;
type BalanceCountRow = { account_id: string; counted_lak: number; counted_at: string; cancelled_at: string | null };

/** Reads a money view page by page; stops at MAX_FLOW_ROWS. */
export async function readFlows(db: SupabaseClient, view: string, query: FlowQuery) {
  const rows: RawFlow[] = [];
  for (let offset = 0; offset < MAX_FLOW_ROWS; offset += PAGE) {
    let request = db.from(view).select(query.taggedOnly ? "id,amount,occurred_at,account_id" : "id,source,method,amount,occurred_at,order_id,note,account_id");
    if (query.start) request = request.gte("occurred_at", query.start);
    if (query.end) request = request.lt("occurred_at", query.end);
    if (query.accountId) request = request.eq("account_id", query.accountId);
    else if (query.taggedOnly) request = request.not("account_id", "is", null);
    const page = await request.order("occurred_at", { ascending: false }).order("id").range(offset, offset + PAGE - 1);
    if (page.error) return { rows, error: page.error.message, truncated: false };
    const data = (page.data ?? []) as unknown as RawFlow[];
    rows.push(...data);
    if (data.length < PAGE) return { rows, error: null, truncated: false };
  }
  return { rows, error: null, truncated: true };
}

/**
 * Balances of the given accounts, or of one account. Money out and counts are
 * left out, with a warning, while their migrations have not been run, so
 * money in keeps working.
 */
export async function loadBalances(
  db: SupabaseClient,
  accountIds: string[],
  entries: BalanceEntryRow[],
  options: { accountId?: string } = {},
): Promise<{ balances: MoneyAccountBalance[]; warnings: string[]; outflowsReady: boolean; countsReady: boolean } | { error: string }> {
  const tagged = { taggedOnly: true, accountId: options.accountId };
  const [taggedIn, taggedOut, counts] = await Promise.all([
    readFlows(db, "money_inflow_v", tagged),
    readFlows(db, "money_outflow_v", tagged),
    (() => {
      const query = db.from("money_cash_counts").select("account_id,counted_lak,counted_at,cancelled_at").is("cancelled_at", null);
      return options.accountId ? query.eq("account_id", options.accountId) : query;
    })(),
  ]);
  if (taggedIn.error) return { error: moneyAccountsError(taggedIn.error) };
  const warnings: string[] = [];
  if (taggedOut.error) warnings.push(`ຍັງບໍ່ລວມເງິນຈ່າຍອອກ: ${moneyAccountsError(taggedOut.error)}`);
  if (counts.error) warnings.push(`ຍັງບໍ່ລວມການນັບເງິນ: ${moneyAccountsError(counts.error.message)}`);
  if (taggedIn.truncated || taggedOut.truncated) warnings.push("ລາຍການທີ່ລະບຸບັນຊີມີຫຼາຍເກີນ 20,000 ລາຍການ ຍອດຄົງເຫຼືອອາດບໍ່ຄົບ");

  const flows = [
    ...taggedIn.rows.map((row) => ({ account_id: row.account_id, amount: Number(row.amount) || 0, occurred_at: row.occurred_at, direction: "in" as const })),
    ...(taggedOut.error ? [] : taggedOut.rows.map((row) => ({ account_id: row.account_id, amount: Number(row.amount) || 0, occurred_at: row.occurred_at, direction: "out" as const }))),
  ];
  const countRows = counts.error ? [] : ((counts.data ?? []) as BalanceCountRow[]).map((row) => ({ ...row, counted_lak: Number(row.counted_lak) }));
  return {
    balances: computeAccountBalances(accountIds, entries.map((entry) => ({ ...entry, amount_lak: Number(entry.amount_lak) })), flows, countRows),
    warnings,
    outflowsReady: !taggedOut.error,
    countsReady: !counts.error,
  };
}
