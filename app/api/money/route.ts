import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
  isDateKey,
  moneyAccountsError,
  normalizeMethod,
  normalizeSource,
  summarizeFlows,
  vientianeRange,
  type MoneyAccountEntry,
  type MoneyCashCount,
  type MoneyDirection,
  type MoneyFlowRow,
} from "@/lib/money-accounts";
import { loadBalances, readFlows, type RawFlow } from "@/lib/money-accounts-server";

const headers = { "Cache-Control": "private, no-store" };
const MAX_DAYS = 366;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

type RawEntry = Omit<MoneyAccountEntry, "created_by_name"> & { created_by_user_id: string | null };
type RawCount = Omit<MoneyCashCount, "created_by_name"> & { created_by_user_id: string | null };

const toRow = (direction: MoneyDirection, codes: Map<string, string>) => (row: RawFlow): MoneyFlowRow => ({
  id: row.id,
  source: normalizeSource(row.source, direction),
  method: normalizeMethod(row.method),
  amount: Number(row.amount) || 0,
  occurred_at: row.occurred_at,
  order_id: row.order_id,
  note: row.note,
  account_id: row.account_id ?? null,
  order_code: row.order_id ? codes.get(row.order_id) ?? null : null,
});

/**
 * Money in and out in a date range (from, to: YYYY-MM-DD, Vientiane), split
 * into cash, transfer and unknown; every account's balance to date; the
 * hand-recorded entries; and the counts of the money. Parts whose migration
 * has not been run yet are left out with a warning.
 */
export async function GET(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);

  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  if (!isDateKey(from) || !isDateKey(to) || from > to) return fail("ຊ່ວງວັນທີບໍ່ຖືກຕ້ອງ", 400);
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= MAX_DAYS) return fail("ເລືອກໄດ້ບໍ່ເກີນ 1 ປີ", 400);
  const { start, end } = vientianeRange(from, to);

  const [inflows, outflows, accounts, entries, counts] = await Promise.all([
    readFlows(db, "money_inflow_v", { start, end }),
    readFlows(db, "money_outflow_v", { start, end }),
    db.from("money_accounts").select("id,kind,name,bank_name,account_number,account_holder,note,sort_order,is_active").order("sort_order").order("name"),
    db.from("money_account_entries")
      .select("id,entry_type,from_account_id,to_account_id,amount_lak,occurred_at,note,created_by_user_id,created_at,cancelled_at,cancel_reason")
      .order("occurred_at", { ascending: false }),
    db.from("money_cash_counts")
      .select("id,account_id,counted_at,expected_lak,counted_lak,difference_lak,denominations,note,created_by_user_id,cancelled_at,cancel_reason")
      .order("counted_at", { ascending: false }).limit(200),
  ]);
  if (inflows.error) return fail(moneyAccountsError(inflows.error), 500);
  if (accounts.error) return fail(moneyAccountsError(accounts.error.message), 500);
  if (entries.error) return fail(moneyAccountsError(entries.error.message), 500);
  const entryRows = (entries.data ?? []) as RawEntry[];

  const loaded = await loadBalances(db, (accounts.data ?? []).map((account) => account.id), entryRows);
  if ("error" in loaded) return fail(loaded.error, 500);

  // Order codes, 100 ids per request so the URL stays short.
  const outflowRows = outflows.error ? [] : outflows.rows;
  const orderIds = [...new Set([...inflows.rows, ...outflowRows].map((row) => row.order_id).filter((id): id is string => !!id))];
  const codes = new Map<string, string>();
  for (let index = 0; index < orderIds.length; index += 100) {
    const batch = await db.from("orders").select("id,order_code").in("id", orderIds.slice(index, index + 100));
    if (batch.error) return fail(batch.error.message, 500);
    for (const order of batch.data ?? []) codes.set(order.id, order.order_code);
  }

  const countRows = counts.error ? [] : ((counts.data ?? []) as RawCount[]);
  const userIds = [...new Set([...entryRows, ...countRows].map((row) => row.created_by_user_id).filter((id): id is string => !!id))];
  const names = new Map<string, string>();
  for (let index = 0; index < userIds.length; index += 100) {
    const users = await db.from("users").select("id,full_name").in("id", userIds.slice(index, index + 100));
    for (const user of users.data ?? []) names.set(user.id, user.full_name);
  }
  const nameOf = (id: string | null) => (id ? names.get(id) ?? null : null);

  const inRows = inflows.rows.map(toRow("in", codes));
  const outRows = outflowRows.map(toRow("out", codes));
  return NextResponse.json({
    summary: summarizeFlows(inRows),
    rows: inRows,
    outSummary: summarizeFlows(outRows),
    outRows,
    outflowsReady: loaded.outflowsReady && !outflows.error,
    countsReady: loaded.countsReady,
    truncated: inflows.truncated || outflows.truncated,
    warnings: loaded.warnings,
    balances: loaded.balances,
    accounts: accounts.data ?? [],
    entries: entryRows.map(({ created_by_user_id, ...row }) => ({ ...row, amount_lak: Number(row.amount_lak), created_by_name: nameOf(created_by_user_id) })),
    counts: countRows.map(({ created_by_user_id, ...row }) => ({
      ...row,
      expected_lak: Number(row.expected_lak),
      counted_lak: Number(row.counted_lak),
      difference_lak: Number(row.difference_lak),
      created_by_name: nameOf(created_by_user_id),
    })),
  }, { headers });
}
