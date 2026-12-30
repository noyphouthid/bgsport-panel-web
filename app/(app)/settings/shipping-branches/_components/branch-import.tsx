"use client";
import { useRef, useState } from "react";
import { Download, Upload, X } from "lucide-react";
import toast from "react-hot-toast";
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import { IMPORT_HEADERS, readBranchSheet, type ImportRow, type ImportStatus, type PlannedRow } from "@/lib/branch-import";
import { LAOS_DISTRICTS } from "@/lib/laos-districts";
import { LAOS_PROVINCES } from "@/lib/laos-provinces";
import type { Carrier } from "@/lib/transport-branches";

const control = "mt-1 w-full rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)] px-3 py-2.5 text-sm disabled:opacity-50";
const STATUS: Record<ImportStatus, { label: string; className: string }> = {
  error: { label: "ຜິດພາດ", className: "text-rose-600" },
  new: { label: "ເພີ່ມໃໝ່", className: "text-emerald-700" },
  update: { label: "ອັບເດດ", className: "text-sky-700" },
  same: { label: "ຄືເກົ່າ", className: "text-[var(--theme-muted)]" },
  exists: { label: "ມີແລ້ວ", className: "text-[var(--theme-muted)]" },
};
const ORDER = Object.keys(STATUS) as ImportStatus[];
const SHOWN = 200;
const TEXT_ROWS = 1000;

async function downloadTemplate() {
  const XLSX = await import("xlsx");
  const headers = Object.values(IMPORT_HEADERS);
  const widths = [{ wch: 36 }, { wch: 18 }, { wch: 22 }, { wch: 18 }, { wch: 22 }];
  const data = XLSX.utils.aoa_to_sheet([headers]);
  // Text cells keep the leading zeros of branch codes.
  for (let row = 1; row <= TEXT_ROWS; row++) data[XLSX.utils.encode_cell({ r: row, c: 1 })] = { t: "s", v: "", z: "@" };
  data["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: TEXT_ROWS, c: headers.length - 1 } });
  data["!cols"] = widths;
  const example = XLSX.utils.aoa_to_sheet([
    headers,
    ["ສາຂາ ວົງສຳພັນ", "FCS-DP-0088", "ອັດຕະປື", "ພູວົງ", "ວົງສຳພັນ"],
    ["ສາຂາ ດົງໂດກ", "", "ນະຄອນຫຼວງວຽງຈັນ", "ໄຊທານີ", "ດົງໂດກ"],
    [],
    ["ວິທີໃຊ້"],
    ["1. ປ້ອນຂໍ້ມູນໃນແຜ່ນ \"ສາຂາ\" ເທົ່ານັ້ນ, ໜຶ່ງແຖວຕໍ່ໜຶ່ງສາຂາ"],
    ["2. ຕ້ອງມີ: ຊື່ສາຂາ, ແຂວງ, ເມືອງ. ລະຫັດສາຂາ ແລະບ້ານ ປະວ່າງໄດ້"],
    ["3. ຊື່ແຂວງ ແລະເມືອງ ໃຫ້ກັອບຈາກແຜ່ນ \"ແຂວງ-ເມືອງ\""],
    ["4. ໜຶ່ງໄຟລ໌ຕໍ່ໜຶ່ງຂົນສົ່ງ. ເລືອກຂົນສົ່ງໃນໜ້ານຳເຂົ້າ"],
  ]);
  example["!cols"] = widths;
  const provinces = new Map<string, string>(LAOS_PROVINCES.map((item) => [item.id, item.name]));
  const places = XLSX.utils.aoa_to_sheet([[IMPORT_HEADERS.province, IMPORT_HEADERS.district], ...LAOS_DISTRICTS.map((item) => [provinces.get(item.provinceId), item.name])]);
  places["!cols"] = [{ wch: 24 }, { wch: 24 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, data, "ສາຂາ");
  XLSX.utils.book_append_sheet(book, example, "ຕົວຢ່າງ");
  XLSX.utils.book_append_sheet(book, places, "ແຂວງ-ເມືອງ");
  XLSX.writeFile(book, "branch-import-template.xlsx");
}

async function readFile(file: File) {
  const XLSX = await import("xlsx");
  // CSV files are read as UTF-8, or Lao text is garbled.
  const book = XLSX.read(await file.arrayBuffer(), { type: "array", codepage: 65001 });
  const sheet = book.Sheets[book.SheetNames[0]];
  // Blank rows stay so that line numbers match Excel.
  return readBranchSheet(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, range: 0, raw: false, defval: "", blankrows: true }));
}

export function BranchImport({ carriers, onImported, onClose }: { carriers: Carrier[]; onImported: () => Promise<void>; onClose: () => void }) {
  const [provider, setProvider] = useState("");
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [preview, setPreview] = useState<PlannedRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement | null>(null);
  const reset = () => { setRows([]); setPreview(null); setFileName(""); setError(""); };

  async function send(nextRows: ImportRow[], commit: boolean) {
    const response = await authenticatedFetch("/api/shipping-branches/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, rows: nextRows, commit }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "ນຳເຂົ້າບໍ່ສຳເລັດ");
    return data as { rows: PlannedRow[]; saved: number };
  }
  async function run(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); } catch (cause) { setError(cause instanceof Error ? cause.message : "ນຳເຂົ້າບໍ່ສຳເລັດ"); } finally { setBusy(false); }
  }
  const choose = (file: File) => run(async () => {
    reset(); setFileName(file.name);
    const result = await readFile(file).catch(() => ({ error: "ເປີດໄຟລ໌ບໍ່ໄດ້ ກະລຸນາໃຊ້ໄຟລ໌ Excel ຫຼື CSV" }));
    if ("error" in result) throw new Error(result.error);
    setPreview((await send(result.rows, false)).rows);
    setRows(result.rows);
  });
  const commit = () => run(async () => {
    const { saved } = await send(rows, true);
    toast.success(`ນຳເຂົ້າ ${saved.toLocaleString()} ສາຂາແລ້ວ`);
    reset();
    await onImported();
  });

  const count = (status: ImportStatus) => preview?.filter((row) => row.status === status).length ?? 0;
  const ready = count("new") + count("update");
  // Problems first, so they are seen without scrolling.
  const shown = [...(preview ?? [])].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.line - b.line).slice(0, SHOWN);

  return <section aria-label="ນຳເຂົ້າສາຂາ" className="rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-bold">ນຳເຂົ້າສາຂາຈາກ Excel</h2>
      <button type="button" aria-label="ປິດ" disabled={busy} onClick={onClose} className="rounded-xl border p-2 disabled:opacity-40"><X size={16}/></button>
    </div>
    <div className="mt-4 grid items-end gap-3 sm:grid-cols-3">
      <button type="button" onClick={() => void downloadTemplate().catch(() => toast.error("ດາວໂຫຼດ Template ບໍ່ສຳເລັດ"))} className="inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold"><Download size={16}/>ດາວໂຫຼດ Template</button>
      <div><label htmlFor="import-carrier" className="text-sm font-bold">ຂົນສົ່ງ</label>
        <select id="import-carrier" value={provider} disabled={busy} onChange={(event) => { reset(); setProvider(event.target.value); }} className={control}>
          <option value="">ເລືອກຂົນສົ່ງ</option>
          {carriers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></div>
      <div>
        <input ref={input} type="file" aria-label="ໄຟລ໌ສາຂາ" accept=".xlsx,.xls,.csv" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void choose(file); }}/>
        <button type="button" disabled={!provider || busy} onClick={() => input.current?.click()} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold disabled:opacity-40"><Upload size={16}/>{busy ? "ກຳລັງກວດ…" : provider ? "ເລືອກໄຟລ໌" : "ເລືອກຂົນສົ່ງກ່ອນ"}</button>
      </div>
    </div>
    {fileName && <p className="mt-3 break-words text-sm text-[var(--theme-muted)]">{fileName}</p>}
    {error && <p role="alert" className="mt-3 rounded-xl border border-rose-300 p-3 text-sm text-rose-600">{error}</p>}
    {preview && <>
      <p role="status" className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold">{ORDER.filter(count).map((status) => <span key={status} className={STATUS[status].className}>{STATUS[status].label} {count(status).toLocaleString()}</span>)}</p>
      <div className="mt-3 max-h-96 overflow-auto rounded-xl border border-[var(--theme-border)]">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="sticky top-0 bg-[var(--theme-surface)] text-xs text-[var(--theme-muted)]"><tr>{["ແຖວ", "ສະຖານະ", ...Object.values(IMPORT_HEADERS)].map((label) => <th key={label} scope="col" className="px-3 py-2">{label}</th>)}</tr></thead>
          <tbody className="divide-y divide-[var(--theme-border)]">
            {shown.map((row) => <tr key={row.line} className="align-top">
              <td className="px-3 py-2">{row.line}</td>
              <td className="px-3 py-2"><span className={`font-bold ${STATUS[row.status].className}`}>{STATUS[row.status].label}</span>{row.message && <span className="block text-xs text-[var(--theme-muted)]">{row.message}</span>}</td>
              {[row.name, row.code, row.province, row.district, row.village].map((value, index) => <td key={index} className="px-3 py-2">{value || "-"}</td>)}
            </tr>)}
          </tbody>
        </table>
      </div>
      {preview.length > SHOWN && <p className="mt-2 text-xs text-[var(--theme-muted)]">ສະແດງ {SHOWN} ຈາກ {preview.length.toLocaleString()} ແຖວ</p>}
      <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
        {count("error") > 0 && <p className="text-sm text-rose-600">ແຖວທີ່ຜິດພາດຈະບໍ່ຖືກນຳເຂົ້າ</p>}
        <button type="button" disabled={busy} onClick={reset} className="rounded-xl border px-4 py-2 text-sm">ຍົກເລີກ</button>
        <button type="button" disabled={busy || !ready} onClick={() => void commit()} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">ນຳເຂົ້າ {ready.toLocaleString()} ສາຂາ</button>
      </div>
    </>}
  </section>;
}
