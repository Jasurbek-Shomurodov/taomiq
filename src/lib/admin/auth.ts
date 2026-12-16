import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { storedLocale, type Locale } from "@/i18n/config";
import { defaultAdminLocale } from "@/i18n/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSessionClient } from "@/lib/supabase/server";
import {
  LEVELS_MANAGERS_KEY,
  canEditLengthDiscounts,
  canEditLevels,
  canHandleOrders,
  canHandleStock,
  type StaffRole,
} from "./roles";

type SessionClient = Awaited<ReturnType<typeof createSessionClient>>;

/**
 * The signed-in user from the session's access token, verified with getClaims(): the project signs tokens with an
 * asymmetric key (ES256), so the signature and expiry are checked here against Supabase's public keys (fetched once
 * and cached per server instance) instead of asking the Auth server on every page, which was a full round trip before
 * any page data could load. An expired token is still refreshed through Auth. A session revoked elsewhere stays valid
 * only until its token expires (at most an hour); the staff row below is still read on every request, so taking
 * someone off the team ends their access at once, and RLS checks the same token in the database.
 */
async function verifiedUser(supabase: SessionClient): Promise<{ id: string; email: string } | null> {
  // getClaims() returns most failures as an error but throws on a few malformed tokens (an unsupported alg, a key
  // that does not fit it): any of them is simply not signed in.
  let result: Awaited<ReturnType<SessionClient["auth"]["getClaims"]>>;
  try {
    result = await supabase.auth.getClaims();
  } catch {
    return null;
  }
  const { data, error } = result;
  const claims = data?.claims;
  if (error || !claims || typeof claims.sub !== "string" || claims.sub === "") return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : "" };
}

export type StaffMember = { user_id: string; name: string; role: StaffRole; email: string; locale: Locale };

/**
 * Gate for every back-office page and action.
 * Returns the signed-in staff member (with their interface language) and a session-bound Supabase
 * client, or redirects to the login page. Row Level Security enforces the same rule in the database.
 * Memoised per server render (React cache), so the layout, the page and its metadata share one check.
 * setAdminLocale() changes the language without going through it, so a cached row is never read back.
 */
export const requireStaff = cache(async () => {
  if (!isSupabaseConfigured) redirect("/setup");

  const supabase = await createSessionClient();
  const user = await verifiedUser(supabase);
  if (!user) redirect("/login");

  const { data: staff } = await supabase
    .from("staff")
    .select("user_id, name, role, locale")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!staff) redirect("/login?error=not-staff");

  const locale = storedLocale(staff.locale) ?? defaultAdminLocale;
  return { supabase, staff: { ...staff, locale, email: user.email ?? "" } as StaffMember };
});

/** Owner-only gate: programs, prices, settings and the team. Managers and admins are sent back to the overview. */
export async function requireOwner() {
  const session = await requireStaff();
  if (session.staff.role !== "owner") redirect("/");
  return session;
}

/**
 * The owner check for a route handler (the Excel export), which answers with a status instead of a redirect and does
 * not pass through the panel layout or a page's requireOwner(). The same reads as requireStaff: the verified session
 * user, then their own staff row (RLS lets a member read only their own). Null for no session, no staff row, any other
 * role, or a failed read; the database functions refuse anyone but the owner anyway.
 */
export async function ownerSessionOrNull() {
  if (!isSupabaseConfigured) return null;
  const supabase = await createSessionClient();
  const user = await verifiedUser(supabase);
  if (!user) return null;
  const { data: staff, error } = await supabase
    .from("staff")
    .select("user_id, name, role, locale")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error || !staff || staff.role !== "owner") return null;
  const locale = storedLocale(staff.locale) ?? defaultAdminLocale;
  return { supabase, staff: { ...staff, locale, email: user.email ?? "" } as StaffMember };
}

/**
 * Orders and deliveries gate (customers' names, phones and addresses): owners and managers (canHandleOrders,
 * lib/admin/roles.ts). Admins are sent back to the overview. The database holds the same rule
 * (private.can_handle_orders(), migration 0011: the orders policies and public.delivery_orders).
 */
export async function requireOrdersAccess() {
  const session = await requireStaff();
  if (!canHandleOrders(session.staff.role)) redirect("/");
  return session;
}

/**
 * Length discounts gate (docs/plans/any-length-orders.md, slice 3): owners and managers (canEditLengthDiscounts,
 * lib/admin/roles.ts). Admins are sent back to the overview. The database holds the same rule
 * (public.save_length_discounts, migration 0054).
 */
export async function requireLengthDiscountsAccess() {
  const session = await requireStaff();
  if (!canEditLengthDiscounts(session.staff.role)) redirect("/");
  return session;
}

/**
 * Ingredients and purchases gate (docs/plans/zarkebab-feature-port.md, slice 6): owners and managers (canHandleStock,
 * lib/admin/roles.ts). Admins are sent back to the overview. The database holds the same rule
 * (private.can_handle_stock(), migration 0022: the stock tables' policies and the purchase functions).
 */
export async function requireStockAccess() {
  const session = await requireStaff();
  if (!canHandleStock(session.staff.role)) redirect("/");
  return session;
}

/**
 * Whether the owner lets managers work on calorie levels (settings levels_managers, migration 0046; readable by every
 * signed-in member). Memoised per request, so the panel layout (the sidebar's Programs row) and the page share one read.
 * False when the row is missing or the read fails: the database refuses a manager then anyway.
 */
export const levelsManagersOn = cache(async (): Promise<boolean> => {
  const { supabase } = await requireStaff();
  try {
    return await readLevelsManagers(supabase);
  } catch (error) {
    console.error("auth: levels_managers read failed", error instanceof Error ? error.message : error);
    return false;
  }
});

/** The owner's switch as stored (true only for a JSON true). Throws when the read fails (the Settings page says so). */
export async function readLevelsManagers(supabase: SessionClient): Promise<boolean> {
  const { data, error } = await supabase.from("settings").select("value").eq("key", LEVELS_MANAGERS_KEY);
  if (error) throw new Error(`settings: ${error.code} ${error.message}`);
  return (data ?? []).some((row: { value: unknown }) => row.value === true);
}

/**
 * Calorie levels gate (docs/plans/calorie-levels.md, slice 2): the owner, or a manager while the owner's switch is on
 * (canEditLevels, lib/admin/roles.ts). Anyone else is sent back to the overview. `isOwner` tells the page and the
 * actions whether prices, costs and "On the site" belong in the answer. The database holds the same rule
 * (private.can_edit_levels(), migration 0046: the level functions refuse anyone else).
 */
export async function requireLevelsAccess() {
  const session = await requireStaff();
  const isOwner = session.staff.role === "owner";
  if (!isOwner && !canEditLevels(session.staff.role, await levelsManagersOn())) redirect("/");
  return { ...session, isOwner };
}

/**
 * The Programs page's gate: the owner (programs and prices), and every manager, who always sees the length discounts
 * there (slice 3 of docs/plans/any-length-orders.md) and the calorie levels too while the owner's switch is on
 * (`levels`). Admins are sent back to the overview.
 */
export async function requireProgramsPage() {
  const session = await requireStaff();
  const isOwner = session.staff.role === "owner";
  if (!isOwner && !canEditLengthDiscounts(session.staff.role)) redirect("/");
  const levels = isOwner || canEditLevels(session.staff.role, await levelsManagersOn());
  return { ...session, isOwner, levels };
}
