import { NextRequest, NextResponse } from "next/server";
import { canAccessPath } from "@/lib/access-control";
import { getActorFromAuthHeader, type AdminActor } from "@/lib/admin-api-auth";
import { normalizeFactoryBarcode } from "@/lib/factory-receipt-barcode";
import { PRODUCTION_SCAN_PATH, PRODUCTION_SCAN_STAGES, type ProductionScanMode } from "@/lib/production-scan";
import { isProductionRole, normalizeRole } from "@/lib/role-groups";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { UserPermissionSettings } from "@/lib/user-permissions";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CREDIT_SELECT = "id,scan_batch_id,factory_deposit_order_id,order_code,stage,worker_user_id,piece_qty,credit_qty,scanned_at,scanned_by_user_id,voided_at,voided_by_user_id,void_reason";
const PAGE_SIZE = 1000;

type Client = NonNullable<ReturnType<typeof getSupabaseAdmin>>;

// Same rule as the page: role base access plus the per-user permission override.
async function authorize(req: NextRequest, client: Client): Promise<AdminActor | null> {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"));
  if (!actor) return null;
  const { data, error } = await client.from("users").select("permission_settings").eq("id", actor.profileId).single();
  if (error) return null;
  return canAccessPath(PRODUCTION_SCAN_PATH, actor.role, data?.permission_settings as UserPermissionSettings | null) ? actor : null;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : (error as { message?: string })?.message || "production_scan_failed";
}

// Month boundaries in Laos time (UTC+7, no daylight saving).
function monthRange(year: number, month: number) {
  const start = new Date(Date.UTC(year, month - 1, 1, -7));
  const end = new Date(Date.UTC(year, month, 1, -7));
  return { start: start.toISOString(), end: end.toISOString() };
}

export async function GET(req: NextRequest) {
  const client = getSupabaseAdmin();
  if (!client) return NextResponse.json({ error: "missing_server_env" }, { status: 500 });
  const actor = await authorize(req, client);
  if (!actor) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const year = Number(req.nextUrl.searchParams.get("year"));
  const month = Number(req.nextUrl.searchParams.get("month"));
  if (!Number.isInteger(year) || year < 2020 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: "invalid_period" }, { status: 400 });
  }
  const { start, end } = monthRange(year, month);

  try {
    const usersResult = await client.from("users").select("id,full_name,role,is_active").order("full_name");
    if (usersResult.error) throw usersResult.error;

    const credits: Record<string, unknown>[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await client.from("production_scan_credits").select(CREDIT_SELECT)
        .gte("scanned_at", start).lt("scanned_at", end)
        .order("scanned_at", { ascending: false }).order("stage")
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw error;
      credits.push(...(data ?? []));
      if (!data || data.length < PAGE_SIZE) break;
    }

    // Team names for the listed orders, fetched in batches of 100 ids.
    const orderIds = Array.from(new Set(credits.map(row => String(row.factory_deposit_order_id))));
    const orders: Record<string, unknown>[] = [];
    for (let index = 0; index < orderIds.length; index += 100) {
      const { data, error } = await client.from("factory_deposit_orders").select("id,team_name,customer_name")
        .in("id", orderIds.slice(index, index + 100));
      if (error) throw error;
      orders.push(...(data ?? []));
    }

    const users = usersResult.data ?? [];
    return NextResponse.json({
      ok: true,
      credits,
      orders,
      workers: users.filter(user => user.is_active && isProductionRole(user.role)).map(user => ({ id: user.id, fullName: user.full_name })),
      // Anyone from another team who can be added as a helper on busy days (agents are outside partners).
      staff: users.filter(user => user.is_active && normalizeRole(user.role) !== "agent").map(user => ({ id: user.id, fullName: user.full_name, role: user.role })),
      userNames: Object.fromEntries(users.map(user => [user.id, user.full_name])),
      profile: { id: actor.profileId, canManage: actor.role === "superadmin" || actor.role === "manager" },
    });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const client = getSupabaseAdmin();
  if (!client) return NextResponse.json({ error: "missing_server_env" }, { status: 500 });
  const actor = await authorize(req, client);
  if (!actor) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const code = normalizeFactoryBarcode(String(body.code ?? ""));
  const workerId = String(body.workerId ?? "");
  const mode = body.mode as ProductionScanMode;
  if (!code) return NextResponse.json({ error: "invalid_code" }, { status: 400 });
  if (!UUID_PATTERN.test(workerId)) return NextResponse.json({ error: "invalid_worker" }, { status: 400 });
  if (mode !== "both" && !PRODUCTION_SCAN_STAGES.includes(mode)) return NextResponse.json({ error: "invalid_stage" }, { status: 400 });

  const { data, error } = await client.rpc("record_production_scan", {
    p_order_code: code,
    p_worker_user_id: workerId,
    p_stages: mode === "both" ? PRODUCTION_SCAN_STAGES : [mode],
    p_actor_user_id: actor.profileId,
  });
  if (error) {
    const status = error.message === "forbidden" ? 403 : error.message.startsWith("order_") ? 404 : 400;
    return NextResponse.json({ error: error.message, code }, { status });
  }
  return NextResponse.json({ ok: true, code, result: data });
}

export async function PATCH(req: NextRequest) {
  const client = getSupabaseAdmin();
  if (!client) return NextResponse.json({ error: "missing_server_env" }, { status: 500 });
  const actor = await authorize(req, client);
  if (!actor) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const batchId = String(body.batchId ?? "");
  if (body.action !== "void") return NextResponse.json({ error: "unsupported_action" }, { status: 400 });
  if (!UUID_PATTERN.test(batchId)) return NextResponse.json({ error: "scan_not_found" }, { status: 400 });

  const { data, error } = await client.rpc("void_production_scan", {
    p_scan_batch_id: batchId,
    p_actor_user_id: actor.profileId,
    p_reason: typeof body.reason === "string" ? body.reason : "",
  });
  if (error) return NextResponse.json({ error: error.message }, { status: error.message === "forbidden" || error.message === "void_window_closed" ? 403 : 400 });
  return NextResponse.json({ ok: true, voided: data });
}
