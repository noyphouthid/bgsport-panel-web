export const TRANSPORT_VILLAGE_MIGRATION = "20270103_add_transport_village.sql";

type VillageClient = {
  from(table: string): { select(columns: string): { limit(count: number): PromiseLike<{ error: { code?: string; message: string } | null }> } };
};

/**
 * The village is extra information, so a bill is still saved without it when
 * the migration has not been applied. Other errors stop the save as usual.
 */
export async function hasTransportVillageStorage(client: VillageClient, includeShipmentRequest = false) {
  const results = await Promise.all([
    client.from("transport_notes").select("village,village_code").limit(0),
    ...(includeShipmentRequest ? [client.from("shipment_delivery_requests").select("transport_village,transport_village_code").limit(0)] : []),
  ]);
  for (const { error } of results) {
    if (!error) continue;
    if (error.code === "42703" || error.code === "PGRST204") return false;
    throw new Error(error.message);
  }
  return true;
}
