"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, Plus, Save, Trash2, X } from "lucide-react";
import toast from "react-hot-toast";
import {
  lineTotals, monthBounds, monthLabel, paidInMonth, validatePaySlip,
  type LineInput, type PayEmployee, type PayItem, type PayLine, type PayrollData, type PaySlip, type SlipInput,
} from "@/lib/pay-slips";
import { payrollToday } from "@/lib/payroll-history";
import { formatAmount, PAY_METHOD_LABELS, type PayMethod } from "@/lib/personnel";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-changes-guard";
import { AmountInput, cardClass, controlClass, errorText, Field, LoadState, PageHeader, primaryClass, requestJson, secondaryClass, sendJson, Tag, useLoad } from "../../_components/ui";
import { PayslipDialog } from "../_payslip";

type ItemRow = { key: string; benefit_id: string; amount: number };
type LineRow = Omit<LineInput, "items"> & { key: string; items: ItemRow[] };

const BACK = "/personnel/payroll";
const smallClass = `${controlClass} !min-h-10 !py-1.5`;
const iconClass = "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl disabled:opacity-40";
const newKey = () => crypto.randomUUID();
const autoTitle = (periodEnd: string, department?: string) => `ເງິນເດືອນ ເດືອນ ${monthLabel(periodEnd)}${department ? ` · ${department}` : ""}`;

const emptyLine = (): LineRow => ({ key: newKey(), employee_id: "", department_id: null, job_title: null, note: null, base_salary: 0, overtime_hours: 0, overtime_rate: 0, pay_method: null, items: [] });
const employeeLine = (row: PayEmployee): LineRow => ({
  key: newKey(), employee_id: row.id, department_id: row.department_id, job_title: row.job_title, note: null, base_salary: row.base_salary,
  overtime_hours: 0, overtime_rate: row.overtime_rate, pay_method: row.pay_method, items: row.benefits.map((item) => ({ ...item, key: newKey() })),
});
const storedLine = (row: PayLine): LineRow => ({
  key: row.id, employee_id: row.employee_id, department_id: row.department_id, job_title: row.job_title, note: row.note, base_salary: row.base_salary,
  overtime_hours: row.overtime_hours, overtime_rate: row.overtime_rate, pay_method: row.pay_method,
  items: row.items.map((item) => ({ key: newKey(), benefit_id: item.benefit_id ?? "", amount: item.amount })),
});

/** Active employees who worked in the period and are not paid, or on another draft, that month. */
function unpaidEmployees(data: PayrollData, slip: SlipInput, slipId?: string) {
  const month = slip.period_end.slice(0, 7);
  const isPaid = paidInMonth(data.slips, month);
  const drafted = new Set(data.slips.filter((row) => row.status === "draft" && row.month_key === month && row.id !== slipId).flatMap((row) => row.lines.map((line) => line.employee_id)));
  return data.employees.filter((row) => row.is_active && !isPaid(row) && !drafted.has(row.id)
    && (!slip.department_id || row.department_id === slip.department_id)
    && (!row.start_date || row.start_date <= slip.period_end) && (!row.end_date || row.end_date >= slip.period_start));
}

export default function PaySlipPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === "new";
  const { data, error, loading, reload } = useLoad<PayrollData>(`/api/personnel/payroll${isNew ? "" : `?slip=${encodeURIComponent(id)}`}`);
  const slip = data?.slips.find((row) => row.id === id);
  const missing = data && !isNew && !slip ? "ບໍ່ພົບໃບຈ່າຍນີ້" : undefined;
  return (
    <div className="space-y-5 text-[var(--theme-foreground)]">
      <PageHeader title={isNew ? "ສ້າງໃບຈ່າຍເງິນເດືອນ" : "ໃບຈ່າຍເງິນເດືອນ"} back={BACK} />
      <LoadState loading={loading} error={error ?? missing} onRetry={reload} />
      {data && !missing && <SlipForm key={id} data={data} slip={slip} />}
    </div>
  );
}

function SlipForm({ data, slip }: { data: PayrollData; slip?: PaySlip }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const { markClean, setDirty } = useUnsavedChangesGuard({ scopeRef: formRef });
  const [draft, setDraft] = useState<SlipInput>(() => {
    if (slip) return slip;
    const today = payrollToday(), { start, end } = monthBounds(today.slice(0, 7));
    return { department_id: null, pay_date: today, due_date: today, period_start: start, period_end: end, title: autoTitle(end), tags: [], note: null };
  });
  const [lines, setLines] = useState<LineRow[]>(() => (slip ? slip.lines.map(storedLine) : unpaidEmployees(data, draft).map(employeeLine)));
  const [history, setHistory] = useState(data);
  const wantedYear = useRef(data.year);
  // The title follows the month and department until someone types their own.
  const [ownTitle, setOwnTitle] = useState(Boolean(slip));
  const [edited, setEdited] = useState(Boolean(slip));
  const [tag, setTag] = useState("");
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const locked = Boolean(slip && slip.status !== "draft");
  const month = draft.period_end.slice(0, 7);
  const isPaid = paidInMonth(history.slips, month);
  const employees = new Map(data.employees.map((row) => [row.id, row]));
  const benefits = new Map(data.benefits.map((row) => [row.id, row]));
  const departmentName = (id: string | null) => data.departments.find((row) => row.id === id)?.name;

  function patch(fields: Partial<SlipInput>) {
    const next = { ...draft, ...fields };
    if (!ownTitle && next.period_end && !("title" in fields)) next.title = autoTitle(next.period_end, departmentName(next.department_id));
    setDraft(next);
    setDirty(true);
    return next;
  }
  function patchLine(key: string, fields: Partial<LineRow>) {
    setLines((rows) => rows.map((row) => (row.key === key ? { ...row, ...fields } : row)));
    setEdited(true);
    setDirty(true);
  }
  const patchItem = (line: LineRow, key: string, fields: Partial<ItemRow>) => patchLine(line.key, { items: line.items.map((item) => (item.key === key ? { ...item, ...fields } : item)) });

  // Who is already paid depends on the year of the period being paid.
  function loadYear(periodEnd: string) {
    const year = periodEnd.slice(0, 4);
    if (!/^[1-9]\d{3}$/.test(year) || year === wantedYear.current) return;
    wantedYear.current = year;
    requestJson<PayrollData>(`/api/personnel/payroll?year=${year}`).then(
      (next) => { if (wantedYear.current === year) setHistory(next); },
      (err) => { if (wantedYear.current === year) wantedYear.current = ""; toast.error(errorText(err)); },
    );
  }

  function changeDate(key: "pay_date" | "due_date" | "period_start" | "period_end", value: string) {
    const next = patch({ [key]: value });
    if (!key.startsWith("period") || !next.period_start || !next.period_end) return;
    if (!edited) setLines(unpaidEmployees(history, next).map(employeeLine));
    loadYear(next.period_end);
  }

  function pickDepartment(department_id: string | null) {
    if (edited && lines.length && !window.confirm("ປ່ຽນພະແນກຈະໂຫຼດລາຍຊື່ພະນັກງານໃໝ່ ແລະ ລຶບສິ່ງທີ່ປ້ອນໄວ້. ສືບຕໍ່ບໍ?")) return;
    setLines(unpaidEmployees(history, patch({ department_id }), slip?.id).map(employeeLine));
    setEdited(false);
  }

  function pickEmployee(line: LineRow, id: string) {
    const row = employees.get(id);
    patchLine(line.key, row ? { ...employeeLine(row), key: line.key } : { ...emptyLine(), key: line.key });
  }

  function move(index: number, by: number) {
    setLines((rows) => {
      const next = [...rows];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
    setDirty(true);
  }

  function addTag() {
    const value = tag.trim();
    if (value && !draft.tags.includes(value)) patch({ tags: [...draft.tags, value] });
    setTag("");
  }

  const itemsOf = (line: LineRow): PayItem[] => line.items.flatMap((item) => {
    const benefit = benefits.get(item.benefit_id);
    return benefit ? [{ benefit_id: benefit.id, code: benefit.code, name: benefit.name, kind: benefit.kind, amount: item.amount }] : [];
  });
  // A locked slip shows what was stored, never a recalculation.
  const stored = (line: LineRow) => (locked ? slip!.lines.find((row) => row.id === line.key) : undefined);
  const totalsOf = (line: LineRow) => stored(line) ?? lineTotals(line, itemsOf(line));
  const active = lines.filter((line) => !stored(line)?.cancelled_at);
  const grand = active.reduce((sum, line) => sum + totalsOf(line).net, 0);

  function previewLine(line: LineRow): PayLine {
    const row = employees.get(line.employee_id);
    return stored(line) ?? {
      ...line, ...lineTotals(line, itemsOf(line)), id: line.key, items: itemsOf(line), employee_code: row?.employee_code ?? "-", full_name: row?.full_name ?? "-",
      department_name: departmentName(line.department_id) ?? null, bank_name: row?.bank_name ?? null, social_security: 0, tax: 0,
      cancelled_at: null, cancelled_by_name: null, cancel_reason: null,
    };
  }

  async function save(confirm: boolean) {
    if (saving || locked) return;
    const payload = { ...draft, id: slip?.id, version: slip?.version, confirm, lines: lines.map((line) => ({ ...line, items: line.items.map(({ benefit_id, amount }) => ({ benefit_id, amount })) })) };
    const checked = validatePaySlip(payload, confirm);
    if ("error" in checked) { toast.error(checked.error); return; }
    if (confirm) {
      const negative = lines.find((line) => totalsOf(line).net < 0);
      if (negative) { toast.error(`ຍອດຫັກຫຼາຍກວ່າລາຍຮັບ: ${employees.get(negative.employee_id)?.full_name}`); return; }
      if (!window.confirm(`ຢືນຢັນຈ່າຍ ${lines.length} ຄົນ ລວມ ${formatAmount(grand)} ກີບ?\nຢືນຢັນແລ້ວແກ້ໄຂບໍ່ໄດ້ ຕ້ອງຍົກເລີກແລ້ວສ້າງໃໝ່.`)) return;
    }
    setSaving(true);
    try {
      await sendJson("/api/personnel/payroll", "POST", payload);
      markClean();
      toast.success(confirm ? "ຢືນຢັນຈ່າຍແລ້ວ" : "ບັນທຶກຮ່າງແລ້ວ");
      router.push(BACK);
    } catch (err) { toast.error(errorText(err)); setSaving(false); }
  }

  const dateField = (label: string, key: "pay_date" | "due_date" | "period_start" | "period_end") => (
    <Field label={label} required>
      <input type="date" required value={draft[key]} onChange={(event) => changeDate(key, event.target.value)} className={controlClass} />
    </Field>
  );
  const previewing = lines.find((line) => line.key === previewKey);
  const head = slip ?? { pr_no: data.nextNo, status: "draft" as const };

  return (
    <form ref={formRef} onSubmit={(event) => event.preventDefault()}>
      {locked && <p className="mb-5 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm font-semibold text-sky-800">
        {slip!.status === "paid" ? "ຈ່າຍແລ້ວ ຍອດຖືກລັອກ. ຖ້າຜິດ ໃຫ້ຍົກເລີກໃນໜ້າ ເງິນເດືອນ ແລ້ວສ້າງໃບໃໝ່." : `ຍົກເລີກແລ້ວ · ${slip!.cancel_reason} · ${slip!.cancelled_by_name ?? "-"}`}
      </p>}
      <section className={`${cardClass} border-t-4 border-t-emerald-400`}>
        <fieldset disabled={saving || locked} className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <Field label="ພະແນກ">
              <select value={draft.department_id ?? ""} onChange={(event) => pickDepartment(event.target.value || null)} className={controlClass}>
                <option value="">ທຸກພະແນກ</option>
                {data.departments.filter((row) => row.is_active || row.id === draft.department_id).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
              </select>
            </Field>
          </div>
          <div className="lg:col-span-2"><div className="text-sm font-semibold">ເລກທີ</div><div className="text-4xl font-bold">{head.pr_no}</div></div>
          {dateField("ເງິນເດືອນວັນທີ", "pay_date")}{dateField("ກຳນົດວັນທີ", "due_date")}{dateField("ວັນທີເລີ່ມຕົ້ນ", "period_start")}{dateField("ວັນທີສິ້ນສຸດ", "period_end")}
          <div className="lg:col-span-2"><Field label="ຫົວຂໍ້" required><input value={draft.title} maxLength={200} onChange={(event) => { setOwnTitle(true); patch({ title: event.target.value }); }} className={controlClass} /></Field></div>
          <div className="lg:col-span-2">
            <Field label="ແທັກ"><input value={tag} maxLength={40} placeholder="ພິມແລ້ວກົດ Enter ເພື່ອເພີ່ມ" onChange={(event) => setTag(event.target.value)} onBlur={addTag}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); addTag(); } }} className={controlClass} /></Field>
            {draft.tags.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{draft.tags.map((value) => (
              <button key={value} type="button" aria-label={`ເອົາແທັກ ${value} ອອກ`} onClick={() => patch({ tags: draft.tags.filter((item) => item !== value) })} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold">{value}<X size={12} /></button>
            ))}</div>}
          </div>
        </fieldset>

        <h2 className="px-5 pb-3 pt-2 font-bold">ພະນັກງານ</h2>
        <div className="hidden bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-500 lg:grid lg:grid-cols-[40px_minmax(0,1.1fr)_minmax(0,1.3fr)_110px_170px] lg:gap-4">
          <span /><span>ຊື່</span><span>ເງິນເດືອນພື້ນຖານ / ຜົນປະໂຫຍດ</span><span>ວິທີຊຳລະ</span><span>ທັງໝົດ</span>
        </div>
        {lines.map((line, index) => {
          const employee = employees.get(line.employee_id);
          const name = employee?.full_name ?? `ແຖວ ${index + 1}`;
          const total = totalsOf(line);
          const gone = stored(line)?.cancelled_at;
          const used = new Set(line.items.map((item) => item.benefit_id));
          return (
            <div key={line.key} role="group" aria-label={name} className={`grid gap-4 border-t border-[var(--theme-border)] p-5 lg:grid-cols-[40px_minmax(0,1.1fr)_minmax(0,1.3fr)_110px_170px] ${gone ? "opacity-50" : ""}`}>
              <fieldset disabled={saving || locked} className="contents">
                <div className="flex items-center gap-2 lg:flex-col">
                  <span className="w-10 text-center text-lg font-bold">{index + 1}</span>
                  <button type="button" aria-label={`ເອົາ ${name} ອອກ`} onClick={() => { setLines((rows) => rows.filter((row) => row.key !== line.key)); setEdited(true); setDirty(true); }} className={`${iconClass} bg-rose-100 text-rose-700`}><Trash2 size={16} /></button>
                  {index > 0 && <button type="button" aria-label={`ຍ້າຍ ${name} ຂຶ້ນ`} onClick={() => move(index, -1)} className={`${iconClass} bg-sky-100 text-sky-700`}><ArrowUp size={16} /></button>}
                  {index < lines.length - 1 && <button type="button" aria-label={`ຍ້າຍ ${name} ລົງ`} onClick={() => move(index, 1)} className={`${iconClass} bg-sky-100 text-sky-700`}><ArrowDown size={16} /></button>}
                </div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex gap-1.5">
                    <select aria-label="ພະນັກງານ" value={line.employee_id} onChange={(event) => pickEmployee(line, event.target.value)} className={`${smallClass} font-bold`}>
                      <option value="">ເລືອກພະນັກງານ</option>
                      {data.employees.filter((row) => row.id === line.employee_id || (row.is_active && !isPaid(row) && !lines.some((other) => other.employee_id === row.id)))
                        .map((row) => <option key={row.id} value={row.id}>{row.full_name}</option>)}
                    </select>
                    <button type="button" aria-label={`ລ້າງ ${name}`} onClick={() => pickEmployee(line, "")} className={`${iconClass} bg-slate-100`}><X size={16} /></button>
                  </div>
                  {!locked && employee && isPaid(employee) && <Tag tone="rose">ຈ່າຍເດືອນ {monthLabel(month)} ແລ້ວ</Tag>}
                  {gone && <Tag tone="gray">ຍົກເລີກແລ້ວ</Tag>}
                  <SmallField label="ພະແນກ"><select value={line.department_id ?? ""} onChange={(event) => patchLine(line.key, { department_id: event.target.value || null })} className={smallClass}>
                    <option value="">-</option>{data.departments.filter((row) => row.is_active || row.id === line.department_id).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                  </select></SmallField>
                  <SmallField label="ຕຳແໜ່ງ"><input value={line.job_title ?? ""} maxLength={120} onChange={(event) => patchLine(line.key, { job_title: event.target.value })} className={smallClass} /></SmallField>
                  <SmallField label="ລະຫັດ"><input value={stored(line)?.employee_code ?? employee?.employee_code ?? ""} readOnly className={`${smallClass} !bg-slate-50`} /></SmallField>
                  <textarea aria-label="ໝາຍເຫດ" placeholder="ໝາຍເຫດ" rows={2} maxLength={1000} value={line.note ?? ""} onChange={(event) => patchLine(line.key, { note: event.target.value })} className={smallClass} />
                </div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center gap-1.5"><span className="rounded-xl bg-slate-100 px-3 py-2.5 font-bold">LAK</span><AmountInput label="ເງິນເດືອນພື້ນຖານ" value={line.base_salary} onChange={(base_salary) => patchLine(line.key, { base_salary })} /></div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold">OT</span>
                    <div className="w-20 shrink-0"><AmountInput label="ຊົ່ວໂມງ OT" value={line.overtime_hours} onChange={(overtime_hours) => patchLine(line.key, { overtime_hours })} /></div>
                    <span className="shrink-0">ຊມ. ×</span>
                    <div className="min-w-0 flex-1"><AmountInput label="ຄ່າ OT ຕໍ່ຊົ່ວໂມງ" value={line.overtime_rate} onChange={(overtime_rate) => patchLine(line.key, { overtime_rate })} /></div>
                    <span className="min-w-16 text-right tabular-nums">{formatAmount(total.overtime_pay)}</span>
                  </div>
                  {line.items.map((item) => {
                    const benefit = benefits.get(item.benefit_id);
                    return (
                      <div key={item.key} className="flex items-center gap-1.5">
                        <button type="button" aria-label="ລຶບຜົນປະໂຫຍດ" onClick={() => patchLine(line.key, { items: line.items.filter((row) => row.key !== item.key) })} className={`${iconClass} bg-rose-100 text-rose-700`}><Trash2 size={16} /></button>
                        <select aria-label="ຜົນປະໂຫຍດ" value={item.benefit_id} onChange={(event) => patchItem(line, item.key, { benefit_id: event.target.value })} className={`${smallClass} min-w-0 flex-1`}>
                          <option value="">ເລືອກ</option>
                          {data.benefits.filter((row) => row.id === item.benefit_id || (row.is_active && !used.has(row.id))).map((row) => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}
                        </select>
                        <span aria-hidden className={`w-3 text-center font-bold ${benefit?.kind === "deduct" ? "text-rose-700" : "text-sky-700"}`}>{benefit ? (benefit.kind === "deduct" ? "−" : "+") : ""}</span>
                        <div className="w-32 shrink-0"><AmountInput label="ຈຳນວນຜົນປະໂຫຍດ" value={item.amount} onChange={(amount) => patchItem(line, item.key, { amount })} /></div>
                      </div>
                    );
                  })}
                  <button type="button" onClick={() => patchLine(line.key, { items: [...line.items, { key: newKey(), benefit_id: "", amount: 0 }] })} className={`${secondaryClass} w-full`}><Plus size={16} />ເພີ່ມຜົນປະໂຫຍດໃໝ່</button>
                </div>
                <div>
                  <select aria-label="ວິທີຊຳລະ" value={line.pay_method ?? ""} onChange={(event) => patchLine(line.key, { pay_method: (event.target.value || null) as PayMethod | null })} className={smallClass}>
                    {!line.pay_method && <option value="">ເລືອກ</option>}
                    {(Object.keys(PAY_METHOD_LABELS) as PayMethod[]).map((value) => <option key={value} value={value}>{PAY_METHOD_LABELS[value]}</option>)}
                  </select>
                </div>
              </fieldset>
              <div className="space-y-1 text-sm">
                <SumRow label="ລວມ" value={total.net} /><SumRow label="ປະກັນສັງຄົມ" value={0} muted /><SumRow label="ອາກອນ" value={0} muted />
                <div className={`border-t border-current pt-1 text-right text-base font-bold tabular-nums ${total.net < 0 ? "text-rose-700" : ""}`}>{formatAmount(total.net)} ກີບ</div>
                {employee && <button type="button" onClick={() => setPreviewKey(line.key)} className="block w-full text-right font-bold text-emerald-700 hover:underline">ເບິ່ງໃບຈ່າຍ</button>}
              </div>
            </div>
          );
        })}
        {!lines.length && <p className="border-t border-[var(--theme-border)] px-5 py-8 text-center text-sm text-slate-500">ບໍ່ມີພະນັກງານທີ່ຍັງບໍ່ໄດ້ຈ່າຍໃນເດືອນ ແລະ ພະແນກນີ້</p>}
        {!locked && <div className="border-t border-[var(--theme-border)] px-5 py-3">
          <button type="button" disabled={saving} onClick={() => { setLines((rows) => [...rows, emptyLine()]); setDirty(true); }} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 text-sm font-bold text-emerald-800"><Plus size={16} />ເພີ່ມພະນັກງານ</button>
        </div>}
        <div className="flex flex-wrap items-baseline justify-end gap-x-6 border-y border-[var(--theme-border)] bg-slate-50 px-5 py-4">
          <span className="font-semibold">ເງິນເດືອນທັງໝົດ · {active.length} ຄົນ</span><span data-grand-total className="text-2xl font-bold tabular-nums">{formatAmount(grand)} ກີບ</span>
        </div>
        <fieldset disabled={saving || locked} className="space-y-4 p-5">
          <Field label="ໝາຍເຫດຂອງໃບຈ່າຍ"><textarea rows={2} maxLength={1000} value={draft.note ?? ""} onChange={(event) => patch({ note: event.target.value })} className={controlClass} /></Field>
          {!locked && <>
            <p className="text-sm text-slate-500">ຢືນຢັນຈ່າຍແລ້ວ ຍອດຈະລັອກ ແລະ ເຂົ້າ Statement ກັບລາຍຈ່າຍທັນທີ. ອາກອນ ແລະ ປະກັນສັງຄົມ ຍັງບໍ່ເປີດໃຊ້ ຈຶ່ງເປັນ 0.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Link href={BACK} className={secondaryClass}>ຍົກເລີກ</Link>
              <button type="button" onClick={() => void save(false)} className={secondaryClass}><Save size={16} />ບັນທຶກຮ່າງ</button>
              <button type="button" onClick={() => void save(true)} className={primaryClass}><CheckCircle2 size={16} />{saving ? "ກຳລັງບັນທຶກ…" : "ຢືນຢັນຈ່າຍ"}</button>
            </div>
          </>}
        </fieldset>
      </section>
      {previewing && <PayslipDialog slip={{ ...draft, ...head, month_key: locked ? slip!.month_key : month }} line={previewLine(previewing)} slips={history.slips} onClose={() => setPreviewKey(null)} />}
    </form>
  );
}

const SmallField = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-2"><span className="text-slate-500">{label}:</span>{children}</label>
);
const SumRow = ({ label, value, muted }: { label: string; value: number; muted?: boolean }) => (
  <div className={`flex justify-between gap-2 ${muted ? "text-slate-500" : ""}`}><span>{label}:</span><span className="tabular-nums">{formatAmount(value)}</span></div>
);
