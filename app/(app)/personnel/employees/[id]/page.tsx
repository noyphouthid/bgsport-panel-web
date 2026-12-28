"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { FileText, Plus, Save, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import {
  BANKS, BENEFIT_KIND_LABELS, DOCUMENT_TYPE_LABELS, EMPLOYEE_FILE_MAX_BYTES, EMPLOYEE_FILE_TYPES, nextEmployeeCode, PAY_METHOD_LABELS, validateEmployee,
  type Benefit, type Department, type DocumentType, type Employee, type EmployeeFields, type PayMethod,
} from "@/lib/personnel";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-changes-guard";
import { ActiveToggle, AmountInput, Card, controlClass, errorText, Field, FormGrid, LoadState, PageHeader, primaryClass, requestJson, secondaryClass, Segmented, sendJson, Tag, useLoad } from "../../_components/ui";

type Data = { employees: Employee[]; departments: Department[]; benefits: Benefit[] };
type TextKey = { [K in keyof EmployeeFields]: EmployeeFields[K] extends string | null ? K : never }[keyof EmployeeFields];
type BenefitRow = { key: string; benefit_id: string; amount: number };

const EMPTY: EmployeeFields = {
  employee_code: "", full_name: "", birth_date: null, phone: null, email: null, document_type: "id_card", document_number: null, address: null, note: null,
  department_id: null, job_title: null, start_date: null, end_date: null, base_salary: 0, overtime_rate: 0, pay_method: "transfer",
  bank_name: "BCEL", bank_account_name: null, bank_account_number: null, is_active: true,
};
const options = <T extends string>(labels: Record<T, string>) => (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

export default function EmployeePage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === "new";
  const { data, error, loading, reload } = useLoad<Data>("/api/personnel/employees");
  const employee = data?.employees.find((row) => row.id === id);
  const missing = data && !isNew && !employee ? "ບໍ່ພົບພະນັກງານນີ້" : undefined;
  return (
    <div className="space-y-5 text-[var(--theme-foreground)]">
      <PageHeader title={isNew ? "ພະນັກງານໃໝ່" : "ແກ້ໄຂພະນັກງານ"} note="ຂໍ້ມູນຫຼັກ ບໍ່ປ່ຽນຕາມການແກ້ໄຂໃບຈ່າຍແຕ່ລະເດືອນ" back="/personnel/employees" />
      <LoadState loading={loading} error={error ?? missing} onRetry={reload} />
      {data && !missing && <EmployeeForm key={id} data={data} employee={employee} />}
    </div>
  );
}

function EmployeeForm({ data, employee }: { data: Data; employee?: Employee }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const { markClean, setDirty } = useUnsavedChangesGuard({ scopeRef: formRef });
  const [draft, setDraft] = useState<EmployeeFields>(() => employee ?? { ...EMPTY, employee_code: nextEmployeeCode(data.employees.map((row) => row.employee_code)) });
  const [benefits, setBenefits] = useState<BenefitRow[]>(() => (employee?.benefits ?? []).map((row) => ({ ...row, key: row.benefit_id })));
  const [files, setFiles] = useState(employee?.files ?? []);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  // Set once a new employee is stored, so retrying a failed upload cannot add them twice.
  const [savedId, setSavedId] = useState(employee?.id);
  const [saving, setSaving] = useState(false);

  const patch = (fields: Partial<EmployeeFields>) => { setDraft((current) => ({ ...current, ...fields })); setDirty(true); };
  const patchBenefit = (key: string, fields: Partial<BenefitRow>) => { setBenefits((rows) => rows.map((row) => (row.key === key ? { ...row, ...fields } : row))); setDirty(true); };
  const input = (key: TextKey, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input value={draft[key] ?? ""} onChange={(event) => patch({ [key]: event.target.value })} className={controlClass} {...props} />
  );

  function addFiles(list: FileList | null) {
    const picked = [...(list ?? [])];
    const bad = picked.find((file) => !Object.hasOwn(EMPLOYEE_FILE_TYPES, file.type) || file.size > EMPLOYEE_FILE_MAX_BYTES);
    if (bad) { toast.error(`${bad.name}: ຮອງຮັບ JPG, PNG, WEBP, PDF ບໍ່ເກີນ 4 MB`); return; }
    setNewFiles((current) => [...current, ...picked]);
  }

  async function openFile(id: string) {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const { url } = await requestJson<{ url: string }>(`/api/personnel/employee-files?id=${id}`);
      if (tab) tab.location.href = url;
    } catch (err) {
      tab?.close();
      toast.error(errorText(err));
    }
  }

  async function removeFile(id: string, name: string) {
    if (!window.confirm(`ລຶບເອກະສານ ${name}?`)) return;
    try {
      await requestJson(`/api/personnel/employee-files?id=${id}`, { method: "DELETE" });
      setFiles((current) => current.filter((file) => file.id !== id));
    } catch (err) { toast.error(errorText(err)); }
  }

  async function save() {
    if (saving) return;
    const payload = { ...draft, benefits: benefits.map(({ benefit_id, amount }) => ({ benefit_id, amount })) };
    const checked = validateEmployee(payload);
    if ("error" in checked) { toast.error(checked.error); return; }
    setSaving(true);
    try {
      const { id } = await sendJson<{ id: string }>("/api/personnel/employees", savedId ? "PATCH" : "POST", { ...payload, id: savedId });
      setSavedId(id);
      for (const file of newFiles) {
        const form = new FormData();
        form.set("employeeId", id);
        form.set("file", file);
        const stored = await requestJson<{ file: Employee["files"][number] }>("/api/personnel/employee-files", { method: "POST", body: form });
        setFiles((current) => [...current, stored.file]);
        setNewFiles((current) => current.filter((item) => item !== file));
      }
      markClean();
      toast.success("ບັນທຶກພະນັກງານແລ້ວ");
      router.push("/personnel/employees");
    } catch (err) {
      toast.error(errorText(err));
      setSaving(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <fieldset disabled={saving} className="space-y-5">
        <Card title="ຂໍ້ມູນພະນັກງານ">
          <FormGrid>
            <Field label="ລະຫັດ" required>{input("employee_code", { maxLength: 40 })}</Field>
            <Field label="ຊື່ ແລະ ນາມສະກຸນ" required>{input("full_name", { maxLength: 200, placeholder: "ພິມຊື່" })}</Field>
            <Field label="ວັນເດືອນປີເກີດ">{input("birth_date", { type: "date" })}</Field>
            <Field label="ໂທລະສັບ" required>{input("phone", { type: "tel", maxLength: 40, placeholder: "ພິມເບີໂທ" })}</Field>
            <Segmented<DocumentType> label="ປະເພດເອກະສານ" value={draft.document_type} options={options(DOCUMENT_TYPE_LABELS)} onChange={(document_type) => patch({ document_type })} />
            <Field label={`ເລກທີ ${draft.document_type ? DOCUMENT_TYPE_LABELS[draft.document_type] : "ເອກະສານ"}`}>{input("document_number", { maxLength: 80, placeholder: "ພິມເລກທີ" })}</Field>
            <Field label="ອີເມລ">{input("email", { type: "email", maxLength: 200, placeholder: "ຖ້າມີ" })}</Field>
            <Field label="ທີ່ຢູ່"><textarea rows={2} maxLength={1000} value={draft.address ?? ""} onChange={(event) => patch({ address: event.target.value })} className={controlClass} /></Field>
            <Field label="ໝາຍເຫດ"><textarea rows={2} maxLength={1000} value={draft.note ?? ""} onChange={(event) => patch({ note: event.target.value })} className={controlClass} /></Field>
          </FormGrid>
          <div className="mt-4 space-y-2">
            <Field label="ເອກະສານຕິດຄັດ (JPG, PNG, WEBP, PDF ບໍ່ເກີນ 4 MB)">
              <input type="file" multiple accept={Object.keys(EMPLOYEE_FILE_TYPES).join(",")} onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} className={controlClass} />
            </Field>
            {files.map((file) => (
              <div key={file.id} className="flex items-center gap-2 text-sm">
                <button type="button" onClick={() => void openFile(file.id)} className="inline-flex min-w-0 items-center gap-2 font-semibold text-emerald-700 hover:underline"><FileText size={16} className="shrink-0" /><span className="truncate">{file.file_name}</span></button>
                <button type="button" aria-label={`ລຶບ ${file.file_name}`} onClick={() => void removeFile(file.id, file.file_name)} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 size={16} /></button>
              </div>
            ))}
            {newFiles.map((file, index) => (
              <div key={`${file.name}-${index}`} className="flex items-center gap-2 text-sm">
                <span className="truncate">{file.name}</span><Tag tone="amber">ຈະອັບໂຫຼດເມື່ອບັນທຶກ</Tag>
                <button type="button" aria-label={`ເອົາ ${file.name} ອອກ`} onClick={() => setNewFiles((current) => current.filter((item) => item !== file))} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        </Card>

        <Card title="ຂໍ້ມູນການຈ້າງງານ">
          <FormGrid>
            <Field label="ວັນທີເຂົ້າເຮັດວຽກ" required>{input("start_date", { type: "date" })}</Field>
            <Field label="ວັນທີເຊົາເຮັດວຽກ">{input("end_date", { type: "date" })}</Field>
            <Field label="ພະແນກ" required>
              <select value={draft.department_id ?? ""} onChange={(event) => patch({ department_id: event.target.value || null })} className={controlClass}>
                <option value="">ເລືອກພະແນກ</option>
                {data.departments.filter((row) => row.is_active || row.id === employee?.department_id).map((row) => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}
              </select>
            </Field>
            <Field label="ໜ້າທີ່ວຽກ">{input("job_title", { maxLength: 120, placeholder: "ເຊັ່ນ ກຣາຟິກ" })}</Field>
            <Field label="ເງິນເດືອນພື້ນຖານ (ກີບ)" required><AmountInput value={draft.base_salary} onChange={(base_salary) => patch({ base_salary })} /></Field>
            <Field label="OT / ຊົ່ວໂມງ (ກີບ)"><AmountInput value={draft.overtime_rate} onChange={(overtime_rate) => patch({ overtime_rate })} /></Field>
            <ActiveToggle value={draft.is_active} onChange={(is_active) => patch({ is_active })} />
          </FormGrid>
          <div className="mt-5 space-y-2">
            <h3 className="text-sm font-semibold">ຜົນປະໂຫຍດປະຈຳເດືອນ</h3>
            {benefits.map((row) => (
              <div key={row.key} className="flex flex-wrap items-center gap-2">
                <select aria-label="ຜົນປະໂຫຍດ" value={row.benefit_id} onChange={(event) => patchBenefit(row.key, { benefit_id: event.target.value })} className={`${controlClass} sm:!w-72`}>
                  <option value="">ເລືອກຜົນປະໂຫຍດ</option>
                  {data.benefits.filter((item) => item.id === row.benefit_id || (item.is_active && !benefits.some((other) => other.benefit_id === item.id)))
                    .map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name} ({BENEFIT_KIND_LABELS[item.kind]})</option>)}
                </select>
                <div className="min-w-0 flex-1 sm:max-w-48"><AmountInput label="ຈຳນວນ (ກີບ)" value={row.amount} onChange={(amount) => patchBenefit(row.key, { amount })} /></div>
                <button type="button" aria-label="ລຶບຜົນປະໂຫຍດ" onClick={() => { setBenefits((rows) => rows.filter((item) => item.key !== row.key)); setDirty(true); }} className="rounded-lg p-3 text-rose-600 hover:bg-rose-50"><Trash2 size={16} /></button>
              </div>
            ))}
            <button type="button" onClick={() => { setBenefits((rows) => [...rows, { key: crypto.randomUUID(), benefit_id: "", amount: 0 }]); setDirty(true); }} className={secondaryClass}><Plus size={16} />ເພີ່ມຜົນປະໂຫຍດ</button>
          </div>
        </Card>

        <Card title="ການຮັບເງິນ">
          <FormGrid>
            <Segmented<PayMethod> label="ວິທີຈ່າຍ" required value={draft.pay_method} options={options(PAY_METHOD_LABELS)} onChange={(pay_method) => patch({ pay_method })} />
            {draft.pay_method === "transfer" && <>
              <Field label="ທະນາຄານ">{input("bank_name", { list: "personnel-banks", maxLength: 80 })}</Field>
              <Field label="ຊື່ບັນຊີ">{input("bank_account_name", { maxLength: 120, placeholder: "ພິມຊື່ບັນຊີ" })}</Field>
              <Field label="ເລກບັນຊີ">{input("bank_account_number", { maxLength: 60, inputMode: "numeric", placeholder: "ພິມເລກບັນຊີ" })}</Field>
            </>}
          </FormGrid>
          <datalist id="personnel-banks">{BANKS.map((bank) => <option key={bank} value={bank} />)}</datalist>
        </Card>

        <Card title="ອາກອນ ແລະ ປະກັນສັງຄົມ" right={<Tag tone="amber">ຍັງບໍ່ເປີດໃຊ້ · ລໍຖ້າຂຶ້ນທະບຽນຮ້ານ</Tag>}>
          <FormGrid>{["PTIN", "ເລກປະກັນສັງຄົມ", "ວົງເງິນປະກັນສັງຄົມ"].map((label) => <Field key={label} label={label}><input disabled className={controlClass} /></Field>)}</FormGrid>
        </Card>

        <div className="flex flex-wrap justify-end gap-2">
          <Link href="/personnel/employees" className={secondaryClass}>ຍົກເລີກ</Link>
          <button type="submit" className={primaryClass}><Save size={16} />{saving ? "ກຳລັງບັນທຶກ…" : "ບັນທຶກ"}</button>
        </div>
      </fieldset>
    </form>
  );
}
