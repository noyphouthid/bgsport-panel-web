import { AmountInput, controlClass, Field, primaryClass, secondaryClass, Segmented } from "../../personnel/_components/ui";
import { Modal } from "../../profit-split/_components/shared";
import { EXPENSE_CATEGORY_PRESETS, INCOME_CATEGORY_PRESETS, type FormState } from "./_ledger";

export function EntryDialog({ form, onChange, editing, saving, onSubmit, onClose }: {
  form: FormState;
  onChange: (form: FormState) => void;
  editing: boolean;
  saving: boolean;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const set = (patch: Partial<FormState>) => onChange({ ...form, ...patch });
  const presets = form.entryType === "income" ? INCOME_CATEGORY_PRESETS : EXPENSE_CATEGORY_PRESETS;

  return (
    <Modal wide title={editing ? "ແກ້ໄຂລາຍການ" : "ເພີ່ມລາຍການ"} labelId="entry-dialog-title" onClose={onClose}>
      <form noValidate onSubmit={(event) => { event.preventDefault(); onSubmit(); }} className="grid gap-4 text-slate-900 sm:grid-cols-2">
        <Segmented label="ປະເພດ" required value={form.entryType} options={[{ value: "expense", label: "ລາຍຈ່າຍ" }, { value: "income", label: "ລາຍຮັບ" }]} onChange={(entryType) => set({ entryType })} />
        <Field label="ວັນທີ-ເວລາ" required><input type="datetime-local" value={form.entryDate} onChange={(event) => set({ entryDate: event.target.value })} className={controlClass} /></Field>
        <div className="sm:col-span-2">
          <Field label="ໝວດໝູ່" required><input value={form.category} onChange={(event) => set({ category: event.target.value })} placeholder="ເລືອກຂ້າງລຸ່ມ ຫຼື ພິມເອງ" className={controlClass} /></Field>
          <div className="mt-2 flex flex-wrap gap-2">
            {presets.map((category) => (
              <button key={category} type="button" aria-pressed={form.category === category} onClick={() => set({ category })}
                className={`rounded-full border px-3 py-1.5 text-xs font-bold ${form.category === category ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>{category}</button>
            ))}
          </div>
        </div>
        <div className="sm:col-span-2">
          <Field label="ຫົວຂໍ້ລາຍການ" required><input value={form.title} onChange={(event) => set({ title: event.target.value })} placeholder="ເຊັ່ນ ຄ່າໄຟເດືອນ 12" className={controlClass} /></Field>
        </div>
        <Field label="ຈຳນວນເງິນ (ກີບ)" required><AmountInput value={Number(form.amount) || 0} onChange={(amount) => set({ amount: amount ? String(amount) : "" })} /></Field>
        <Field label="ຊ່ອງທາງຈ່າຍ/ຮັບ">
          <select value={form.paymentMethod} onChange={(event) => set({ paymentMethod: event.target.value as FormState["paymentMethod"] })} className={controlClass}>
            <option value="cash">ເງິນສົດ</option><option value="transfer">ໂອນ</option><option value="other">ອື່ນໆ</option>
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label="ເລກອ້າງອີງ"><input value={form.referenceCode} onChange={(event) => set({ referenceCode: event.target.value })} placeholder="ເລກບິນ ຫຼື ເລກໂອນ" className={controlClass} /></Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="ໝາຍເຫດ"><textarea rows={3} value={form.note} onChange={(event) => set({ note: event.target.value })} className={controlClass} /></Field>
        </div>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" onClick={onClose} disabled={saving} className={secondaryClass}>ຍົກເລີກ</button>
          <button type="submit" disabled={saving} className={primaryClass}>{saving ? "ກຳລັງບັນທຶກ..." : "ບັນທຶກ"}</button>
        </div>
      </form>
    </Modal>
  );
}
