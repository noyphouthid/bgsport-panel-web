"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import type { AgentCommissionBalance, AgentCommissionPayout } from "@/lib/agent-sales";

type PayoutData = {
  minPayoutLak: number;
  defaultRateLak: number;
  agentRates: Record<string, number>;
  canViewRates: boolean;
  balances: AgentCommissionBalance[];
  payouts: (AgentCommissionPayout & { created_by_name: string })[];
  canSettle: boolean;
};

const number = (value: number) => value.toLocaleString("en-US");
const dateTime = (value: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Vientiane", dateStyle: "short", timeStyle: "short" }).format(new Date(value));

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "ດຳເນີນການບໍ່ສຳເລັດ");
  return data;
}

// Commission that was not settled yet carries over across months. An agent can be
// paid once the orders whose deposit was scanned add up to the minimum payout.
export function AgentCommissionPayouts({ ownOnly, agentId, agentNames, agentList, onSettled }: {
  ownOnly: boolean;
  agentId: string;
  agentNames: Map<string, string>;
  agentList: { id: string; full_name: string; is_active: boolean }[];
  onSettled: () => void;
}) {
  const [data, setData] = useState<PayoutData | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [busyAgent, setBusyAgent] = useState("");
  const [editingMin, setEditingMin] = useState<string | null>(null);
  const [savingMin, setSavingMin] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [savingRate, setSavingRate] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void authenticatedFetch(`/api/agent-sales/payouts${!ownOnly && agentId ? `?agentId=${encodeURIComponent(agentId)}` : ""}`, { signal: controller.signal })
      .then(readJson)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e)); });
    return () => controller.abort();
  }, [ownOnly, agentId, reload]);

  const name = (id: string) => agentNames.get(id) || (ownOnly ? "ຂ້ອຍ" : "-");

  const settle = async (balance: AgentCommissionBalance) => {
    if (!data) return;
    const note = window.prompt(
      `ຕັດຍອດຄ່າຄອມ ${number(balance.ready_lak)} ກີບ (${number(balance.ready_orders)} ອໍເດີ) ໃຫ້ ${name(balance.agent_user_id)}?\nໝາຍເຫດ (ຖ້າມີ ເຊັ່ນ ເລກທີ່ໂອນ):`,
      "",
    );
    if (note === null) return;
    setBusyAgent(balance.agent_user_id);
    try {
      await readJson(await authenticatedFetch("/api/agent-sales/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId: balance.agent_user_id, note }),
      }));
      toast.success("ຕັດຍອດສຳເລັດ");
      setReload(value => value + 1);
      onSettled();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAgent("");
    }
  };

  const saveMin = async () => {
    const value = Number(String(editingMin ?? "").replace(/,/g, ""));
    if (!Number.isInteger(value) || value < 0) {
      toast.error("ກະລຸນາປ້ອນຍອດຂັ້ນຕ່ຳເປັນຕົວເລກ");
      return;
    }
    setSavingMin(true);
    try {
      await readJson(await authenticatedFetch("/api/agent-sales/payouts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minPayoutLak: value }),
      }));
      toast.success("ບັນທຶກຍອດຂັ້ນຕ່ຳແລ້ວ");
      setEditingMin(null);
      setReload(count => count + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingMin(false);
    }
  };

  // targetId "" edits the default rate. An empty answer clears an agent's own rate.
  const editRate = async (targetId: string) => {
    if (!data) return;
    const current = targetId ? data.agentRates[targetId] : data.defaultRateLak;
    const answer = window.prompt(
      targetId
        ? `ຄ່າຄອມຕໍ່ຜືນ ຂອງ ${name(targetId)} (ກີບ)\nປ່ອຍວ່າງ ເພື່ອໃຊ້ຄ່າກາງ ${number(data.defaultRateLak)} ກີບ\nອໍເດີທີ່ຍັງບໍ່ຕັດຍອດຈະຄິດຕາມເຣດໃໝ່`
        : "ຄ່າຄອມຕໍ່ຜືນ ຄ່າກາງ (ກີບ)\nໃຊ້ກັບຕົວແທນທີ່ບໍ່ໄດ້ຕັ້ງເຣດເອງ. ອໍເດີທີ່ຍັງບໍ່ຕັດຍອດຈະຄິດຕາມເຣດໃໝ່",
      current === undefined ? "" : String(current),
    );
    if (answer === null) return;
    const text = answer.replace(/[,\s]/g, "");
    if (!text && !targetId) return;
    const rateLak = text ? Number(text) : null;
    if (rateLak !== null && (!Number.isInteger(rateLak) || rateLak < 0)) {
      toast.error("ກະລຸນາປ້ອນຄ່າຄອມເປັນຕົວເລກ");
      return;
    }
    setSavingRate(targetId || "default");
    try {
      const result = await readJson(await authenticatedFetch("/api/agent-sales/rates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId: targetId || null, rateLak }),
      }));
      toast.success(result.repricedOrders ? `ບັນທຶກແລ້ວ · ຄິດຄ່າຄອມໃໝ່ ${number(result.repricedOrders)} ອໍເດີ` : "ບັນທຶກຄ່າຄອມແລ້ວ");
      setReload(count => count + 1);
      onSettled();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingRate("");
    }
  };

  if (error) return <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>;
  if (!data) return <p role="status" className="mb-4 py-4 text-center text-sm text-slate-500">ກຳລັງໂຫຼດຍອດຄ້າງຕັດ...</p>;

  const balances = [...data.balances]
    .filter(row => row.ready_lak > 0 || row.waiting_lak > 0)
    .sort((a, b) => b.ready_lak - a.ready_lak || b.waiting_lak - a.waiting_lak);
  const history = showAllHistory ? data.payouts : data.payouts.slice(0, 10);
  const rateFor = (id: string) => data.agentRates[id] ?? data.defaultRateLak;
  const rateAgents = agentList.filter(agent => !agentId || agent.id === agentId);

  return (
    <div className="mb-6 min-w-0 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-black">ຕັດຍອດຄ່າຄອມ (ສະສົມທຸກເດືອນ)</h3>
          <p className="mt-1 text-xs text-slate-500">ນັບສະເພາະອໍເດີທີ່ສະແກນຢືນຢັນຝາກແລ້ວ · ຍອດທີ່ຍັງບໍ່ຕັດ ຈະຍົກໄປລວມກັບເດືອນຕໍ່ໄປ ຈົນເຖິງຍອດຂັ້ນຕ່ຳຈຶ່ງຖອນໄດ້</p>
        </div>
        <div className="rounded-xl bg-white px-3 py-2 text-sm shadow-sm">
          {editingMin === null ? (
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-slate-600">ຍອດຂັ້ນຕ່ຳຖອນເງິນ</span>
              <span className="font-black text-emerald-800">{number(data.minPayoutLak)} ກີບ</span>
              {data.canSettle && <button type="button" className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold hover:bg-slate-50" onClick={() => setEditingMin(String(data.minPayoutLak))}>ແກ້ໄຂ</button>}
            </span>
          ) : (
            <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); void saveMin(); }}>
              <label className="text-slate-600" htmlFor="agent-min-payout">ຍອດຂັ້ນຕ່ຳ (ກີບ)</label>
              <input id="agent-min-payout" inputMode="numeric" autoFocus value={editingMin} onChange={e => setEditingMin(e.target.value)} className="w-32 rounded-lg border border-slate-200 p-1.5" />
              <button type="submit" disabled={savingMin} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-black text-white disabled:opacity-50">ບັນທຶກ</button>
              <button type="button" disabled={savingMin} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold" onClick={() => setEditingMin(null)}>ຍົກເລີກ</button>
            </form>
          )}
        </div>
      </div>

      <div className="min-w-0 max-w-full overflow-x-auto rounded-xl bg-white">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600"><tr>
            {[...(!ownOnly ? ["ຕົວແທນ"] : []), "ພ້ອມຕັດຍອດ (ກີບ)", "ອໍເດີ", "ລໍຖ້າສະແກນຝາກ (ກີບ)", "ສະຖານະ", ...(data.canSettle ? [""] : [])].map(label => <th key={label || "action"} className="px-3 py-3">{label}</th>)}
          </tr></thead>
          <tbody>
            {balances.map(balance => {
              const reached = balance.ready_lak > 0 && balance.ready_lak >= data.minPayoutLak;
              return (
                <tr key={balance.agent_user_id} className="border-t border-slate-100">
                  {!ownOnly && <td className="px-3 py-3 font-bold">{name(balance.agent_user_id)}</td>}
                  <td className="px-3 py-3 font-black text-emerald-700">{number(balance.ready_lak)}</td>
                  <td className="px-3 py-3">{number(balance.ready_orders)}</td>
                  <td className="px-3 py-3 text-amber-700">{number(balance.waiting_lak)}{balance.waiting_orders ? ` (${number(balance.waiting_orders)} ອໍເດີ)` : ""}</td>
                  <td className="px-3 py-3">
                    {reached
                      ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-black text-emerald-800">ເຖິງຂັ້ນຕ່ຳ ຖອນໄດ້</span>
                      : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-black text-amber-800">ຂາດອີກ {number(Math.max(0, data.minPayoutLak - balance.ready_lak))} ກີບ</span>}
                  </td>
                  {data.canSettle && <td className="px-3 py-3 text-right">
                    <button type="button" disabled={!reached || busyAgent !== ""} onClick={() => void settle(balance)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-black text-white hover:bg-emerald-700 disabled:opacity-40">
                      {busyAgent === balance.agent_user_id ? "ກຳລັງຕັດຍອດ..." : "ຕັດຍອດ"}
                    </button>
                  </td>}
                </tr>
              );
            })}
            {!balances.length && <tr><td colSpan={6} className="p-6 text-center text-slate-500">ບໍ່ມີຄ່າຄອມຄ້າງຕັດຍອດ</td></tr>}
          </tbody>
        </table>
      </div>

      {data.canViewRates && !ownOnly && <>
      <h4 className="mb-2 mt-5 text-sm font-black">ຄ່າຄອມຕໍ່ຜືນ (ເສື້ອຂາຍ 1 ໂຕ)</h4>
        <div className="min-w-0 max-w-full overflow-x-auto rounded-xl bg-white">
          <table className="w-full whitespace-nowrap text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600"><tr>
              {["ຕົວແທນ", "ຄ່າຄອມ (ກີບ/ຜືນ)", "ທີ່ມາ", ...(data.canSettle ? [""] : [])].map(label => <th key={label || "action"} className="px-3 py-3">{label}</th>)}
            </tr></thead>
            <tbody>
              <tr className="border-t border-slate-100 bg-emerald-50/50">
                <td className="px-3 py-3 font-black">ຄ່າກາງ (ທຸກຕົວແທນ)</td>
                <td className="px-3 py-3 font-black text-emerald-800">{number(data.defaultRateLak)}</td>
                <td className="px-3 py-3 text-slate-500">-</td>
                {data.canSettle && <td className="px-3 py-3 text-right">
                  <button type="button" disabled={savingRate !== ""} onClick={() => void editRate("")} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold hover:bg-slate-50 disabled:opacity-40">{savingRate === "default" ? "ກຳລັງບັນທຶກ..." : "ແກ້ໄຂ"}</button>
                </td>}
              </tr>
              {rateAgents.map(agent => {
                const own = data.agentRates[agent.id] !== undefined;
                return (
                  <tr key={agent.id} className="border-t border-slate-100">
                    <td className="px-3 py-3 font-bold">{agent.full_name}{!agent.is_active ? " (ປິດໃຊ້ງານ)" : ""}</td>
                    <td className="px-3 py-3 font-black text-emerald-700">{number(rateFor(agent.id))}</td>
                    <td className="px-3 py-3">{own
                      ? <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-black text-sky-800">ເຣດສະເພາະ</span>
                      : <span className="text-xs text-slate-500">ຄ່າກາງ</span>}</td>
                    {data.canSettle && <td className="px-3 py-3 text-right">
                      <button type="button" disabled={savingRate !== ""} onClick={() => void editRate(agent.id)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold hover:bg-slate-50 disabled:opacity-40">{savingRate === agent.id ? "ກຳລັງບັນທຶກ..." : "ແກ້ໄຂ"}</button>
                    </td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </>}

      <h4 className="mb-2 mt-5 text-sm font-black">ປະຫວັດການຕັດຍອດ</h4>
      <div className="min-w-0 max-w-full overflow-x-auto rounded-xl bg-white">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600"><tr>
            {["ວັນທີຕັດຍອດ", ...(!ownOnly ? ["ຕົວແທນ"] : []), "ຈຳນວນ (ກີບ)", "ອໍເດີ", "ເສື້ອຂາຍ", "ຜູ້ຕັດຍອດ", "ໝາຍເຫດ"].map(label => <th key={label} className="px-3 py-3">{label}</th>)}
          </tr></thead>
          <tbody>
            {history.map(payout => (
              <tr key={payout.id} className="border-t border-slate-100">
                <td className="px-3 py-3">{dateTime(payout.created_at)}</td>
                {!ownOnly && <td className="px-3 py-3">{name(payout.agent_user_id)}</td>}
                <td className="px-3 py-3 font-black text-indigo-700">{number(payout.amount_lak)}</td>
                <td className="px-3 py-3">{number(payout.order_count)}</td>
                <td className="px-3 py-3">{number(payout.paid_shirts)}</td>
                <td className="px-3 py-3">{payout.created_by_name}</td>
                <td className="max-w-64 truncate px-3 py-3 text-slate-600" title={payout.note || ""}>{payout.note || "-"}</td>
              </tr>
            ))}
            {!data.payouts.length && <tr><td colSpan={7} className="p-6 text-center text-slate-500">ຍັງບໍ່ເຄີຍຕັດຍອດ</td></tr>}
          </tbody>
        </table>
      </div>
      {data.payouts.length > 10 && (
        <button type="button" className="mt-2 text-xs font-bold text-emerald-700" onClick={() => setShowAllHistory(value => !value)}>
          {showAllHistory ? "ສະແດງໜ້ອຍລົງ" : `ສະແດງທັງໝົດ (${data.payouts.length})`}
        </button>
      )}
    </div>
  );
}
