export const CANCEL_DEPOSIT_PRINT_RPC = "cancel_factory_deposit_print_stage";
export const CANCEL_DEPOSIT_PRINT_MIGRATION = "20261201_cancel_deposit_print_stage.sql";

export function cancelDepositPrintError(error: { message?: string; code?: string }) {
  const message = error.message || "";
  if ((message.includes(CANCEL_DEPOSIT_PRINT_RPC) && /schema cache|does not exist|could not find/i.test(message)) || error.code === "PGRST202") {
    return `ກະລຸນາລັນ ${CANCEL_DEPOSIT_PRINT_MIGRATION} ໃນ Supabase SQL Editor`;
  }
  if (message.includes("Print status changed")) return "ສະຖານະການພິມຖືກປ່ຽນແລ້ວ. ກະລຸນາກວດສອບ ແລະ ລອງໃໝ່";
  if (error.code === "42501") return "ທ່ານບໍ່ມີສິດຍົກເລີກການພິມໃບມັດຈຳນີ້";
  return message || "ຍົກເລີກການພິມບໍ່ສຳເລັດ";
}
