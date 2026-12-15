"use client";

import { useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { ArrowDown, ArrowUp, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import {
  FUND_COLORS,
  ROUNDING_UNITS,
  percentToBasisPoints,
  validateFunds,
  type FundColor,
  type RoundingUnit,
} from "@/lib/profit-split";
import {
  FUND_STYLES,
  PageHeader,
  cardClass,
  formatNumber,
  primaryButtonClass,
  readJson,
  secondaryButtonClass,
  useProfitSplitData,
  type ProfitSplitData,
} from "../_components/shared";

type DraftFund = { id: string; name: string; percent: string; goal: string; account: string; color: FundColor; is_active: boolean; has_history: boolean };
type Draft = { funds: DraftFund[]; rounding: RoundingUnit; remainderId: string };

const inputClass = "w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-slate-500 disabled:bg-slate-50";

function toDraft(data: ProfitSplitData): Draft {
  return {
    funds: data.funds.map((fund) => ({
      id: fund.id,
      name: fund.name,
      percent: String(fund.percent),
      goal: fund.goal_lak ? formatNumber(fund.goal_lak) : "",
      account: fund.account_label ?? "",
      color: fund.color,
      is_active: fund.is_active,
      has_history: fund.has_history,
    })),
    rounding: data.settings.rounding_unit_lak,
    remainderId: data.settings.remainder_fund_id ?? "",
  };
}

const parseGoal = (value: string) => (value.trim() ? Number(value.replace(/,/g, "")) : null);

export default function ProfitSplitSettingsPage() {
  const { data, loading, error, reload } = useProfitSplitData();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const current = draft ?? (data ? toDraft(data) : null);

  if (loading && !data) return <p className="flex items-center gap-2 text-sm font-bold text-slate-500"><LoaderCircle size={16} className="animate-spin" /> ກຳລັງໂຫຼດ...</p>;
  if (error || !data || !current) return <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-bold text-rose-700">{error || "ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ"}</p>;

  const update = (change: (value: Draft) => Draft) => setDraft(change(current));
  const updateFund = (id: string, patch: Partial<DraftFund>) => update((value) => ({ ...value, funds: value.funds.map((fund) => (fund.id === id ? { ...fund, ...patch } : fund)) }));
  const move = (index: number, step: number) => update((value) => {
    const funds = [...value.funds];
    const [item] = funds.splice(index, 1);
    funds.splice(index + step, 0, item);
    return { ...value, funds };
  });
  const addFund = () => update((value) => ({
    ...value,
    funds: [...value.funds, { id: crypto.randomUUID(), name: "", percent: "0", goal: "", account: "", color: FUND_COLORS[value.funds.length % FUND_COLORS.length], is_active: true, has_history: false }],
  }));
  const removeFund = (id: string) => update((value) => ({ ...value, funds: value.funds.filter((fund) => fund.id !== id), remainderId: value.remainderId === id ? "" : value.remainderId }));

  const payloadFunds = current.funds.map((fund, index) => ({
    id: fund.id,
    name: fund.name.trim(),
    percent: Number(fund.percent),
    goal_lak: parseGoal(fund.goal),
    account_label: fund.account.trim(),
    color: fund.color,
    sort_order: index + 1,
    is_active: fund.is_active,
  }));
  const activeTotal = payloadFunds.filter((fund) => fund.is_active).reduce((sum, fund) => sum + (Number.isFinite(fund.percent) ? percentToBasisPoints(fund.percent) : 0), 0) / 100;
  const validation = validateFunds(payloadFunds);
  const activeFunds = current.funds.filter((fund) => fund.is_active);
  const remainderInvalid = Boolean(current.remainderId) && !activeFunds.some((fund) => fund.id === current.remainderId);

  const save = async () => {
    if (validation || remainderInvalid) return;
    setSaving(true);
    try {
      await readJson(await authenticatedFetch("/api/profit-split", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ funds: payloadFunds, roundingUnitLak: current.rounding, remainderFundId: current.remainderId || null }),
      }));
      toast.success("ບັນທຶກການຕັ້ງຄ່າແລ້ວ");
      setDraft(null);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ບັນທຶກບໍ່ສຳເລັດ");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader crumb="ຕັ້ງຄ່າ" title="ຕັ້ງຄ່າສັດສ່ວນ" description="ໃຊ້ກັບເດືອນທີ່ແບ່ງຫຼັງຈາກບັນທຶກ · ເດືອນທີ່ແບ່ງແລ້ວບໍ່ປ່ຽນ" />

      <section className="overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-black text-slate-600">
              <tr>
                <th scope="col" className="w-20 px-4 py-3">ລຳດັບ</th>
                <th scope="col" className="px-4 py-3">ຊື່ກອງທຶນ</th>
                <th scope="col" className="w-28 px-4 py-3">%</th>
                <th scope="col" className="w-44 px-4 py-3">ເປົ້າໝາຍ (ກີບ)</th>
                <th scope="col" className="w-52 px-4 py-3">ບັນຊີປາຍທາງ</th>
                <th scope="col" className="w-36 px-4 py-3">ສີ</th>
                <th scope="col" className="w-24 px-4 py-3">ເປີດໃຊ້</th>
                <th scope="col" className="w-14 px-4 py-3"><span className="sr-only">ລຶບ</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {current.funds.map((fund, index) => (
                <tr key={fund.id} className={fund.is_active ? "" : "bg-slate-50/60"}>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`ຍ້າຍ ${fund.name} ຂຶ້ນ`} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 disabled:opacity-30"><ArrowUp size={14} /></button>
                      <button type="button" onClick={() => move(index, 1)} disabled={index === current.funds.length - 1} aria-label={`ຍ້າຍ ${fund.name} ລົງ`} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 disabled:opacity-30"><ArrowDown size={14} /></button>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <input aria-label="ຊື່ກອງທຶນ" value={fund.name} maxLength={80} onChange={(event) => updateFund(fund.id, { name: event.target.value })} className={inputClass} />
                  </td>
                  <td className="px-4 py-3">
                    <input aria-label={`% ຂອງ ${fund.name}`} inputMode="decimal" value={fund.percent} onChange={(event) => updateFund(fund.id, { percent: event.target.value.replace(/[^\d.]/g, "") })} className={`${inputClass} text-right`} />
                  </td>
                  <td className="px-4 py-3">
                    <input aria-label={`ເປົ້າໝາຍຂອງ ${fund.name}`} inputMode="numeric" placeholder="ບໍ່ມີ" value={fund.goal}
                      onChange={(event) => {
                        const digits = event.target.value.replace(/\D/g, "");
                        updateFund(fund.id, { goal: digits ? Number(digits).toLocaleString("en-US") : "" });
                      }} className={`${inputClass} text-right`} />
                  </td>
                  <td className="px-4 py-3">
                    <input aria-label={`ບັນຊີປາຍທາງຂອງ ${fund.name}`} placeholder="ທະນາຄານ · ເລກບັນຊີ" value={fund.account} maxLength={120}
                      onChange={(event) => updateFund(fund.id, { account: event.target.value })} className={inputClass} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span aria-hidden="true" className={`h-6 w-6 shrink-0 rounded-md ${FUND_STYLES[fund.color].dot}`} />
                      <select aria-label={`ສີຂອງ ${fund.name}`} value={fund.color} onChange={(event) => updateFund(fund.id, { color: event.target.value as FundColor })} className={inputClass}>
                        {FUND_COLORS.map((color) => <option key={color} value={color}>{FUND_STYLES[color].label}</option>)}
                      </select>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <input type="checkbox" aria-label={`ເປີດໃຊ້ ${fund.name}`} checked={fund.is_active} onChange={(event) => updateFund(fund.id, { is_active: event.target.checked })} className="h-5 w-5 accent-green-600" />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => removeFund(fund.id)} disabled={fund.has_history}
                      aria-label={`ລຶບ ${fund.name}`} title={fund.has_history ? "ກອງທີ່ມີປະຫວັດລຶບບໍ່ໄດ້ ໃຫ້ປິດການໃຊ້ງານແທນ" : "ລຶບ"}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400">
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50">
              <tr>
                <td className="px-4 py-3" />
                <th scope="row" className="px-4 py-3 text-left font-black text-slate-900">ລວມກອງທີ່ເປີດໃຊ້ (ຕ້ອງເທົ່າ 100%)</th>
                <td className={`px-4 py-3 text-right font-black ${activeTotal === 100 ? "text-green-700" : "text-rose-700"}`}>{activeTotal.toLocaleString("en-US")}%</td>
                <td className="px-4 py-3" colSpan={5} />
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="border-t border-slate-100 px-4 py-3">
          <button type="button" onClick={addFund} disabled={current.funds.length >= 20} className="inline-flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-sm font-black text-slate-600 hover:border-slate-500">
            <Plus size={16} /> ເພີ່ມກອງທຶນ
          </button>
        </div>
      </section>

      <div className="grid gap-5 md:grid-cols-2">
        <section className={`${cardClass} space-y-3`}>
          <h2 className="font-black text-slate-900">ການປັດເສດ</h2>
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-500">ປັດຈຳນວນແຕ່ລະກອງລົງເປັນ</span>
            <select value={current.rounding} onChange={(event) => update((value) => ({ ...value, rounding: Number(event.target.value) as RoundingUnit }))} className={inputClass}>
              {ROUNDING_UNITS.map((unit) => <option key={unit} value={unit}>{unit === 1 ? "ບໍ່ປັດ (1 ກີບ)" : `${formatNumber(unit)} ກີບ`}</option>)}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-slate-500">ເສດທີ່ເຫຼືອຈາກການປັດ ເຂົ້າກອງ</span>
            <select value={current.remainderId} onChange={(event) => update((value) => ({ ...value, remainderId: event.target.value }))} className={inputClass}>
              <option value="">ກອງທີ່ % ສູງສຸດ</option>
              {activeFunds.map((fund) => <option key={fund.id} value={fund.id}>{fund.name || "(ບໍ່ມີຊື່)"}</option>)}
            </select>
          </label>
        </section>
        <section className={`${cardClass} space-y-2 text-sm text-slate-600`}>
          <h2 className="font-black text-slate-900">ໝາຍເຫດ</h2>
          <p>• ໜ້ານີ້ ແລະ ຂໍ້ມູນແບ່ງກຳໄລ ເຫັນໄດ້ສະເພາະ superadmin.</p>
          <p>• ກອງທີ່ມີປະຫວັດ (ແບ່ງເຂົ້າ ຫຼື ເຄື່ອນໄຫວ) ລຶບບໍ່ໄດ້ ໃຫ້ປິດການໃຊ້ງານແທນ.</p>
          <p>• ບັນຊີປາຍທາງສະແດງຕອນບັນທຶກການໂອນ.</p>
          <p>• ເປົ້າໝາຍສະແດງເປັນແຖບຄວາມຄືບໜ້າໃນໜ້າພາບລວມ.</p>
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {(validation || remainderInvalid) && <p role="alert" className="mr-auto text-sm font-bold text-rose-700">{validation || "ກອງຮັບເສດຕ້ອງເປັນກອງທີ່ເປີດໃຊ້"}</p>}
        {draft && <button type="button" onClick={() => setDraft(null)} className={secondaryButtonClass}>ຄືນຄ່າເດີມ</button>}
        <Link href="/profit-split" className={secondaryButtonClass}>ກັບຄືນ</Link>
        <button type="button" onClick={() => void save()} disabled={!draft || Boolean(validation) || remainderInvalid || saving} className={primaryButtonClass}>
          {saving && <LoaderCircle size={16} className="animate-spin" />} ບັນທຶກການຕັ້ງຄ່າ
        </button>
      </div>
    </div>
  );
}
