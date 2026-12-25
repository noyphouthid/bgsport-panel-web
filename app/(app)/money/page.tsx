"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import Swal from "sweetalert2";
import { AlertTriangle, ArrowDownLeft, ArrowRight, ArrowUpRight, Banknote, CircleHelp, ClipboardCheck, Landmark, LoaderCircle, Plus, RefreshCw, Settings2, Undo2, Wallet } from "lucide-react";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import {
  LAK_DENOMINATIONS,
  METHOD_LABELS,
  MONEY_METHODS,
  MONEY_SOURCES,
  OUTFLOW_SOURCES,
  SOURCE_LABELS,
  accountLabel,
  type MoneyAccount,
  type MoneyAccountBalance,
  type MoneyAccountEntry,
  type MoneyCashCount,
  type MoneyDirection,
  type MoneyEntryType,
  type MoneyFlowRow,
  type MoneyMethod,
  type MoneySource,
  type MoneySummary,
} from "@/lib/money-accounts";
import { Modal, cardClass, formatLak, inputClass, primaryButtonClass, readJson, secondaryButtonClass, todayInVientiane } from "../profit-split/_components/shared";

type MoneyData = {
  summary: MoneySummary;
  rows: MoneyFlowRow[];
  outSummary: MoneySummary;
  outRows: MoneyFlowRow[];
  outflowsReady: boolean;
  countsReady: boolean;
  truncated: boolean;
  warnings: string[];
  balances: MoneyAccountBalance[];
  accounts: MoneyAccount[];
  entries: MoneyAccountEntry[];
  counts: MoneyCashCount[];
};

// Literal class names so Tailwind keeps them. Blue and teal render green in
// this theme, so methods use amber, sky and slate.
const METHOD_STYLES: Record<MoneyMethod, { chip: string; icon: typeof Banknote }> = {
  cash: { chip: "bg-amber-50 text-amber-800", icon: Banknote },
  transfer: { chip: "bg-sky-50 text-sky-800", icon: Landmark },
  unknown: { chip: "bg-slate-100 text-slate-700", icon: CircleHelp },
};
const FLOW_LABELS: Record<MoneyDirection, { tab: string; total: string; list: string; account: string }> = {
  in: { tab: "ເງິນຮັບເຂົ້າ", total: "ເງິນຮັບທັງໝົດ", list: "ລາຍການເງິນຮັບ", account: "ແຍກຕາມບັນຊີທີ່ຮັບເງິນ" },
  out: { tab: "ເງິນຈ່າຍອອກ", total: "ເງິນຈ່າຍທັງໝົດ", list: "ລາຍການເງິນຈ່າຍ", account: "ແຍກຕາມບັນຊີທີ່ຈ່າຍເງິນ" },
};
const PAGE_SIZE = 200;

const monthStart = (date: string) => `${date.slice(0, 7)}-01`;
function previousMonthRange(today: string) {
  const first = new Date(`${monthStart(today)}T00:00:00Z`);
  const lastOfPrevious = new Date(first.getTime() - 86_400_000).toISOString().slice(0, 10);
  return { from: monthStart(lastOfPrevious), to: lastOfPrevious };
}
const dateTime = (value: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Vientiane", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
const dateOnly = (value: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Vientiane", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(value));
// Rows dated by a day rather than a moment show no clock time.
const DAY_SOURCES = new Set<MoneySource>(["deposit", "design_deposit", "payroll"]);

export default function MoneyPage() {
  const today = todayInVientiane();
  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(today);
  const [data, setData] = useState<MoneyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flow, setFlow] = useState<MoneyDirection>("in");
  const [methodFilter, setMethodFilter] = useState<MoneyMethod | "all">("all");
  const [untaggedOnly, setUntaggedOnly] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [tagAccountId, setTagAccountId] = useState("");
  const [tagging, setTagging] = useState(false);
  const [dialog, setDialog] = useState<MoneyEntryType | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [countFor, setCountFor] = useState<{ account: MoneyAccount; balance: MoneyAccountBalance } | null>(null);

  const load = useCallback(async () => {
    if (!from || !to || from > to) return setError("ຊ່ວງວັນທີບໍ່ຖືກຕ້ອງ");
    setLoading(true);
    setError(null);
    try {
      setData(await readJson<MoneyData>(await authenticatedFetch(`/api/money?from=${from}&to=${to}`)));
      setVisible(PAGE_SIZE);
      setSelected(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : "ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ");
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const switchFlow = (next: MoneyDirection) => {
    setFlow(next);
    setSelected(new Set());
    setMethodFilter("all");
    setUntaggedOnly(false);
    setVisible(PAGE_SIZE);
  };

  const accountsById = useMemo(() => new Map((data?.accounts ?? []).map((account) => [account.id, account])), [data]);
  const activeAccounts = useMemo(() => (data?.accounts ?? []).filter((account) => account.is_active), [data]);
  const summary = flow === "in" ? data?.summary : data?.outSummary;
  const sources: MoneySource[] = flow === "in" ? MONEY_SOURCES : OUTFLOW_SOURCES;
  const rows = useMemo(
    () => ((flow === "in" ? data?.rows : data?.outRows) ?? []).filter((row) => (methodFilter === "all" || row.method === methodFilter) && (!untaggedOnly || !row.account_id)),
    [data, flow, methodFilter, untaggedOnly],
  );
  const shownRows = rows.slice(0, visible);
  const allShownSelected = shownRows.length > 0 && shownRows.every((row) => selected.has(row.id));
  const usedSources = sources.filter((source) => summary && MONEY_METHODS.some((method) => summary.bySource[source][method] > 0));

  // Balances to date: accounts in use, plus switched-off ones still holding money.
  const balanceCards = useMemo(() => {
    const byId = new Map((data?.balances ?? []).map((row) => [row.account_id, row]));
    return (data?.accounts ?? [])
      .map((account) => ({ account, balance: byId.get(account.id) }))
      .filter((item): item is { account: MoneyAccount; balance: MoneyAccountBalance } => !!item.balance && (item.account.is_active || item.balance.balance !== 0));
  }, [data]);
  const totalsByKind = useMemo(() => balanceCards.reduce(
    (sum, { account, balance }) => ({ ...sum, [account.kind]: sum[account.kind] + balance.balance }),
    { cash: 0, bank: 0 },
  ), [balanceCards]);
  const withoutOpening = balanceCards.filter(({ account, balance }) => account.is_active && !balance.base_at);
  // Cash rows in the loaded range that no account was given for: a count
  // made before they are tagged would miss them.
  const untaggedCash = useMemo(
    () => [...(data?.rows ?? []), ...(data?.outRows ?? [])].filter((row) => row.method === "cash" && !row.account_id).length,
    [data],
  );

  const toggleRow = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleShown = () => setSelected((current) => {
    const next = new Set(current);
    for (const row of shownRows) if (allShownSelected) next.delete(row.id); else next.add(row.id);
    return next;
  });

  const applyTag = async (clear: boolean) => {
    const sourceKeys = [...selected];
    if (!sourceKeys.length) return;
    if (!clear && !tagAccountId) return toast.error("ກະລຸນາເລືອກບັນຊີ");
    setTagging(true);
    try {
      for (let index = 0; index < sourceKeys.length; index += 500) {
        await readJson(await authenticatedFetch("/api/money/tags", {
          method: clear ? "DELETE" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sourceKeys: sourceKeys.slice(index, index + 500), accountId: clear ? undefined : tagAccountId }),
        }));
      }
      toast.success(clear ? "ລ້າງບັນຊີແລ້ວ" : `ລະບຸບັນຊີ ${sourceKeys.length.toLocaleString("en-US")} ລາຍການແລ້ວ`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ບັນທຶກບໍ່ສຳເລັດ");
    } finally {
      setTagging(false);
    }
  };

  const cancelCount = async (count: MoneyCashCount) => {
    const answer = await Swal.fire({
      title: "ຍົກເລີກການນັບນີ້?",
      text: `ນັບໄດ້ ${formatLak(count.counted_lak)} · ຍອດຂອງບັນຊີຈະກັບໄປນັບຈາກຍອດກ່ອນໜ້າ`,
      input: "text",
      inputPlaceholder: "ເຫດຜົນ",
      inputValidator: (value) => (!value?.trim() ? "ກະລຸນາປ້ອນເຫດຜົນ" : undefined),
      showCancelButton: true,
      confirmButtonText: "ຍົກເລີກການນັບ",
      cancelButtonText: "ປິດ",
    });
    if (!answer.isConfirmed) return;
    setBusyId(count.id);
    try {
      await readJson(await authenticatedFetch("/api/money/counts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: count.id, reason: String(answer.value).trim() }),
      }));
      toast.success("ຍົກເລີກການນັບແລ້ວ");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ຍົກເລີກບໍ່ສຳເລັດ");
    } finally {
      setBusyId(null);
    }
  };

  const cancelEntry = async (entry: MoneyAccountEntry) => {
    const answer = await Swal.fire({
      title: "ຍົກເລີກລາຍການນີ້?",
      text: `${formatLak(entry.amount_lak)} · ລາຍການຈະຍັງຢູ່ໃນປະຫວັດ`,
      input: "text",
      inputPlaceholder: "ເຫດຜົນ",
      inputValidator: (value) => (!value?.trim() ? "ກະລຸນາປ້ອນເຫດຜົນ" : undefined),
      showCancelButton: true,
      confirmButtonText: "ຍົກເລີກລາຍການ",
      cancelButtonText: "ປິດ",
    });
    if (!answer.isConfirmed) return;
    setBusyId(entry.id);
    try {
      await readJson(await authenticatedFetch("/api/money/entries", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: entry.id, reason: String(answer.value).trim() }),
      }));
      toast.success("ຍົກເລີກລາຍການແລ້ວ");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ຍົກເລີກບໍ່ສຳເລັດ");
    } finally {
      setBusyId(null);
    }
  };

  const setRange = (range: { from: string; to: string }) => { setFrom(range.from); setTo(range.to); };
  const net = data ? data.summary.total - data.outSummary.total : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black text-slate-900"><Wallet size={24} />ຍອດເງິນສົດ-ເງິນໂອນ</h1>
          <p className="mt-1 text-sm text-slate-500">ຍອດເງິນຄົງເຫຼືອແຕ່ລະບັນຊີ, ເງິນຮັບເຂົ້າ ແລະ ເງິນຈ່າຍອອກ ແຍກເປັນເງິນສົດ ແລະ ເງິນໂອນ</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/settings/bank-accounts" className={secondaryButtonClass}><Settings2 size={16} />ຕັ້ງຄ່າບັນຊີ</Link>
          <button type="button" onClick={() => void load()} disabled={loading} className={secondaryButtonClass}>
            {loading ? <LoaderCircle size={16} className="animate-spin" /> : <RefreshCw size={16} />}ໂຫຼດໃໝ່
          </button>
        </div>
      </div>

      {error && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-700">{error}</div>}
      {data?.warnings.map((warning) => (
        <div key={warning} role="status" className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800"><AlertTriangle size={18} className="shrink-0" />{warning}</div>
      ))}

      {data && (
        <section className={cardClass} aria-label="ຍອດເງິນຄົງເຫຼືອ">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-black text-slate-900">ຍອດເງິນຄົງເຫຼືອ ຮອດປັດຈຸບັນ</h2>
              <p className="mt-1 text-xs text-slate-500">ຍອດຍົກມາ ຫຼື ຍອດນັບລ່າສຸດ + ເງິນຮັບ − ເງິນຈ່າຍ ± ໂອນລະຫວ່າງບັນຊີ · ນັບສະເພາະລາຍການທີ່ລະບຸບັນຊີແລ້ວ</p>
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <span className="font-bold text-amber-800">ເງິນສົດ <b className="text-lg tabular-nums">{formatLak(totalsByKind.cash)}</b></span>
              <span className="font-bold text-sky-800">ໃນທະນາຄານ <b className="text-lg tabular-nums">{formatLak(totalsByKind.bank)}</b></span>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {balanceCards.map(({ account, balance }) => (
              <article key={account.id} className={`rounded-2xl border p-4 ${balance.balance < 0 ? "border-rose-200 bg-rose-50" : "border-slate-100"}`}>
                <p className="flex items-center gap-2 text-sm font-bold text-slate-700">
                  {account.kind === "cash" ? <Banknote size={16} className="shrink-0 text-amber-700" /> : <Landmark size={16} className="shrink-0 text-sky-700" />}
                  <span className="truncate">{accountLabel(account)}</span>
                  {!account.is_active && <span className="rounded-full bg-slate-100 px-2 text-xs">ປິດໃຊ້ງານ</span>}
                </p>
                <p className={`mt-2 text-2xl font-black tabular-nums ${balance.balance < 0 ? "text-rose-700" : "text-slate-900"}`}>{formatLak(balance.balance)}</p>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs text-slate-500">
                  <dt>
                    {balance.base_kind === "count" ? "ນັບລ່າສຸດ" : "ຍອດຍົກມາ"}
                    {balance.base_at ? ` (${balance.base_kind === "count" ? dateTime(balance.base_at) : dateOnly(balance.base_at)})` : ""}
                  </dt>
                  <dd className="text-right tabular-nums">{balance.base_at ? formatLak(balance.base) : "ຍັງບໍ່ຕັ້ງ"}</dd>
                  <dt>+ ເງິນຮັບ</dt><dd className="text-right tabular-nums">{formatLak(balance.inflow)}</dd>
                  <dt>− ເງິນຈ່າຍ</dt><dd className="text-right tabular-nums">{formatLak(balance.outflow)}</dd>
                  <dt>± ໂອນລະຫວ່າງບັນຊີ</dt><dd className="text-right tabular-nums">{formatLak(balance.transfer_in - balance.transfer_out)}</dd>
                </dl>
                {account.is_active && data.countsReady && data.outflowsReady && (
                  <button type="button" onClick={() => setCountFor({ account, balance })} className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-black text-slate-700 hover:bg-slate-50">
                    <ClipboardCheck size={14} />{account.kind === "cash" ? "ນັບເງິນສົດ / ປິດຍອດ" : "ກວດຍອດກັບ statement"}
                  </button>
                )}
              </article>
            ))}
            {!balanceCards.length && <p className="text-sm text-slate-500">ຍັງບໍ່ມີບັນຊີ · <Link href="/settings/bank-accounts" className="font-bold underline">ເພີ່ມບັນຊີ</Link></p>}
          </div>
          {withoutOpening.length > 0 && (
            <p className="mt-3 text-sm text-slate-500">
              ບັນຊີ {withoutOpening.map(({ account }) => account.name).join(", ")} ຍັງບໍ່ໄດ້ຕັ້ງຍອດຍົກມາ, ຍອດຄົງເຫຼືອຈຶ່ງນັບແຕ່ລາຍການທີ່ລະບຸບັນຊີເທົ່ານັ້ນ.
              {" "}<button type="button" onClick={() => setDialog("opening")} className="font-bold underline">ຕັ້ງຍອດຍົກມາ</button>
            </p>
          )}
        </section>
      )}

      <section className={`${cardClass} flex flex-wrap items-end gap-3`} aria-label="ຊ່ວງວັນທີ">
        <label className="text-sm font-bold text-slate-700">ແຕ່ວັນທີ<input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} className={`${inputClass} mt-1`} /></label>
        <label className="text-sm font-bold text-slate-700">ຫາວັນທີ<input type="date" value={to} min={from} max={today} onChange={(event) => setTo(event.target.value)} className={`${inputClass} mt-1`} /></label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondaryButtonClass} onClick={() => setRange({ from: today, to: today })}>ມື້ນີ້</button>
          <button type="button" className={secondaryButtonClass} onClick={() => setRange({ from: monthStart(today), to: today })}>ເດືອນນີ້</button>
          <button type="button" className={secondaryButtonClass} onClick={() => setRange(previousMonthRange(today))}>ເດືອນກ່ອນ</button>
        </div>
        {data && (
          <div className="ml-auto flex flex-wrap gap-4 text-sm">
            <span className="flex items-center gap-1 font-bold text-slate-600"><ArrowDownLeft size={16} />ຮັບ <b className="tabular-nums text-slate-900">{formatLak(data.summary.total)}</b></span>
            {data.outflowsReady && <span className="flex items-center gap-1 font-bold text-slate-600"><ArrowUpRight size={16} />ຈ່າຍ <b className="tabular-nums text-slate-900">{formatLak(data.outSummary.total)}</b></span>}
            {data.outflowsReady && <span className="font-bold text-slate-600">ສຸດທິ <b className={`tabular-nums ${net < 0 ? "text-rose-700" : "text-slate-900"}`}>{formatLak(net)}</b></span>}
          </div>
        )}
      </section>

      {data && (
        <div role="tablist" aria-label="ເງິນຮັບ ຫຼື ເງິນຈ່າຍ" className="flex gap-2">
          {(["in", "out"] as const).map((key) => (
            <button key={key} type="button" role="tab" aria-selected={flow === key} disabled={key === "out" && !data.outflowsReady} onClick={() => switchFlow(key)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-black disabled:opacity-40 ${flow === key ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-700"}`}>
              {key === "in" ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}{FLOW_LABELS[key].tab}
            </button>
          ))}
        </div>
      )}

      {summary && data && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="ສະຫຼຸບ">
            {MONEY_METHODS.map((method) => {
              const Icon = METHOD_STYLES[method].icon;
              const active = methodFilter === method;
              return (
                <button key={method} type="button" aria-pressed={active} onClick={() => setMethodFilter(active ? "all" : method)}
                  className={`${cardClass} text-left transition ${active ? "ring-2 ring-slate-900" : "hover:border-slate-300"}`}>
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-black ${METHOD_STYLES[method].chip}`}><Icon size={14} />{METHOD_LABELS[method]}</span>
                  <p className="mt-3 text-2xl font-black text-slate-900">{formatLak(summary.byMethod[method])}</p>
                  <p className="mt-1 text-xs text-slate-500">{summary.total ? `${Math.round((summary.byMethod[method] / summary.total) * 100)}% ຂອງ${FLOW_LABELS[flow].total}` : "-"}</p>
                </button>
              );
            })}
            <div className={`${cardClass} bg-slate-900 text-white`}>
              <span className="text-xs font-black text-slate-300">{FLOW_LABELS[flow].total}</span>
              <p className="mt-3 text-2xl font-black">{formatLak(summary.total)}</p>
              <p className="mt-1 text-xs text-slate-300">{summary.count.toLocaleString("en-US")} ລາຍການ</p>
            </div>
          </section>

          {summary.byMethod.unknown > 0 && (
            <p className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
              <b>ບໍ່ລະບຸ</b> ແມ່ນລາຍການທີ່ລະບົບເດີມບໍ່ໄດ້ບັນທຶກວ່າເປັນເງິນສົດ ຫຼື ເງິນໂອນ. ເລືອກລາຍການໃນຕາຕະລາງລຸ່ມນີ້ ແລ້ວລະບຸບັນຊີໄດ້.
            </p>
          )}

          {summary.total > 0 && (
            <section className={cardClass} aria-label={FLOW_LABELS[flow].account}>
              <h2 className="mb-3 font-black text-slate-900">{FLOW_LABELS[flow].account}</h2>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {data.accounts.filter((account) => summary.byAccount[account.id]).map((account) => (
                  <div key={account.id} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 p-3">
                    <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-slate-800">
                      {account.kind === "cash" ? <Banknote size={16} className="shrink-0 text-amber-700" /> : <Landmark size={16} className="shrink-0 text-sky-700" />}
                      <span className="truncate">{accountLabel(account)}</span>
                    </span>
                    <span className="font-black tabular-nums">{formatLak(summary.byAccount[account.id])}</span>
                  </div>
                ))}
                {summary.byAccount[""] > 0 && (
                  <button type="button" onClick={() => { setUntaggedOnly(true); setMethodFilter("all"); }} className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-300 p-3 text-left hover:bg-slate-50">
                    <span className="flex items-center gap-2 text-sm font-bold text-slate-600"><CircleHelp size={16} />ຍັງບໍ່ລະບຸບັນຊີ</span>
                    <span className="font-black tabular-nums text-slate-700">{formatLak(summary.byAccount[""])}</span>
                  </button>
                )}
              </div>
            </section>
          )}

          {usedSources.length > 0 && (
            <section className={cardClass} aria-label="ແຍກຕາມແຫຼ່ງເງິນ">
              <h2 className="mb-3 font-black text-slate-900">ແຍກຕາມແຫຼ່ງເງິນ</h2>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                    <th className="py-2 pr-3">ແຫຼ່ງເງິນ</th>
                    {MONEY_METHODS.map((method) => <th key={method} className="py-2 pr-3 text-right">{METHOD_LABELS[method]}</th>)}
                    <th className="py-2 text-right">ລວມ</th>
                  </tr></thead>
                  <tbody>
                    {usedSources.map((source) => {
                      const cells = summary.bySource[source];
                      return (
                        <tr key={source} className="border-b border-slate-50">
                          <td className="py-2 pr-3 font-bold text-slate-800">{SOURCE_LABELS[source]}</td>
                          {MONEY_METHODS.map((method) => <td key={method} className="py-2 pr-3 text-right tabular-nums">{cells[method] ? formatLak(cells[method]) : "-"}</td>)}
                          <td className="py-2 text-right font-black tabular-nums">{formatLak(cells.cash + cells.transfer + cells.unknown)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className={cardClass} aria-label={FLOW_LABELS[flow].list}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-black text-slate-900">{FLOW_LABELS[flow].list} {methodFilter !== "all" && `· ${METHOD_LABELS[methodFilter]}`}</h2>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm font-bold text-slate-700">
                  <input type="checkbox" checked={untaggedOnly} onChange={(event) => setUntaggedOnly(event.target.checked)} />ສະເພາະທີ່ຍັງບໍ່ລະບຸບັນຊີ
                </label>
                <select value={methodFilter} onChange={(event) => setMethodFilter(event.target.value as MoneyMethod | "all")} className={`${inputClass} w-auto`} aria-label="ກັ່ນຕອງຕາມປະເພດເງິນ">
                  <option value="all">ທຸກປະເພດ</option>
                  {MONEY_METHODS.map((method) => <option key={method} value={method}>{METHOD_LABELS[method]}</option>)}
                </select>
              </div>
            </div>
            {selected.size > 0 && (
              <div className="sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-2xl bg-slate-900 p-3 text-white" role="region" aria-label="ລະບຸບັນຊີ">
                <span className="text-sm font-black">ເລືອກ {selected.size.toLocaleString("en-US")} ລາຍການ</span>
                {selected.size < rows.length && (
                  <button type="button" disabled={tagging} onClick={() => setSelected(new Set(rows.map((row) => row.id)))} className="rounded-xl px-3 py-2 text-sm font-bold text-slate-300 underline hover:bg-slate-800">
                    ເລືອກທັງໝົດ {rows.length.toLocaleString("en-US")} ລາຍການ
                  </button>
                )}
                <select value={tagAccountId} onChange={(event) => setTagAccountId(event.target.value)} disabled={tagging} className="rounded-xl px-3 py-2 text-sm font-bold text-slate-900" aria-label="ບັນຊີ">
                  <option value="">{flow === "in" ? "ເລືອກບັນຊີທີ່ຮັບເງິນ…" : "ເລືອກບັນຊີທີ່ຈ່າຍເງິນ…"}</option>
                  {activeAccounts.map((account) => <option key={account.id} value={account.id}>{METHOD_LABELS[account.kind === "cash" ? "cash" : "transfer"]} · {accountLabel(account)}</option>)}
                </select>
                <button type="button" disabled={tagging || !tagAccountId} onClick={() => void applyTag(false)} className="inline-flex items-center gap-2 rounded-xl bg-green-300 px-4 py-2 text-sm font-black text-slate-950 disabled:opacity-40">
                  {tagging && <LoaderCircle size={16} className="animate-spin" />}ລະບຸບັນຊີ
                </button>
                <button type="button" disabled={tagging} onClick={() => void applyTag(true)} className="rounded-xl px-3 py-2 text-sm font-bold text-slate-300 hover:bg-slate-800">ລ້າງບັນຊີ</button>
                <button type="button" disabled={tagging} onClick={() => setSelected(new Set())} className="ml-auto rounded-xl px-3 py-2 text-sm font-bold text-slate-300 hover:bg-slate-800">ຍົກເລີກການເລືອກ</button>
              </div>
            )}
            {data.truncated && <p className="mb-3 text-sm font-bold text-amber-800">ລາຍການຫຼາຍເກີນ 20,000 ລາຍການ ກະລຸນາເລືອກຊ່ວງວັນທີໃຫ້ສັ້ນລົງ</p>}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                  <th className="w-8 py-2 pr-2"><input type="checkbox" checked={allShownSelected} onChange={toggleShown} aria-label="ເລືອກທັງໝົດທີ່ສະແດງ" /></th>
                  <th className="py-2 pr-3">ວັນທີ</th><th className="py-2 pr-3">ແຫຼ່ງເງິນ</th><th className="py-2 pr-3">ອໍເດີ</th>
                  <th className="py-2 pr-3">ປະເພດເງິນ</th><th className="py-2 pr-3">ບັນຊີ</th><th className="py-2 pr-3 text-right">ຈຳນວນ</th><th className="py-2">ໝາຍເຫດ</th>
                </tr></thead>
                <tbody>
                  {shownRows.map((row) => (
                    <tr key={row.id} className={`border-b border-slate-50 align-top ${selected.has(row.id) ? "bg-slate-50" : ""}`}>
                      <td className="py-2 pr-2"><input type="checkbox" checked={selected.has(row.id)} onChange={() => toggleRow(row.id)} aria-label="ເລືອກລາຍການ" /></td>
                      <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{DAY_SOURCES.has(row.source) ? dateOnly(row.occurred_at) : dateTime(row.occurred_at)}</td>
                      <td className="py-2 pr-3">{SOURCE_LABELS[row.source]}</td>
                      <td className="py-2 pr-3">{row.order_id ? <Link href={`/orders/${row.order_id}/edit`} className="font-bold underline-offset-2 hover:underline">{row.order_code || "ເບິ່ງອໍເດີ"}</Link> : "-"}</td>
                      <td className="py-2 pr-3"><span className={`rounded-full px-2 py-0.5 text-xs font-black ${METHOD_STYLES[row.method].chip}`}>{METHOD_LABELS[row.method]}</span></td>
                      <td className="py-2 pr-3 text-slate-700">{row.account_id ? accountLabel(accountsById.get(row.account_id)) : <span className="text-slate-400">-</span>}</td>
                      <td className="py-2 pr-3 text-right font-black tabular-nums">{formatLak(row.amount)}</td>
                      <td className="py-2 text-slate-500">{row.note || ""}</td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td colSpan={8} className="py-8 text-center text-slate-500">ບໍ່ມີລາຍການໃນຊ່ວງນີ້</td></tr>}
                </tbody>
              </table>
            </div>
            {rows.length > visible && (
              <button type="button" onClick={() => setVisible((count) => count + PAGE_SIZE)} className={`${secondaryButtonClass} mt-3`}>ສະແດງເພີ່ມ ({(rows.length - visible).toLocaleString("en-US")} ລາຍການ)</button>
            )}
          </section>
        </>
      )}

      {data?.countsReady && (
        <section className={cardClass} aria-label="ປະຫວັດການນັບເງິນ">
          <h2 className="font-black text-slate-900">ປະຫວັດການນັບເງິນ / ປິດຍອດ</h2>
          <p className="mb-3 mt-1 text-xs text-slate-500">ການນັບແຕ່ລະຄັ້ງບັນທຶກຍອດທີ່ລະບົບຄາດໄວ້ ທຽບກັບຍອດທີ່ນັບໄດ້ຈິງ. ຍອດທີ່ນັບໄດ້ຈະກາຍເປັນຍອດຕັ້ງຕົ້ນໃໝ່ຂອງບັນຊີ</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="py-2 pr-3">ວັນທີ</th><th className="py-2 pr-3">ບັນຊີ</th><th className="py-2 pr-3 text-right">ລະບົບຄາດໄວ້</th>
                <th className="py-2 pr-3 text-right">ນັບໄດ້</th><th className="py-2 pr-3 text-right">ສ່ວນຕ່າງ</th><th className="py-2 pr-3">ໝາຍເຫດ</th><th className="py-2" />
              </tr></thead>
              <tbody>
                {data.counts.map((count) => {
                  const cancelled = !!count.cancelled_at;
                  const diff = count.difference_lak;
                  return (
                    <tr key={count.id} className={`border-b border-slate-50 align-top ${cancelled ? "text-slate-400" : ""}`}>
                      <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{dateTime(count.counted_at)}</td>
                      <td className="py-2 pr-3">{accountLabel(accountsById.get(count.account_id))}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatLak(count.expected_lak)}</td>
                      <td className={`py-2 pr-3 text-right font-black tabular-nums ${cancelled ? "line-through" : ""}`}>{formatLak(count.counted_lak)}</td>
                      <td className={`py-2 pr-3 text-right font-black tabular-nums ${cancelled ? "" : diff < 0 ? "text-rose-700" : diff > 0 ? "text-amber-700" : "text-slate-500"}`}>
                        {diff === 0 ? "ກົງກັນ" : `${diff > 0 ? "+" : ""}${formatLak(diff)}`}
                      </td>
                      <td className="py-2 pr-3">
                        {count.note}
                        {count.denominations && Object.keys(count.denominations).length > 0 && (
                          <span className="block text-xs text-slate-400">
                            {Object.entries(count.denominations).sort(([a], [b]) => Number(b) - Number(a)).map(([note, pieces]) => `${Number(note).toLocaleString("en-US")}×${pieces}`).join(" · ")}
                          </span>
                        )}
                        {count.created_by_name && <span className="block text-xs text-slate-400">ໂດຍ {count.created_by_name}</span>}
                        {cancelled && <span className="block text-xs font-bold text-rose-700">ຍົກເລີກແລ້ວ: {count.cancel_reason}</span>}
                      </td>
                      <td className="py-2 text-right">
                        {!cancelled && (
                          <button type="button" disabled={busyId === count.id} onClick={() => void cancelCount(count)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100 disabled:opacity-40">
                            <Undo2 size={14} />ຍົກເລີກ
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!data.counts.length && <tr><td colSpan={7} className="py-8 text-center text-slate-500">ຍັງບໍ່ມີການນັບເງິນ · ກົດ &quot;ນັບເງິນສົດ / ປິດຍອດ&quot; ໃນບັດຂອງບັນຊີ</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {data && (
        <section className={cardClass} aria-label="ຍອດຍົກມາ ແລະ ການໂອນລະຫວ່າງບັນຊີ">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-black text-slate-900">ຍອດຍົກມາ ແລະ ການໂອນລະຫວ່າງບັນຊີ</h2>
              <p className="mt-1 text-xs text-slate-500">ບັນທຶກເອງ: ຍອດເງິນເລີ່ມຕົ້ນຂອງແຕ່ລະບັນຊີ ແລະ ການຍ້າຍເງິນ ເຊັ່ນ ເອົາເງິນສົດໄປຝາກທະນາຄານ</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!activeAccounts.length} onClick={() => setDialog("opening")} className={secondaryButtonClass}><Plus size={16} />ຕັ້ງຍອດຍົກມາ</button>
              <button type="button" disabled={activeAccounts.length < 2} onClick={() => setDialog("transfer")} className={primaryButtonClass}><ArrowRight size={16} />ຝາກ/ໂອນລະຫວ່າງບັນຊີ</button>
            </div>
          </div>
          {activeAccounts.length < 2 && (
            <p className="mb-3 text-sm text-slate-500">ຕ້ອງມີຢ່າງໜ້ອຍ 2 ບັນຊີ ຈຶ່ງບັນທຶກການໂອນໄດ້ · <Link href="/settings/bank-accounts" className="font-bold underline">ເພີ່ມບັນຊີທະນາຄານ</Link></p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="py-2 pr-3">ວັນທີ</th><th className="py-2 pr-3">ປະເພດ</th><th className="py-2 pr-3">ບັນຊີ</th>
                <th className="py-2 pr-3 text-right">ຈຳນວນ</th><th className="py-2 pr-3">ໝາຍເຫດ</th><th className="py-2" />
              </tr></thead>
              <tbody>
                {data.entries.map((entry) => {
                  const cancelled = !!entry.cancelled_at;
                  return (
                    <tr key={entry.id} className={`border-b border-slate-50 align-top ${cancelled ? "text-slate-400" : ""}`}>
                      <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{dateOnly(entry.occurred_at)}</td>
                      <td className="py-2 pr-3">{entry.entry_type === "opening" ? "ຍອດຍົກມາ" : "ໂອນລະຫວ່າງບັນຊີ"}</td>
                      <td className="py-2 pr-3">
                        {entry.entry_type === "transfer" && <>{accountLabel(accountsById.get(entry.from_account_id || ""))} <ArrowRight size={12} className="inline" /> </>}
                        {accountLabel(accountsById.get(entry.to_account_id))}
                      </td>
                      <td className={`py-2 pr-3 text-right font-black tabular-nums ${cancelled ? "line-through" : ""}`}>{formatLak(entry.amount_lak)}</td>
                      <td className="py-2 pr-3">
                        {entry.note}
                        {entry.created_by_name && <span className="block text-xs text-slate-400">ໂດຍ {entry.created_by_name}</span>}
                        {cancelled && <span className="block text-xs font-bold text-rose-700">ຍົກເລີກແລ້ວ: {entry.cancel_reason}</span>}
                      </td>
                      <td className="py-2 text-right">
                        {!cancelled && (
                          <button type="button" disabled={busyId === entry.id} onClick={() => void cancelEntry(entry)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100 disabled:opacity-40">
                            <Undo2 size={14} />ຍົກເລີກ
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!data.entries.length && <tr><td colSpan={6} className="py-8 text-center text-slate-500">ຍັງບໍ່ມີລາຍການ</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {countFor && (
        <CountDialog
          account={countFor.account}
          expected={countFor.balance.balance}
          untaggedCash={countFor.account.kind === "cash" ? untaggedCash : 0}
          rangeLabel={`${dateOnly(`${from}T12:00:00+07:00`)} - ${dateOnly(`${to}T12:00:00+07:00`)}`}
          onClose={() => setCountFor(null)}
          onSaved={() => { setCountFor(null); void load(); }}
        />
      )}

      {dialog && data && (
        <EntryDialog type={dialog} accounts={activeAccounts} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); void load(); }} />
      )}
    </div>
  );
}

function EntryDialog({ type, accounts, onClose, onSaved }: { type: MoneyEntryType; accounts: MoneyAccount[]; onClose: () => void; onSaved: () => void }) {
  const today = todayInVientiane();
  const cash = accounts.find((account) => account.kind === "cash");
  const bank = accounts.find((account) => account.kind === "bank");
  const [fromId, setFromId] = useState(cash?.id ?? accounts[0]?.id ?? "");
  const [toId, setToId] = useState(type === "transfer" ? bank?.id ?? accounts.find((account) => account.id !== fromId)?.id ?? "" : accounts[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const amountLak = Number(amount.replace(/,/g, ""));

  const save = async () => {
    if (!Number.isInteger(amountLak) || amountLak <= 0) return toast.error("ກະລຸນາປ້ອນຈຳນວນເງິນເປັນຈຳນວນເຕັມ");
    if (type === "transfer" && fromId === toId) return toast.error("ບັນຊີຕົ້ນທາງ ແລະ ປາຍທາງຕ້ອງບໍ່ແມ່ນອັນດຽວກັນ");
    setSaving(true);
    try {
      await readJson(await authenticatedFetch("/api/money/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryType: type, fromAccountId: type === "transfer" ? fromId : undefined, toAccountId: toId, amountLak, occurredOn, note }),
      }));
      toast.success("ບັນທຶກແລ້ວ");
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ບັນທຶກບໍ່ສຳເລັດ");
    } finally {
      setSaving(false);
    }
  };

  const select = (value: string, onChange: (id: string) => void, label: string) => (
    <label className="block text-sm font-bold text-slate-700">{label}
      <select value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClass} mt-1`}>
        {accounts.map((account) => <option key={account.id} value={account.id}>{accountLabel(account)}</option>)}
      </select>
    </label>
  );

  return (
    <Modal title={type === "opening" ? "ຕັ້ງຍອດຍົກມາ" : "ຝາກ/ໂອນລະຫວ່າງບັນຊີ"} labelId="money-entry-title" onClose={onClose}>
      <fieldset disabled={saving} className="space-y-4">
        {type === "opening" && (
          <p className="text-sm text-slate-500">ຍອດເງິນທີ່ມີຢູ່ໃນບັນຊີ <b>ຕອນເລີ່ມຕົ້ນວັນທີທີ່ເລືອກ</b>. ລາຍການທີ່ລະບຸບັນຊີແຕ່ວັນນັ້ນເປັນຕົ້ນໄປ ຈະຖືກບວກ/ລົບຈາກຍອດນີ້. ແຕ່ລະບັນຊີມີໄດ້ 1 ຍອດ.</p>
        )}
        {type === "transfer" && select(fromId, setFromId, "ຈາກບັນຊີ")}
        {select(toId, setToId, type === "transfer" ? "ເຂົ້າບັນຊີ" : "ບັນຊີ")}
        <label className="block text-sm font-bold text-slate-700">ຈຳນວນເງິນ (ກີບ)
          <input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^0-9,]/g, ""))} className={`${inputClass} mt-1`} placeholder="0" />
          {amountLak > 0 && <span className="mt-1 block text-xs text-slate-500">{formatLak(amountLak)}</span>}
        </label>
        <label className="block text-sm font-bold text-slate-700">ວັນທີ<input type="date" value={occurredOn} max={today} onChange={(event) => setOccurredOn(event.target.value)} className={`${inputClass} mt-1`} /></label>
        <label className="block text-sm font-bold text-slate-700">ໝາຍເຫດ<input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} className={`${inputClass} mt-1`} /></label>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>ປິດ</button>
          <button type="button" onClick={() => void save()} className={primaryButtonClass}>{saving && <LoaderCircle size={16} className="animate-spin" />}ບັນທຶກ</button>
        </div>
      </fieldset>
    </Modal>
  );
}

function CountDialog({ account, expected, untaggedCash, rangeLabel, onClose, onSaved }: {
  account: MoneyAccount;
  expected: number;
  untaggedCash: number;
  rangeLabel: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isCash = account.kind === "cash";
  const [byNotes, setByNotes] = useState(isCash);
  const [pieces, setPieces] = useState<Record<string, string>>({});
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const notesTotal = LAK_DENOMINATIONS.reduce((sum, value) => sum + value * (Number(pieces[value]) || 0), 0);
  const counted = byNotes ? notesTotal : Number(amount.replace(/,/g, ""));
  const valid = Number.isInteger(counted) && counted >= 0 && (byNotes ? Object.values(pieces).some((value) => value !== "") : amount !== "");
  const diff = counted - Math.round(expected);

  const save = async () => {
    if (!valid) return toast.error("ກະລຸນາປ້ອນຍອດທີ່ນັບໄດ້");
    if (diff !== 0 && !note.trim()) return toast.error("ຍອດບໍ່ກົງກັນ ກະລຸນາບອກເຫດຜົນໃນໝາຍເຫດ");
    setSaving(true);
    try {
      const denominations = byNotes
        ? Object.fromEntries(LAK_DENOMINATIONS.map((value) => [String(value), Number(pieces[value]) || 0]).filter(([, count]) => Number(count) > 0))
        : undefined;
      const result = await readJson<{ count: MoneyCashCount }>(await authenticatedFetch("/api/money/counts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: account.id, countedLak: counted, denominations, note }),
      }));
      const saved = result.count.difference_lak;
      toast.success(saved === 0 ? "ບັນທຶກແລ້ວ · ຍອດກົງກັນ" : `ບັນທຶກແລ້ວ · ສ່ວນຕ່າງ ${saved > 0 ? "+" : ""}${formatLak(saved)}`);
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ບັນທຶກບໍ່ສຳເລັດ");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={isCash ? `ນັບເງິນສົດ · ${account.name}` : `ກວດຍອດ · ${accountLabel(account)}`} labelId="money-count-title" onClose={onClose} wide>
      <fieldset disabled={saving} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 p-4">
          <span className="text-sm font-bold text-slate-600">ຍອດທີ່ລະບົບຄາດໄວ້ຕອນນີ້</span>
          <span className="text-xl font-black tabular-nums text-slate-900">{formatLak(expected)}</span>
        </div>
        {untaggedCash > 0 && (
          <p className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm font-bold text-amber-800">
            <AlertTriangle size={18} className="shrink-0" />
            ຊ່ວງ {rangeLabel} ມີລາຍການເງິນສົດ {untaggedCash.toLocaleString("en-US")} ລາຍການທີ່ຍັງບໍ່ລະບຸບັນຊີ. ຄວນລະບຸບັນຊີກ່ອນນັບ ບໍ່ດັ່ງນັ້ນຍອດທີ່ລະບົບຄາດໄວ້ຈະບໍ່ຄົບ
          </p>
        )}
        {isCash && (
          <div className="flex gap-2" role="radiogroup" aria-label="ວິທີນັບ">
            {[true, false].map((value) => (
              <button key={String(value)} type="button" role="radio" aria-checked={byNotes === value} onClick={() => setByNotes(value)}
                className={`rounded-xl px-3 py-1.5 text-sm font-bold ${byNotes === value ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-700"}`}>
                {value ? "ນັບຕາມໃບເງິນ" : "ປ້ອນຍອດລວມ"}
              </button>
            ))}
          </div>
        )}
        {byNotes ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {LAK_DENOMINATIONS.map((value) => (
              <label key={value} className="rounded-2xl border border-slate-100 p-2 text-xs font-bold text-slate-600">
                {value.toLocaleString("en-US")} ກີບ
                <input inputMode="numeric" value={pieces[value] ?? ""} onChange={(event) => setPieces((current) => ({ ...current, [value]: event.target.value.replace(/[^0-9]/g, "") }))}
                  className={`${inputClass} mt-1`} placeholder="ໃບ" aria-label={`ຈຳນວນໃບ ${value} ກີບ`} />
                {(Number(pieces[value]) || 0) > 0 && <span className="mt-1 block text-right tabular-nums text-slate-500">{formatLak(value * Number(pieces[value]))}</span>}
              </label>
            ))}
          </div>
        ) : (
          <label className="block text-sm font-bold text-slate-700">{isCash ? "ຍອດເງິນສົດທີ່ນັບໄດ້ (ກີບ)" : "ຍອດຕາມ statement ທະນາຄານ (ກີບ)"}
            <input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^0-9,]/g, ""))} className={`${inputClass} mt-1`} placeholder="0" />
          </label>
        )}
        <div className="grid gap-2 rounded-2xl border border-slate-100 p-4 text-sm sm:grid-cols-2">
          <span className="font-bold text-slate-600">ນັບໄດ້</span>
          <span className="text-right text-lg font-black tabular-nums">{valid ? formatLak(counted) : "-"}</span>
          <span className="font-bold text-slate-600">ສ່ວນຕ່າງ</span>
          <span className={`text-right text-lg font-black tabular-nums ${!valid ? "" : diff < 0 ? "text-rose-700" : diff > 0 ? "text-amber-700" : "text-slate-500"}`}>
            {!valid ? "-" : diff === 0 ? "ກົງກັນ" : `${diff > 0 ? "ເກີນ +" : "ຂາດ "}${formatLak(Math.abs(diff))}`}
          </span>
        </div>
        <label className="block text-sm font-bold text-slate-700">ໝາຍເຫດ{valid && diff !== 0 && <span className="text-rose-700"> * (ຍອດບໍ່ກົງ ກະລຸນາບອກເຫດຜົນ)</span>}
          <input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} className={`${inputClass} mt-1`} />
        </label>
        <p className="text-xs text-slate-500">ເມື່ອບັນທຶກ, ຍອດທີ່ນັບໄດ້ຈະເປັນຍອດຕັ້ງຕົ້ນໃໝ່ຂອງບັນຊີນີ້. ລະບົບຄິດຍອດທີ່ຄາດໄວ້ໃໝ່ອີກຄັ້ງຕອນບັນທຶກ.</p>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>ປິດ</button>
          <button type="button" disabled={!valid} onClick={() => void save()} className={primaryButtonClass}>{saving && <LoaderCircle size={16} className="animate-spin" />}ບັນທຶກການນັບ</button>
        </div>
      </fieldset>
    </Modal>
  );
}
