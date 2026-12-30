import { canAccessPath } from "@/lib/access-control";
import { getActorFromAuthHeader, type AdminActor } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { normalizeUserPermissionSettings } from "@/lib/user-permissions";

/**
 * Server-only. The signed-in user when they may open `page`, including grants
 * and denials set in /users/permissions, so a page and its API always agree.
 */
export async function getPageActor(authHeader: string | null, page: `/${string}`): Promise<AdminActor | null> {
  const actor = await getActorFromAuthHeader(authHeader);
  if (!actor || actor.role === "superadmin") return actor;
  const db = getSupabaseAdmin();
  if (!db) return null;
  const { data, error } = await db.from("users").select("permission_settings").eq("id", actor.profileId).single();
  if (error || !canAccessPath(page, actor.role, normalizeUserPermissionSettings(data.permission_settings))) return null;
  return actor;
}
