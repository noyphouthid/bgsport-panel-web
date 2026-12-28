"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Save } from "lucide-react";
import toast from "react-hot-toast";
import { BENEFIT_KIND_LABELS, validateBenefit, validateDepartment, type Benefit, type Department } from "@/lib/personnel";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-changes-guard";
import { ActiveToggle, cardClass, controlClass, errorText, Field, FormGrid, LoadState, PageHeader, primaryClass, secondaryClass, Segmented, sendJson, useLoad } from "./ui";

type Row = Department & Partial<Pick<Benefit, "kind" | "is_taxable">>;
type Kind = "departments" | "benefits";

const TEXT = {
  departments: { create: "ພະແນກໃໝ່", edit: "ແກ້ໄຂພະແນກ", note: "ໃຊ້ໃຫ້ພະນັກງານ ແລະ ໃບຈ່າຍເລືອກ", code: "ເຊັ່ນ PT", name: "ພິມຊື່ພະແນກ" },
  benefits: { create: "ຜົນປະໂຫຍດໃໝ່", edit: "ແກ້ໄຂຜົນປະໂຫຍດ", note: "ເລືອກວ່າຈະເພີ່ມ ຫຼື ຫັກຈາກເງິນເດືອນ", code: "ເຊັ່ນ BO", name: "ພິມຊື່ຜົນປະໂຫຍດ" },
};

/** The add/edit page of departments and benefits; the id "new" adds one. */
export function CodeNamePage({ kind }: { kind: Kind }) {
  const { id } = useParams<{ id: string }>();
  const isNew = id === "new";
  const { data, error, loading, reload } = useLoad<Record<Kind, Row[]>>(`/api/personnel/${kind}`);
  const row = data?.[kind].find((item) => item.id === id);
  const missing = data && !isNew && !row ? "ບໍ່ພົບຂໍ້ມູນນີ້" : undefined;
  return (
    <div className="space-y-5 text-[var(--theme-foreground)]">
      <PageHeader title={isNew ? TEXT[kind].create : TEXT[kind].edit} note={TEXT[kind].note} back={`/personnel/${kind}`} />
      <LoadState loading={loading} error={error ?? missing} onRetry={reload} />
      {data && !missing && <CodeNameForm key={id} kind={kind} row={row} />}
    </div>
  );
}

function CodeNameForm({ kind, row }: { kind: Kind; row?: Row }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const { markClean, setDirty } = useUnsavedChangesGuard({ scopeRef: formRef });
  const [draft, setDraft] = useState<Omit<Row, "id">>(row ?? { code: "", name: "", is_active: true, kind: "add", is_taxable: true });
  const [saving, setSaving] = useState(false);
  const patch = (fields: Partial<Row>) => { setDraft((current) => ({ ...current, ...fields })); setDirty(true); };

  async function save() {
    if (saving) return;
    const checked = kind === "benefits" ? validateBenefit(draft) : validateDepartment(draft);
    if ("error" in checked) { toast.error(checked.error); return; }
    setSaving(true);
    try {
      await sendJson(`/api/personnel/${kind}`, row ? "PATCH" : "POST", { ...checked.value, id: row?.id });
      markClean();
      toast.success("ບັນທຶກແລ້ວ");
      router.push(`/personnel/${kind}`);
    } catch (err) {
      toast.error(errorText(err));
      setSaving(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={(event) => { event.preventDefault(); void save(); }} className="space-y-5">
      <fieldset disabled={saving} className={`${cardClass} p-5`}>
        <FormGrid>
          <Field label="ລະຫັດ" required><input value={draft.code} maxLength={20} placeholder={TEXT[kind].code} onChange={(event) => patch({ code: event.target.value })} className={controlClass} /></Field>
          <Field label="ຊື່" required><input value={draft.name} maxLength={120} placeholder={TEXT[kind].name} onChange={(event) => patch({ name: event.target.value })} className={controlClass} /></Field>
          {kind === "benefits" && <>
            <Segmented label="ຊະນິດ" value={draft.kind ?? "add"} options={(["add", "deduct"] as const).map((value) => ({ value, label: BENEFIT_KIND_LABELS[value] }))} onChange={(value) => patch({ kind: value })} />
            <Segmented label="ຄິດໄລ່ອາກອນ" value={draft.is_taxable ? "yes" : "no"} options={[{ value: "yes", label: "ຄິດໄລ່" }, { value: "no", label: "ບໍ່ຄິດໄລ່" }]} onChange={(value) => patch({ is_taxable: value === "yes" })} />
          </>}
          <ActiveToggle value={draft.is_active} onChange={(is_active) => patch({ is_active })} />
        </FormGrid>
      </fieldset>
      <div className="flex flex-wrap justify-end gap-2">
        <Link href={`/personnel/${kind}`} className={secondaryClass}>ຍົກເລີກ</Link>
        <button type="submit" disabled={saving} className={primaryClass}><Save size={16} />{saving ? "ກຳລັງບັນທຶກ…" : "ບັນທຶກ"}</button>
      </div>
    </form>
  );
}
