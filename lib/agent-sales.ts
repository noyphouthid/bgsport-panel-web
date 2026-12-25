export const AGENT_SALES_MIGRATION = "20261109_add_sales_agents.sql";

export type AgentSalesOrder = {
  id: string;
  order_code: string;
  created_at: string;
  agent_user_id: string;
  short_qty: number;
  long_qty: number;
  free_qty: number;
  net_total: number;
  agent_commission_rate_lak: number;
};

export type AgentSalesSummary = {
  orders: number;
  paidShirts: number;
  freeShirts: number;
  salesLak: number;
  commissionLak: number;
};

export function agentSalesPeriod(year: number, month: number) {
  if (!Number.isInteger(year) || year < 2000 || year > 9998 || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error("invalid_period");
  }
  const start = `${year}-${String(month).padStart(2, "0")}-01T00:00:00+07:00`;
  const end = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
  return { start, endExclusive: `${end}-01T00:00:00+07:00` };
}

export function paidAgentShirts(order: Pick<AgentSalesOrder, "short_qty" | "long_qty">) {
  return Math.max(0, Number(order.short_qty) || 0) + Math.max(0, Number(order.long_qty) || 0);
}

export function agentOrderCommission(order: Pick<AgentSalesOrder, "short_qty" | "long_qty" | "agent_commission_rate_lak">) {
  return paidAgentShirts(order) * Math.max(0, Number(order.agent_commission_rate_lak) || 0);
}

export function summarizeAgentSales(orders: AgentSalesOrder[]): AgentSalesSummary {
  return orders.reduce<AgentSalesSummary>((sum, order) => ({
    orders: sum.orders + 1,
    paidShirts: sum.paidShirts + paidAgentShirts(order),
    freeShirts: sum.freeShirts + Math.max(0, Number(order.free_qty) || 0),
    salesLak: sum.salesLak + (Number(order.net_total) || 0),
    commissionLak: sum.commissionLak + agentOrderCommission(order),
  }), { orders: 0, paidShirts: 0, freeShirts: 0, salesLak: 0, commissionLak: 0 });
}

export function agentSalesError(message: string) {
  return /agent_user_id|agent_commission_rate_lak|source_deposit_order_id/.test(message)
    ? `ກະລຸນາລັນ ${AGENT_SALES_MIGRATION} ໃນ Supabase SQL Editor`
    : message;
}

export const AGENT_PAYOUT_MIGRATION = "20261206_agent_commission_payouts.sql";
export const AGENT_RATE_MIGRATION = "20261206_agent_commission_rates.sql";
export const MAX_AGENT_COMMISSION_RATE_LAK = 100_000_000;
export const AGENT_PAYOUT_ROLES = ["superadmin", "accountant"] as const;

// Unsettled commission for one agent, from agent_commission_balances().
export type AgentCommissionBalance = {
  agent_user_id: string;
  ready_lak: number;
  ready_orders: number;
  ready_shirts: number;
  waiting_lak: number;
  waiting_orders: number;
};

export type AgentCommissionPayout = {
  id: string;
  agent_user_id: string;
  amount_lak: number;
  order_count: number;
  paid_shirts: number;
  min_payout_lak: number;
  note: string | null;
  created_by_user_id: string;
  created_at: string;
};

// Where an order stands for payout: settled or ready to settle. "waiting" is no longer
// produced (commission is payable right away) but kept for older responses.
export type AgentOrderPayoutState = "settled" | "ready" | "waiting";

export function agentPayoutError(message: string) {
  if (/default_rate_lak|agent_commission_rate/.test(message) && /does not exist|schema cache|could not find/i.test(message)) {
    return `ກະລຸນາລັນ ${AGENT_RATE_MIGRATION} ໃນ Supabase SQL Editor`;
  }
  if (/agent_commission/.test(message) && /does not exist|schema cache|could not find/i.test(message)) {
    return `ກະລຸນາລັນ ${AGENT_PAYOUT_MIGRATION} ໃນ Supabase SQL Editor`;
  }
  if (message.includes("below_minimum")) return "ຍອດຄ່າຄອມທີ່ພ້ອມຕັດຍັງບໍ່ເຖິງຍອດຂັ້ນຕ່ຳ";
  if (message.includes("nothing_to_settle")) return "ບໍ່ມີອໍເດີທີ່ພ້ອມຕັດຍອດ";
  if (message.includes("payout_forbidden")) return "ບໍ່ມີສິດຕັດຍອດຄ່າຄອມ";
  if (message.includes("invalid_agent")) return "ບໍ່ພົບຕົວແທນ";
  if (message.includes("invalid_rate")) return "ຄ່າຄອມຕໍ່ຜືນບໍ່ຖືກຕ້ອງ";
  return message;
}
