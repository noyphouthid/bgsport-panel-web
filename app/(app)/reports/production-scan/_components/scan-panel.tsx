"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, CircleSlash, Info, Layers, LoaderCircle, Printer, ScanLine, Scissors, Search, Undo2, UserPlus, Volume2, VolumeX, X } from "lucide-react";
import toast from "react-hot-toast";
import { FactoryBarcodeScanner } from "../../../_components/factory-barcode-scanner";
import {
  PRODUCTION_SCAN_STAGES, PRODUCTION_SCAN_STAGE_LABELS, PRODUCTION_SCAN_UNDO_MS,
  canUndoProductionScan, formatLaosTime, getProductionScanRoleLabel, formatScanQty, groupProductionScanBatches, laosDateKey, summarizeProductionScanCredits,
  type ProductionScanCredit, type ProductionScanMode, type ProductionScanRecordResult,
} from "@/lib/production-scan";
import { callProductionScanApi, currentLaosMonth, useProductionScanMonth } from "./production-scan-client";

type Tone = "success" | "partial" | "duplicate" | "error";
type ScanOutcome = { tone: Tone; title: string; detail: string; result?: ProductionScanRecordResult; voided?: boolean; at?: number };

const WORKER_STORAGE_KEY = "production-scan:worker";
const MODE_STORAGE_KEY = "production-scan:mode";
// Employees from other teams added on this device to help on busy days.
const HELPERS_STORAGE_KEY = "production-scan:helpers";

type WorkerCard = { id: string; fullName: string; helperRole?: string; removable?: boolean };

function readHelperIds() {
  try {
    const value = JSON.parse(localStorage.getItem(HELPERS_STORAGE_KEY) || "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

const MODE_OPTIONS: { value: ProductionScanMode; label: string; hint: string; icon: typeof Layers }[] = [
  { value: "both", label: "ທັງສອງຂັ້ນ", hint: "ເຮັດຄົນດຽວ • ຮັບ 100%", icon: Layers },
  { value: "pattern", label: "ວາງ Pattern", hint: "ຮັບ 50%", icon: Scissors },
  { value: "print", label: "ວາງພ້ອມພິມ", hint: "ຮັບ 50%", icon: Printer },
];

const TONE_STYLES: Record<Tone, { box: string; icon: typeof CheckCircle2; label: string }> = {
  success: { box: "border-emerald-300 bg-emerald-50 text-emerald-900", icon: CheckCircle2, label: "ບັນທຶກສຳເລັດ" },
  partial: { box: "border-amber-300 bg-amber-50 text-amber-900", icon: AlertTriangle, label: "ບັນທຶກໄດ້ບາງຂັ້ນ" },
  duplicate: { box: "border-amber-300 bg-amber-50 text-amber-900", icon: Info, label: "ບໍ່ນັບຊ້ຳ" },
  error: { box: "border-rose-300 bg-rose-50 text-rose-900", icon: CircleSlash, label: "ບໍ່ສຳເລັດ" },
};

export const STAGE_CHIP: Record<string, string> = {
  pattern: "bg-indigo-100 text-indigo-700",
  print: "bg-sky-100 text-sky-700",
};

function playTone(tone: Tone) {
  try {
    const context = new AudioContext();
    const notes = tone === "success" ? [880, 1320] : tone === "error" ? [220, 180] : [520];
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      oscillator.type = tone === "error" ? "square" : "sine";
      gain.gain.value = 0.12;
      oscillator.connect(gain).connect(context.destination);
      const at = context.currentTime + index * 0.13;
      oscillator.start(at);
      oscillator.stop(at + 0.11);
    });
    setTimeout(() => void context.close(), 600);
  } catch {
    // Sound is optional feedback; ignore browsers that block audio.
  }
}

function describeResult(result: ProductionScanRecordResult, requested: number): ScanOutcome {
  const earned = result.owners
    .filter(owner => result.recorded.includes(owner.stage))
    .reduce((sum, owner) => sum + Number(owner.creditQty), 0);
  const notes = [
    ...result.conflicts.map(item => `${PRODUCTION_SCAN_STAGE_LABELS[item.stage]} ນັບໃຫ້ ${item.workerName || "ຄົນອື່ນ"} ແລ້ວ`),
    ...result.duplicates.map(stage => `${PRODUCTION_SCAN_STAGE_LABELS[stage]} ສະແກນແລ້ວ`),
  ].join(" • ");
  if (result.recorded.length === requested) {
    return { tone: "success", title: `+${formatScanQty(earned)} ຜືນ`, detail: `ບັນທຶກ ${result.recorded.map(stage => PRODUCTION_SCAN_STAGE_LABELS[stage]).join(" + ")}`, result };
  }
  if (result.recorded.length) return { tone: "partial", title: `+${formatScanQty(earned)} ຜືນ (ບາງຂັ້ນ)`, detail: notes, result };
  if (!result.conflicts.length) return { tone: "duplicate", title: "ສະແກນແລ້ວ", detail: "ໃບນີ້ນັບຍອດໃຫ້ພະນັກງານຄົນນີ້ແລ້ວ ບໍ່ນັບຊ້ຳ", result };
  return { tone: "error", title: "ບັນທຶກບໍ່ໄດ້", detail: `${notes}. ກະລຸນາແຈ້ງຫົວໜ້າເພື່ອຍົກເລີກກ່ອນ`, result };
}

export function ScanPanel() {
  const { year, month } = useMemo(() => currentLaosMonth(), []);
  const { data, loading, error, reload } = useProductionScanMonth(year, month);
  const inputRef = useRef<HTMLInputElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const [workerId, setWorkerId] = useState("");
  const [mode, setMode] = useState<ProductionScanMode>("both");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [helperIds, setHelperIds] = useState<string[]>([]);
  const [addingHelper, setAddingHelper] = useState(false);

  // A shared factory tablet keeps the last worker and role between visits.
  useEffect(() => {
    const timer = setTimeout(() => {
      setWorkerId(localStorage.getItem(WORKER_STORAGE_KEY) || "");
      setHelperIds(readHelperIds());
      const savedMode = localStorage.getItem(MODE_STORAGE_KEY);
      if (savedMode === "both" || savedMode === "pattern" || savedMode === "print") setMode(savedMode);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  // A USB barcode scanner types into the focused field, so keep the field focused.
  useEffect(() => {
    if (workerId && !busy) inputRef.current?.focus();
  }, [workerId, mode, outcome, busy]);

  const userName = (id: string) => data?.userNames[id] || "-";
  const today = laosDateKey(now);
  const todayCredits = useMemo(() => (data?.credits ?? []).filter(credit => laosDateKey(credit.scanned_at) === today), [data, today]);

  // Production staff first, then helpers: those added on this device and anyone
  // from another team already credited today (so they show on every device).
  const workers = useMemo<WorkerCard[]>(() => {
    const production = data?.workers ?? [];
    const productionIds = new Set(production.map(worker => worker.id));
    const creditedToday = new Set(todayCredits.filter(credit => !credit.voided_at).map(credit => credit.worker_user_id));
    const helpers = (data?.staff ?? [])
      .filter(person => !productionIds.has(person.id) && (helperIds.includes(person.id) || creditedToday.has(person.id)))
      .map(person => ({
        id: person.id,
        fullName: person.fullName,
        helperRole: getProductionScanRoleLabel(person.role),
        removable: !creditedToday.has(person.id),
      }));
    return [...production, ...helpers];
  }, [data, helperIds, todayCredits]);
  const activeWorkerId = workers.some(worker => worker.id === workerId) ? workerId : "";
  const selectedWorker = workers.find(worker => worker.id === activeWorkerId);
  const totals = useMemo(() => summarizeProductionScanCredits(todayCredits), [todayCredits]);
  const history = useMemo(() => groupProductionScanBatches(todayCredits).slice(0, 15), [todayCredits]);
  const selectedTotal = totals.get(activeWorkerId);

  const chooseWorker = (id: string) => {
    setWorkerId(id);
    localStorage.setItem(WORKER_STORAGE_KEY, id);
  };
  const saveHelperIds = (ids: string[]) => {
    setHelperIds(ids);
    localStorage.setItem(HELPERS_STORAGE_KEY, JSON.stringify(ids));
  };
  const addHelper = (id: string) => {
    if (!helperIds.includes(id)) saveHelperIds([...helperIds, id]);
    chooseWorker(id);
    setAddingHelper(false);
  };
  const removeHelper = (id: string) => saveHelperIds(helperIds.filter(item => item !== id));
  const chooseMode = (value: ProductionScanMode) => {
    setMode(value);
    localStorage.setItem(MODE_STORAGE_KEY, value);
  };

  const report = (next: ScanOutcome) => {
    setOutcome({ ...next, at: Date.now() });
    if (soundOn) playTone(next.tone);
  };

  const submit = async (raw: string) => {
    if (busy) return;
    if (!activeWorkerId) {
      report({ tone: "error", title: "ຍັງບໍ່ໄດ້ເລືອກພະນັກງານ", detail: "ກະລຸນາເລືອກພະນັກງານກ່ອນສະແກນ" });
      return;
    }
    if (!raw.trim()) return;
    setBusy(true);
    try {
      const response = await callProductionScanApi<{ result: ProductionScanRecordResult }>({
        method: "POST",
        body: JSON.stringify({ code: raw, workerId: activeWorkerId, mode }),
      });
      report(describeResult(response.result, mode === "both" ? 2 : 1));
      void reload(true);
    } catch (err) {
      report({ tone: "error", title: "ບັນທຶກບໍ່ໄດ້", detail: `${raw.trim()} • ${err instanceof Error ? err.message : "ລອງອີກຄັ້ງ"}` });
    } finally {
      setInput("");
      setNow(Date.now());
      setBusy(false);
    }
  };

  const undo = async (batchId: string) => {
    try {
      await callProductionScanApi({ method: "PATCH", body: JSON.stringify({ action: "void", batchId, reason: "ຍົກເລີກຈາກໜ້າສະແກນ" }) });
      toast.success("ຍົກເລີກການສະແກນແລ້ວ");
      setOutcome(current => current?.result?.batchId === batchId ? { ...current, tone: "duplicate", title: "ຍົກເລີກແລ້ວ", detail: "ຍອດຂອງການສະແກນນີ້ຖືກຍົກເລີກ", voided: true } : current);
      void reload(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ຍົກເລີກບໍ່ສຳເລັດ");
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit(input);
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div className="space-y-5">
        {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm font-bold text-rose-700">{error}</p>}
        <section className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-black text-slate-900">1. ເລືອກພະນັກງານ</h2>
            <button type="button" onClick={() => setSoundOn(!soundOn)} aria-pressed={soundOn} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-600">
              {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
              {soundOn ? "ເປີດສຽງ" : "ປິດສຽງ"}
            </button>
          </div>
          {loading && !data ? (
            <p className="mt-4 flex items-center gap-2 text-sm font-bold text-slate-500"><LoaderCircle size={16} className="animate-spin" /> ກຳລັງໂຫຼດ...</p>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {workers.map(worker => {
                const active = worker.id === activeWorkerId;
                return (
                  <div key={worker.id} className="relative">
                    <button
                      type="button"
                      onClick={() => chooseWorker(worker.id)}
                      aria-pressed={active}
                      className={`flex h-full w-full flex-col items-center gap-2 rounded-2xl border-2 p-4 text-center transition ${active ? "border-slate-900 bg-slate-900 text-white shadow-lg" : worker.helperRole ? "border-dashed border-amber-300 bg-amber-50/40 text-slate-800 hover:border-amber-500" : "border-slate-200 bg-white text-slate-800 hover:border-slate-400"}`}
                    >
                      <span className={`flex h-12 w-12 items-center justify-center rounded-full text-lg font-black ${active ? "bg-white text-slate-900" : "bg-slate-100 text-slate-700"}`}>{worker.fullName.trim().slice(0, 2)}</span>
                      <span className="text-sm font-black leading-tight">{worker.fullName}</span>
                      {worker.helperRole && (
                        <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-black ${active ? "bg-amber-400 text-slate-900" : "bg-amber-100 text-amber-800"}`}>ຊ່ວຍງານ • {worker.helperRole}</span>
                      )}
                      <span className={`text-xs font-bold ${active ? "text-slate-300" : "text-slate-500"}`}>ມື້ນີ້ {formatScanQty(totals.get(worker.id)?.pieces || 0)} ຜືນ</span>
                    </button>
                    {worker.removable && (
                      <button type="button" onClick={() => removeHelper(worker.id)} aria-label={`ເອົາ ${worker.fullName} ອອກ`}
                        className="absolute right-2 top-2 rounded-full bg-white p-1 text-slate-400 shadow-sm hover:text-rose-600">
                        <X size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() => setAddingHelper(true)}
                disabled={!data}
                className="flex min-h-36 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-4 text-slate-500 transition hover:border-slate-500 hover:text-slate-800 disabled:opacity-40"
              >
                <UserPlus size={26} />
                <span className="text-sm font-black">+ ເພີ່ມພະນັກງານ</span>
                <span className="text-xs font-bold">ພະນັກງານຕຳແໜ່ງອື່ນມາຊ່ວຍ</span>
              </button>
            </div>
          )}
          {addingHelper && data && (
            <AddHelperDialog
              staff={data.staff.filter(person => !workers.some(worker => worker.id === person.id))}
              onPick={addHelper}
              onClose={() => setAddingHelper(false)}
            />
          )}
        </section>

        <section className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-black text-slate-900">2. ເລືອກໜ້າທີ່</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="ໜ້າທີ່">
            {MODE_OPTIONS.map(option => {
              const active = option.value === mode;
              const Icon = option.icon;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => chooseMode(option.value)}
                  className={`flex items-center gap-3 rounded-2xl border-2 p-4 text-left transition ${active ? "border-indigo-500 bg-indigo-50" : "border-slate-200 bg-white hover:border-slate-400"}`}
                >
                  <Icon size={22} className={active ? "text-indigo-600" : "text-slate-400"} />
                  <span>
                    <span className="block font-black text-slate-900">{option.label}</span>
                    <span className="block text-xs font-bold text-slate-500">{option.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-4 rounded-3xl border border-slate-100 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-black text-slate-900">3. ສະແກນ Barcode</h2>
          {selectedWorker ? (
            <p className="text-sm font-bold text-slate-600">
              ນັບຍອດໃຫ້ <span className="text-slate-900">{selectedWorker.fullName}</span> • {MODE_OPTIONS.find(option => option.value === mode)?.label}
            </p>
          ) : (
            <p className="rounded-xl bg-slate-50 p-3 text-sm font-bold text-slate-500">ເລືອກພະນັກງານກ່ອນ ຈຶ່ງສະແກນໄດ້</p>
          )}
          <form onSubmit={onSubmit} className="flex gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">ລະຫັດໃບສັ່ງຜະລິດ</span>
              <ScanLine size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                ref={inputRef}
                value={input}
                onChange={event => setInput(event.target.value)}
                disabled={!activeWorkerId || busy}
                autoComplete="off"
                placeholder="ຍິງ Barcode ຫຼື ພິມລະຫັດ ເຊັ່ນ RYK26-12113"
                className="w-full rounded-2xl border-2 border-slate-200 py-4 pl-12 pr-4 text-lg font-black tracking-wide outline-none focus:border-indigo-500 disabled:bg-slate-50"
              />
            </label>
            <button type="submit" disabled={!activeWorkerId || !input.trim() || busy} className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-6 text-base font-black text-white disabled:opacity-40">
              {busy && <LoaderCircle size={16} className="animate-spin" />} ບັນທຶກ
            </button>
          </form>
          <FactoryBarcodeScanner onDetected={submit} disabled={!activeWorkerId || busy} />
        </section>
      </div>

      <div className="space-y-5">
        <ResultCard outcome={outcome} now={now} onUndo={undo} canUndo={!!data && !outcome?.voided} />

        <section className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm">
          <h2 className="font-black text-slate-900">ຍອດມື້ນີ້{selectedWorker ? ` • ${selectedWorker.fullName}` : ""}</h2>
          {selectedWorker ? (
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Stat label="ຍອດທີ່ໄດ້" value={`${formatScanQty(selectedTotal?.pieces || 0)} ຜືນ`} strong />
              <Stat label="ຈຳນວນໃບ" value={`${selectedTotal?.orderCount || 0} ໃບ`} />
              <Stat label="ວາງ Pattern" value={`${selectedTotal?.patternCount || 0} ໃບ`} />
              <Stat label="ວາງພ້ອມພິມ" value={`${selectedTotal?.printCount || 0} ໃບ`} />
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-500">ເລືອກພະນັກງານເພື່ອເບິ່ງຍອດ</p>
          )}
        </section>

        <section className="overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-sm">
          <h2 className="border-b border-slate-100 bg-slate-50 px-5 py-3 font-black text-slate-700">ປະຫວັດການສະແກນມື້ນີ້</h2>
          <ul className="divide-y divide-slate-100">
            {history.length ? history.map(rows => (
              <HistoryRow key={rows[0].scan_batch_id} rows={rows} userName={userName}
                canUndo={!!data && canUndoProductionScan(rows, data.profile, now)} onUndo={() => void undo(rows[0].scan_batch_id)} />
            )) : <li className="p-8 text-center text-sm text-slate-500">ຍັງບໍ່ມີການສະແກນມື້ນີ້</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}

function AddHelperDialog({ staff, onPick, onClose }: {
  staff: { id: string; fullName: string; role: string }[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    searchRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const term = search.trim().toLowerCase();
  const matches = staff.filter(person => !term
    || person.fullName.toLowerCase().includes(term)
    || getProductionScanRoleLabel(person.role).toLowerCase().includes(term));

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="add-helper-title" onClick={event => event.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-5">
          <div>
            <h3 id="add-helper-title" className="text-lg font-black text-slate-900">ເພີ່ມພະນັກງານມາຊ່ວຍ</h3>
            <p className="mt-1 text-xs font-bold text-slate-500">ເລືອກພະນັກງານຕຳແໜ່ງໃດກໍໄດ້ ເພື່ອສະແກນນັບຍອດໃຫ້ຄົນນັ້ນ</p>
          </div>
          <button type="button" onClick={onClose} aria-label="ປິດ" className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <label className="relative mx-5 mt-4 block">
          <span className="sr-only">ຄົ້ນຫາພະນັກງານ</span>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input ref={searchRef} value={search} onChange={event => setSearch(event.target.value)} placeholder="ຄົ້ນຫາຊື່ ຫຼື ຕຳແໜ່ງ"
            className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm font-bold outline-none focus:border-indigo-500" />
        </label>
        <ul className="mt-3 flex-1 divide-y divide-slate-100 overflow-y-auto px-2 pb-3">
          {matches.length ? matches.map(person => (
            <li key={person.id}>
              <button type="button" onClick={() => onPick(person.id)} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-slate-50">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 font-black text-slate-700">{person.fullName.trim().slice(0, 2)}</span>
                <span className="min-w-0 flex-1 truncate font-black text-slate-900">{person.fullName}</span>
                <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">{getProductionScanRoleLabel(person.role)}</span>
              </button>
            </li>
          )) : <li className="p-6 text-center text-sm font-bold text-slate-500">ບໍ່ພົບພະນັກງານ</li>}
        </ul>
      </div>
    </div>
  );
}

function HistoryRow({ rows, userName, canUndo, onUndo }: { rows: ProductionScanCredit[]; userName: (id: string) => string; canUndo: boolean; onUndo: () => void }) {
  const first = rows[0];
  const voided = rows.every(row => row.voided_at);
  return (
    <li className={`flex items-center gap-3 px-5 py-3 ${voided ? "opacity-50" : ""}`}>
      <span className="w-12 shrink-0 text-xs font-bold text-slate-500">{formatLaosTime(first.scanned_at)}</span>
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm font-black text-slate-900 ${voided ? "line-through" : ""}`}>{first.order_code} • {userName(first.worker_user_id)}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          {rows.map(row => <span key={row.id} className={`rounded-md px-1.5 py-0.5 text-[11px] font-black ${STAGE_CHIP[row.stage]}`}>{PRODUCTION_SCAN_STAGE_LABELS[row.stage]}</span>)}
          {voided && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-black text-slate-500">ຍົກເລີກ</span>}
        </div>
      </div>
      <span className="shrink-0 text-sm font-black text-emerald-700">+{formatScanQty(rows.reduce((sum, row) => sum + Number(row.credit_qty), 0))}</span>
      {canUndo && (
        <button type="button" onClick={onUndo} aria-label="ຍົກເລີກການສະແກນ" className="shrink-0 rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50">
          <Undo2 size={14} />
        </button>
      )}
    </li>
  );
}

function Stat({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`rounded-2xl p-3 ${strong ? "bg-emerald-50" : "bg-slate-50"}`}>
      <p className="text-xs font-bold text-slate-500">{label}</p>
      <p className={`mt-1 text-xl font-black ${strong ? "text-emerald-700" : "text-slate-900"}`}>{value}</p>
    </div>
  );
}

function ResultCard({ outcome, now, onUndo, canUndo }: { outcome: ScanOutcome | null; now: number; onUndo: (batchId: string) => void; canUndo: boolean }) {
  if (!outcome) {
    return (
      <section className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-slate-200 bg-white p-6 text-center">
        <ScanLine size={36} className="text-slate-300" />
        <p className="font-black text-slate-500">ຜົນການສະແກນຈະສະແດງຢູ່ນີ້</p>
      </section>
    );
  }
  const style = TONE_STYLES[outcome.tone];
  const Icon = style.icon;
  const result = outcome.result;
  const batchId = result?.batchId || null;
  const minutesLeft = Math.ceil((PRODUCTION_SCAN_UNDO_MS - (now - (outcome.at || 0))) / 60_000);

  return (
    <section role="status" aria-live="polite" className={`rounded-3xl border-2 p-5 shadow-sm ${style.box}`}>
      <div className="flex items-start gap-3">
        <Icon size={30} className="shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-black uppercase opacity-70">{style.label}</p>
          <p className="text-2xl font-black">{outcome.title}</p>
          <p className="mt-1 text-sm font-bold opacity-80">{outcome.detail}</p>
        </div>
      </div>
      {result && (
        <div className="mt-4 rounded-2xl bg-white/80 p-4 text-slate-800">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-lg font-black">{result.order.code}</p>
            <p className="text-sm font-black">{formatScanQty(result.order.pieceQty)} ຜືນ</p>
          </div>
          {result.order.teamName && <p className="text-sm text-slate-500">{result.order.teamName}</p>}
          <ul className="mt-3 space-y-2">
            {PRODUCTION_SCAN_STAGES.map(stage => {
              const owner = outcome.voided && result.recorded.includes(stage) ? undefined : result.owners.find(item => item.stage === stage);
              return (
                <li key={stage} className="flex items-center justify-between gap-2 text-sm">
                  <span className={`rounded-md px-2 py-0.5 text-xs font-black ${STAGE_CHIP[stage]}`}>{PRODUCTION_SCAN_STAGE_LABELS[stage]}</span>
                  {owner
                    ? <span className="font-bold">{owner.workerName} <span className="text-emerald-700">({formatScanQty(owner.creditQty)})</span></span>
                    : <span className="font-bold text-slate-400">ຍັງບໍ່ມີຄົນຮັບ</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {batchId && canUndo && minutesLeft > 0 && (
        <button type="button" onClick={() => onUndo(batchId)} className="mt-4 inline-flex items-center gap-2 rounded-xl border border-current/30 bg-white px-4 py-2 text-sm font-black">
          <Undo2 size={16} /> ຍົກເລີກ (ເຫຼືອ {minutesLeft} ນາທີ)
        </button>
      )}
    </section>
  );
}
