"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { AlertTriangle, CheckCircle2, CircleDashed, LoaderCircle } from "lucide-react";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import {
  currentMonthKey,
  monthLabel,
  resolveMonthOutcome,
  shiftMonthKey,
  splitProfit,
  validateFunds,
  type DeficitChoice,
  type NetProfitBreakdown,
} from "@/lib/profit-split";
import {
  FundDot,
  PageHeader,
  cardClass,
  formatLak,
  formatNumber,
  formatPercent,
  primaryButtonClass,
  readJson,
  secondaryButtonClass,
  useProfitSplitData,
} from "../_components/shared";

type Preview = {
  monthKey: string;
  breakdown: NetProfitBreakdown;
  warnings: string[];
  carriedInLak: number;
  isCurrentMonth: boolean;
  salesClosed: boolean | null;
  payrollClosed: boolean | null;
};

const inputClass = "w-full rounded-xl border border-slate-200 px-3 py-2.5 font-bold text-slate-900 outline-none focus:border-slate-500";

export default function ProfitSplitAllocatePage() {
  const router = useRouter();
  const { data, loading, error } = useProfitSplitData();
  const [chosenMonth, setChosenMonth] = useState(() => shiftMonthKey(currentMonthKey(), -1));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [source, setSource] = useState<"auto" | "manual">("auto");
  const [manualNet, setManualNet] = useState("");
  const [manualReason, setManualReason] = useState("");
  const [deficitChoice, setDeficitChoice] = useState<DeficitChoice | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const latest = data?.months.at(-1) ?? null;
  // After the first month, months are split strictly in order.
  const monthKey = latest ? shiftMonthKey(latest.month_key, 1) : chosenMonth;
  const notYet = monthKey > currentMonthKey();

  useEffect(() => {
    if (!data || notYet || !monthKey) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const result = await readJson<Preview>(await authenticatedFetch(`/api/profit-split/months?month=${monthKey}`));
        if (!cancelled) setPreview(result);
      } catch (err) {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(err instanceof Error ? err.message : "ໂຫຼດກຳໄລບໍ່ສຳເລັດ");
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [data, monthKey, notYet]);

  const manualValue = manualNet.trim() === "" || manualNet.trim() === "-" ? null : Number(manualNet.replace(/,/g, ""));
  const manualValid = manualValue !== null && Number.isSafeInteger(manualValue);
  const netProfit = source === "auto" ? (preview?.breakdown.net_profit_lak ?? null) : manualValid ? manualValue : null;
  const carriedIn = preview?.carriedInLak ?? 0;
  const outcome = netProfit === null ? null : resolveMonthOutcome(netProfit, carriedIn, deficitChoice);
  const fundsError = data ? validateFunds(data.funds) : null;

  const lines = useMemo(() => {
    if (!data || !outcome || fundsError) return [];
    return splitProfit(outcome.allocatableLak, data.funds, data.settings);
  }, [data, fundsError, outcome]);
  const fundColor = (id: string) => data?.funds.find((fund) => fund.id === id)?.color ?? "slate";

  const canSubmit = Boolean(preview && outcome && !fundsError && !saving && (source === "auto" || (manualValid && manualReason.trim())));

  const submit = async () => {
    if (!canSubmit || !preview) return;
    setSaving(true);
    try {
      await readJson(await authenticatedFetch("/api/profit-split/months", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          monthKey: preview.monthKey,
          source,
          netProfitLak: source === "manual" ? manualValue : undefined,
          manualReason: source === "manual" ? manualReason : undefined,
          deficitChoice,
          note,
        }),
      }));
      toast.success(`ແບ່ງກຳໄລ ${monthLabel(preview.monthKey)} ແລ້ວ`);
      router.push("/profit-split");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ບັນທຶກບໍ່ສຳເລັດ");
      setSaving(false);
    }
  };

  if (loading && !data) return <p className="flex items-center gap-2 text-sm font-bold text-slate-500"><LoaderCircle size={16} className="animate-spin" /> ກຳລັງໂຫຼດ...</p>;
  if (error || !data) return <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-bold text-rose-700">{error || "ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ"}</p>;

  return (
    <div className="space-y-5">
      <PageHeader crumb="ປິດເດືອນ" title="ປິດເດືອນ & ແບ່ງກຳໄລ" description="ກຳໄລສຸດທິ = ກຳໄລອໍເດີທີ່ຮັບຮູ້ໃນເດືອນ − ລາຍຈ່າຍ − ເງິນເດືອນພະນັກງານ (ຄືກັບ &quot;ກຳໄລຈິງ&quot; ໃນບັນຊີລາຍຮັບ-ລາຍຈ່າຍ)" />

      {fundsError && (
        <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-bold text-rose-700">
          {fundsError} · <Link href="/profit-split/settings" className="underline">ໄປໜ້າຕັ້ງຄ່າ</Link>
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div className="space-y-5">
          <section className={`${cardClass} space-y-3`}>
            <h2 className="text-lg font-black text-slate-900">1. ເດືອນທີ່ຈະແບ່ງ</h2>
            {latest ? (
              <p className="rounded-xl bg-slate-50 px-4 py-3 text-lg font-black text-slate-900">{monthLabel(monthKey)}</p>
            ) : (
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-500">ເດືອນທຳອິດທີ່ເລີ່ມແບ່ງ (ຫຼັງຈາກນີ້ຈະແບ່ງຕາມລຳດັບເດືອນ)</span>
                <input type="month" value={chosenMonth} max={currentMonthKey()} onChange={(event) => event.target.value && setChosenMonth(event.target.value)} className={inputClass} />
              </label>
            )}
            {latest && <p className="text-xs font-bold text-slate-500">ເດືອນລ່າສຸດທີ່ແບ່ງແລ້ວ: {monthLabel(latest.month_key)}</p>}
            {notYet && <p className="rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-800">ຍັງບໍ່ຮອດ {monthLabel(monthKey)} · ກັບມາແບ່ງເມື່ອຮອດເດືອນນີ້</p>}
            {preview && (
              <ul className="space-y-2 text-sm font-bold">
                <Check ok={preview.salesClosed} label="ປິດຍອດຂາຍ-ກຳໄລປະຈຳເດືອນ" />
                <Check ok={preview.payrollClosed} label="ປິດຍອດເງິນເດືອນພະນັກງານ" />
                {preview.isCurrentMonth && <li className="flex items-center gap-2 text-amber-700"><AlertTriangle size={16} /> ເດືອນນີ້ຍັງບໍ່ສິ້ນສຸດ ຍອດອາດຈະຍັງປ່ຽນ</li>}
                {preview.warnings.map((warning) => <li key={warning} className="flex items-center gap-2 text-amber-700"><AlertTriangle size={16} /> {warning}</li>)}
              </ul>
            )}
          </section>

          {!notYet && (
            <section className={`${cardClass} space-y-4`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-black text-slate-900">2. ກຳໄລສຸດທິ</h2>
                <div className="flex rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label="ແຫຼ່ງທີ່ມາຂອງກຳໄລ">
                  {(["auto", "manual"] as const).map((value) => (
                    <button key={value} type="button" role="radio" aria-checked={source === value} onClick={() => setSource(value)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-black ${source === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>
                      {value === "auto" ? "ດຶງຈາກລະບົບ" : "ປ້ອນເອງ"}
                    </button>
                  ))}
                </div>
              </div>

              {previewLoading && <p className="flex items-center gap-2 text-sm font-bold text-slate-500"><LoaderCircle size={16} className="animate-spin" /> ກຳລັງຄິດໄລ່...</p>}
              {previewError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-700">{previewError}</p>}

              {preview && (
                <dl className="divide-y divide-dashed divide-slate-200 text-sm">
                  <Row label={`ກຳໄລອໍເດີທີ່ຮັບຮູ້ (${formatNumber(preview.breakdown.recognized_order_count)} ອໍເດີ)`} value={formatNumber(preview.breakdown.recognized_profit_lak)} />
                  <Row label="− ລາຍຈ່າຍທີ່ບັນທຶກ" value={formatNumber(preview.breakdown.manual_expense_lak)} />
                  <Row label="− ເງິນເດືອນພະນັກງານ" value={formatNumber(preview.breakdown.payroll_expense_lak)} />
                  <div className={`flex justify-between pt-3 text-base font-black ${source === "manual" ? "text-slate-400 line-through" : ""}`}>
                    <dt>= ກຳໄລສຸດທິຈາກລະບົບ</dt>
                    <dd className={preview.breakdown.net_profit_lak < 0 ? "text-rose-700" : ""}>{formatLak(preview.breakdown.net_profit_lak)}</dd>
                  </div>
                </dl>
              )}

              {source === "manual" && (
                <div className="space-y-3 rounded-2xl bg-slate-50 p-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-bold text-slate-600">ກຳໄລສຸດທິ (ກີບ · ຂາດທຶນໃສ່ເຄື່ອງໝາຍ −)</span>
                    <input inputMode="numeric" value={manualNet} onChange={(event) => setManualNet(event.target.value.replace(/[^\d,-]/g, ""))} className={inputClass} placeholder="0" />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs font-bold text-slate-600">ເຫດຜົນທີ່ປ້ອນເອງ (ບັງຄັບ)</span>
                    <textarea value={manualReason} onChange={(event) => setManualReason(event.target.value)} maxLength={500} rows={2} className={inputClass} />
                  </label>
                </div>
              )}

              {carriedIn > 0 && (
                <p className="rounded-xl bg-amber-50 p-3 text-sm font-bold text-amber-800">ມີຂາດທຶນຍົກມາຈາກເດືອນກ່ອນ {formatLak(carriedIn)} ຈະຖືກຫັກອອກກ່ອນແບ່ງ</p>
              )}

              {netProfit !== null && netProfit < 0 && (
                <fieldset className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50 p-4">
                  <legend className="px-1 text-sm font-black text-rose-800">ເດືອນນີ້ຂາດທຶນ {formatLak(-netProfit)} · ຈະເຮັດແນວໃດ?</legend>
                  <label className="flex items-start gap-2 text-sm font-bold text-slate-800">
                    <input type="radio" name="deficit" checked={deficitChoice === "carry"} onChange={() => setDeficitChoice("carry")} className="mt-1" />
                    ຍົກຍອດຂາດທຶນໄປຫັກເດືອນໜ້າ
                  </label>
                  <label className="flex items-start gap-2 text-sm font-bold text-slate-800">
                    <input type="radio" name="deficit" checked={deficitChoice === "skip"} onChange={() => setDeficitChoice("skip")} className="mt-1" />
                    ເວັ້ນເດືອນນີ້ໄວ້ (ບໍ່ຍົກຍອດ)
                  </label>
                </fieldset>
              )}
            </section>
          )}
        </div>

        {!notYet && (
          <div className="space-y-5">
            <section className="overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-sm">
              <h2 className="border-b border-slate-100 px-5 py-4 text-lg font-black text-slate-900">3. ການແບ່ງ {monthLabel(monthKey)}</h2>
              {outcome && outcome.allocatableLak > 0 ? (
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-black text-slate-600">
                    <tr><th scope="col" className="px-5 py-3">ກອງທຶນ</th><th scope="col" className="px-5 py-3 text-right">%</th><th scope="col" className="px-5 py-3 text-right">ຈຳນວນ</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lines.map((line) => (
                      <tr key={line.fund_id}>
                        <th scope="row" className="px-5 py-3 text-left font-black text-slate-900"><span className="inline-flex items-center gap-2"><FundDot color={fundColor(line.fund_id)} />{line.fund_name}</span></th>
                        <td className="px-5 py-3 text-right font-bold text-slate-600">{formatPercent(line.percent)}</td>
                        <td className="px-5 py-3 text-right text-base font-black text-slate-900">{formatNumber(line.amount_lak)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50">
                    <tr>
                      <th scope="row" className="px-5 py-3 text-left font-black">ລວມ</th>
                      <td className="px-5 py-3 text-right font-black text-green-700">100%</td>
                      <td className="px-5 py-3 text-right text-base font-black">{formatNumber(outcome.allocatableLak)}</td>
                    </tr>
                  </tfoot>
                </table>
              ) : (
                <p className="p-5 text-sm font-bold text-slate-500">
                  {!outcome ? (netProfit === null ? "ລໍຖ້າຍອດກຳໄລ" : "ເລືອກວິທີຈັດການເດືອນທີ່ຂາດທຶນ")
                    : outcome.outcome === "carry" ? `ບໍ່ມີຍອດແບ່ງ · ຍົກຂາດທຶນ ${formatLak(outcome.carriedOutLak)} ໄປເດືອນໜ້າ`
                    : outcome.outcome === "skip" ? `ບໍ່ມີຍອດແບ່ງ · ເວັ້ນເດືອນນີ້${outcome.carriedOutLak ? ` (ຂາດທຶນເກົ່າ ${formatLak(outcome.carriedOutLak)} ຍັງຍົກຕໍ່)` : ""}`
                    : outcome.carriedOutLak > 0 ? `ກຳໄລເດືອນນີ້ໃຊ້ຫັກຂາດທຶນທັງໝົດ · ຍັງເຫຼືອຂາດທຶນ ${formatLak(outcome.carriedOutLak)}`
                    : "ບໍ່ມີຍອດແບ່ງ"}
                </p>
              )}
            </section>

            <section className={`${cardClass} space-y-3`}>
              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-500">ໝາຍເຫດ (ບໍ່ບັງຄັບ)</span>
                <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={2} className={inputClass} />
              </label>
              <p className="text-xs font-bold leading-relaxed text-slate-500">
                ຫຼັງຢືນຢັນ ສັດສ່ວນ ແລະ ຈຳນວນຂອງເດືອນນີ້ຈະຖືກລັອກໄວ້ ປ່ຽນ % ພາຍຫຼັງບໍ່ກະທົບເດືອນນີ້.
                ປັດເສດລົງເປັນ {formatNumber(data.settings.rounding_unit_lak)} ກີບ ສ່ວນທີ່ເຫຼືອເຂົ້າ {data.funds.find((fund) => fund.id === data.settings.remainder_fund_id && fund.is_active)?.name ?? "ກອງທີ່ % ສູງສຸດ"}.
              </p>
            </section>

            <div className="flex flex-wrap justify-end gap-2">
              <Link href="/profit-split" className={secondaryButtonClass}>ຍົກເລີກ</Link>
              <button type="button" onClick={() => void submit()} disabled={!canSubmit} className={primaryButtonClass}>
                {saving && <LoaderCircle size={16} className="animate-spin" />}
                ຢືນຢັນ{outcome && outcome.allocatableLak > 0 ? `ການແບ່ງ ${formatLak(outcome.allocatableLak)}` : "ປິດເດືອນ"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 py-2.5">
      <dt className="text-slate-600">{label}</dt>
      <dd className="font-bold text-slate-900">{value}</dd>
    </div>
  );
}

function Check({ ok, label }: { ok: boolean | null; label: string }) {
  return ok ? (
    <li className="flex items-center gap-2 text-green-700"><CheckCircle2 size={16} /> {label}ແລ້ວ</li>
  ) : (
    <li className="flex items-center gap-2 text-slate-500"><CircleDashed size={16} /> ຍັງບໍ່ໄດ້{label}</li>
  );
}
