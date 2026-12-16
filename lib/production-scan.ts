// Production piece credit by scanning the order-code barcode on a production sheet.
// Rules live in supabase/migrations/20261216_production_scan_credits.sql:
// each stage earns half of the order's pieces and has one live owner.

export const PRODUCTION_SCAN_PATH = "/reports/production-scan";

export type ProductionScanStage = "pattern" | "print";
export type ProductionScanMode = "both" | ProductionScanStage;

export const PRODUCTION_SCAN_STAGES: ProductionScanStage[] = ["pattern", "print"];
export const PRODUCTION_SCAN_STAGE_LABELS: Record<ProductionScanStage, string> = {
  pattern: "ວາງ Pattern",
  print: "ວາງພ້ອມພິມ",
};
export const PRODUCTION_SCAN_UNDO_MS = 5 * 60 * 1000;

const ROLE_LABELS: Record<string, string> = {
  superadmin: "ຜູ້ດູແລລະບົບ", admin: "ແອັດມິນ", manager: "ຜູ້ຈັດການ", staff: "ພະນັກງານ",
  accountant: "ບັນຊີ", graphic: "ກຣາຟິກ", production: "ຝ່າຍຜະລິດ",
};

export function getProductionScanRoleLabel(role: string | null | undefined) {
  const key = String(role || "").trim().toLowerCase();
  if (["factory-production", "production-team"].includes(key)) return ROLE_LABELS.production;
  if (["graphics", "designer"].includes(key)) return ROLE_LABELS.graphic;
  return ROLE_LABELS[key] || key || "-";
}

export type ProductionScanCredit = {
  id: string;
  scan_batch_id: string;
  factory_deposit_order_id: string;
  order_code: string;
  stage: ProductionScanStage;
  worker_user_id: string;
  piece_qty: number;
  credit_qty: number;
  scanned_at: string;
  scanned_by_user_id: string;
  voided_at: string | null;
  voided_by_user_id: string | null;
  void_reason: string | null;
};

export type ProductionScanPayload = {
  credits: ProductionScanCredit[];
  orders: { id: string; team_name: string | null; customer_name: string | null }[];
  workers: { id: string; fullName: string }[];
  staff: { id: string; fullName: string; role: string }[];
  userNames: Record<string, string>;
  profile: { id: string; canManage: boolean };
};

export type ProductionScanRecordResult = {
  batchId: string | null;
  recorded: ProductionScanStage[];
  duplicates: ProductionScanStage[];
  conflicts: { stage: ProductionScanStage; workerName: string | null }[];
  order: { id: string; code: string; teamName: string | null; pieceQty: number };
  owners: { stage: ProductionScanStage; workerId: string; workerName: string; creditQty: number }[];
};

export const PRODUCTION_SCAN_ERROR_MESSAGES: Record<string, string> = {
  forbidden: "ບໍ່ມີສິດໃຊ້ງານໜ້ານີ້",
  invalid_code: "ລະຫັດບໍ່ຖືກຕ້ອງ ກະລຸນາສະແກນ Barcode ໃບສັ່ງຜະລິດ",
  invalid_worker: "ກະລຸນາເລືອກພະນັກງານທີ່ເປີດໃຊ້ງານ",
  invalid_stage: "ກະລຸນາເລືອກໜ້າທີ່",
  order_not_found: "ບໍ່ພົບໃບສັ່ງຜະລິດນີ້ໃນລະບົບ",
  order_cancelled: "ໃບສັ່ງຜະລິດນີ້ຖືກຍົກເລີກແລ້ວ ບໍ່ສາມາດນັບຍອດໄດ້",
  order_not_submitted: "ໃບສັ່ງຜະລິດນີ້ຍັງເປັນຮ່າງ ຍັງບໍ່ໄດ້ສົ່ງ",
  order_ambiguous: "ມີໃບສັ່ງຜະລິດລະຫັດນີ້ຫຼາຍກວ່າ 1 ໃບ ກະລຸນາແຈ້ງຫົວໜ້າ",
  scan_not_found: "ບໍ່ພົບການສະແກນນີ້ ຫຼື ຖືກຍົກເລີກແລ້ວ",
  void_window_closed: "ເກີນ 5 ນາທີແລ້ວ ກະລຸນາໃຫ້ຫົວໜ້າເປັນຜູ້ຍົກເລີກ",
  invalid_period: "ກະລຸນາເລືອກເດືອນ ແລະ ປີ",
  missing_server_env: "ລະບົບຍັງບໍ່ໄດ້ຕັ້ງຄ່າ server",
};

export function formatScanQty(value: number) {
  return (Number(value) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
}

// Calendar day in Laos time, e.g. "2026-12-16".
export function laosDateKey(value: string | number | Date) {
  return new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Vientiane" });
}

export function formatLaosTime(value: string) {
  return new Date(value).toLocaleTimeString("en-GB", { timeZone: "Asia/Vientiane", hour: "2-digit", minute: "2-digit" });
}

export function formatLaosDateTime(value: string) {
  return new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Vientiane", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export type ProductionScanWorkerTotal = {
  workerId: string;
  orderCount: number;
  patternCount: number;
  printCount: number;
  pieces: number;
};

export function summarizeProductionScanCredits(credits: ProductionScanCredit[]) {
  const totals = new Map<string, ProductionScanWorkerTotal & { orders: Set<string> }>();
  for (const credit of credits) {
    if (credit.voided_at) continue;
    const total = totals.get(credit.worker_user_id) || {
      workerId: credit.worker_user_id, orders: new Set<string>(), orderCount: 0, patternCount: 0, printCount: 0, pieces: 0,
    };
    total.orders.add(credit.factory_deposit_order_id);
    total.orderCount = total.orders.size;
    if (credit.stage === "pattern") total.patternCount += 1;
    else total.printCount += 1;
    total.pieces += Number(credit.credit_qty) || 0;
    totals.set(credit.worker_user_id, total);
  }
  return new Map<string, ProductionScanWorkerTotal>([...totals].map(([id, total]) => [id, {
    workerId: total.workerId, orderCount: total.orderCount, patternCount: total.patternCount, printCount: total.printCount, pieces: total.pieces,
  }]));
}

// One scan can record both stages; they share a batch id and are undone together.
export function groupProductionScanBatches(credits: ProductionScanCredit[]) {
  const batches = new Map<string, ProductionScanCredit[]>();
  for (const credit of credits) batches.set(credit.scan_batch_id, [...(batches.get(credit.scan_batch_id) || []), credit]);
  return [...batches.values()]
    .map(rows => rows.sort((a, b) => PRODUCTION_SCAN_STAGES.indexOf(a.stage) - PRODUCTION_SCAN_STAGES.indexOf(b.stage)))
    .sort((a, b) => b[0].scanned_at.localeCompare(a[0].scanned_at));
}

export function canUndoProductionScan(rows: ProductionScanCredit[], profile: ProductionScanPayload["profile"], now: number) {
  if (rows.some(row => row.voided_at)) return false;
  if (profile.canManage) return true;
  return rows.every(row => row.scanned_by_user_id === profile.id && now - new Date(row.scanned_at).getTime() < PRODUCTION_SCAN_UNDO_MS);
}
