// Shared by the approval queue and its history page.
import { authenticatedFetch } from "@/lib/authenticated-fetch";
import type { AppRole } from "@/lib/access-control";
import type { ShipmentDeliveryRequestRow, ShipmentDeliveryStatus } from "@/lib/shipment-delivery-requests";
import type { TransportNoteRow } from "@/lib/transport-notes";

export type UserRow = {
  id: string;
  auth_user_id: string | null;
  full_name: string;
  role: AppRole;
  is_active?: boolean;
};

export type OrderRow = {
  id: string;
  order_code: string;
  factory_bill_code: string | null;
  status: "in_progress" | "completed";
  shipment_status: "pending" | "shipped";
  shipment_completed_at: string | null;
  production_completed_at: string | null;
  balance: number;
  customer_paid_full_at: string | null;
};

export type TransportNoteApprovalRow = Pick<
  TransportNoteRow,
  "id" | "delivery_request_id" | "transport_deposited_at" | "transport_deposited_by" | "transport_deposit_receipt_id"
>;

export type ShipmentApprovalsApiPayload = {
  ok?: boolean;
  error?: string;
  message?: string;
  viewerRole?: AppRole | null;
  viewerUserId?: string | null;
  rows?: ShipmentDeliveryRequestRow[];
  ordersById?: Record<string, OrderRow>;
  usersById?: Record<string, UserRow>;
  transportNotesByRequestId?: Record<string, TransportNoteApprovalRow>;
};

export function formatDateTime(value: string | null) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatMoney(value: number | null | undefined) {
  return (Number(value) || 0).toLocaleString();
}

export function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = String((error as { message?: unknown }).message || "").trim();
    if (message) return message;
  }
  const raw = String(error ?? "").trim();
  return raw && raw !== "[object Object]" ? raw : fallback;
}

export async function fetchShipmentApprovalsViaApi(status: ShipmentDeliveryStatus | "all", signal: AbortSignal) {
  const response = await authenticatedFetch(`/api/shipments/approvals?status=${encodeURIComponent(status)}`, { signal });

  const payload = (await response.json().catch(() => ({}))) as ShipmentApprovalsApiPayload;
  if (!response.ok) {
    throw new Error(payload.message || payload.error || "load_shipment_approvals_failed");
  }

  return payload;
}
