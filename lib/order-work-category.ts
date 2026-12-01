export const ORDER_WORK_CATEGORIES = [
  { value: "team_group", label: "ເສື້ອທີມງານ / ເສື້ອກຸ່ມ" },
  { value: "cockfighting", label: "ເສື້ອໄກ່ຕີ" },
  { value: "boat_racing", label: "ເສື້ອຊ່ວງເຮືອ" },
  { value: "automotive", label: "ເສື້ອລົດ" },
  { value: "rocket_festival", label: "ເສື້ອບຸນບັ້ງໄຟ" },
  { value: "religious", label: "ເສື້ອສາຍບຸນ" },
  { value: "sports", label: "ເສື້ອກິລາ" },
  { value: "other", label: "ອື່ນໆ" },
] as const;

export type OrderWorkCategory = string;
export const UNSPECIFIED_WORK_CATEGORY = "__UNSPECIFIED__";

// Both image galleries use the same configured, default and historical choices.
export function buildOrderWorkCategoryFilterOptions(
  rows: ReadonlyArray<{ work_category?: unknown; work_category_label?: string | null }>,
  configured: ReadonlyArray<{ code: string; label: string }> = [],
) {
  const labels = new Map(ORDER_WORK_CATEGORIES.map(item => [String(item.value), String(item.label)]));
  for (const item of configured) labels.set(item.code, item.label);
  for (const row of rows) {
    const code = normalizeOrderWorkCategory(row.work_category);
    if (code && !labels.has(code)) labels.set(code, row.work_category_label?.trim() || code);
  }
  return Array.from(labels, ([value, label]) => ({ value, label }));
}

export function normalizeOrderWorkCategory(value: unknown): OrderWorkCategory | null {
  return typeof value === "string" && /^[a-z][a-z0-9_-]{0,59}$/.test(value) ? value : null;
}

export function getOrderWorkCategoryLabel(value: unknown, options: ReadonlyArray<{ value: string; label: string }> = ORDER_WORK_CATEGORIES) {
  return options.find((category) => category.value === value)?.label ?? normalizeOrderWorkCategory(value) ?? "ຍັງບໍ່ລະບຸ";
}

export function isMissingWorkCategoryError(error: { message?: string; code?: string } | null) {
  return Boolean(error?.message?.includes("work_category") && (error.code === "42703" || error.code === "PGRST204"));
}
