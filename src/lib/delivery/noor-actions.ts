"use server";

import { getAdminDictionary, type AdminDictionary } from "@/i18n/admin";
import { requireOrdersAccess } from "@/lib/admin/auth";
import { sheetDate } from "@/lib/admin/kitchen";
import { cancelOrder, createOrder, evalOrder, getOrder, listOrders, noorConnection, type NoorErrorCode } from "./noor";
import { readNoorDay, type NoorDay } from "./noor-day";
import {
  NOOR_LIMITS,
  buildNoorOrder,
  checkNoorInput,
  isNoorId,
  readNoorInput,
  type NoorErrors,
  type NoorEval,
  type NoorActionResult,
  type NoorOrder,
  type NoorOrderList,
} from "./noor-rules";

/*
 * The Noor test sender's server actions (docs/plans/noor-delivery.md, slice 1a): price, send, check and cancel one
 * test order, list the latest orders Noor has, and the delivery rows of a day to pick a destination from. Owners and managers only, like the delivery
 * sheet (requireOrdersAccess redirects anyone else). Each action checks its input again here, whatever the browser
 * checked, and answers plain values. Nothing is written to the database: the orders live at Noor, and the browser
 * keeps only their Noor ids. No audit entry yet: the audit log has no helper for a free-form staff action (slice 3
 * stores dispatches properly).
 */

function failure(t: AdminDictionary, code: NoorErrorCode, message: string): { ok: false; error: string } {
  const text = t.noor.errors[code];
  return { ok: false, error: message ? `${text} ${t.noor.errors.noorSays(message)}` : text };
}

/** A form the checks refused: the marked fields, or (only the vendor id wrong) a form to reload. */
function invalid(t: AdminDictionary, errors: NoorErrors): { ok: false; error: string; fields: NoorErrors } {
  const { vendor_id: vendor, ...fields } = errors;
  const onlyVendor = vendor !== undefined && Object.keys(fields).length === 0;
  return { ok: false, error: onlyVendor ? t.noor.errors.vendorId : t.noor.errors.fields, fields };
}

/**
 * The order was sent to the server connected now (test or production, as the browser kept it): checking or cancelling
 * an id from the other server would ask Noor about a different order, or none.
 */
function sameServer(server: unknown): NoorErrorCode | null {
  const connection = noorConnection();
  if (!connection.connected) return "not_configured";
  return server === connection.server ? null : "other_server";
}

/** "Get price": POST /orders/eval with the form as it is. Nothing is created at Noor. */
export async function noorPrice(raw: unknown): Promise<NoorActionResult<NoorEval>> {
  const { staff } = await requireOrdersAccess();
  const t = getAdminDictionary(staff.locale);
  const { value, errors } = checkNoorInput(readNoorInput(raw), new Date());
  if (!value) return invalid(t, errors);
  const result = await evalOrder(buildNoorOrder(value), staff.locale);
  return result.ok ? result : failure(t, result.code, result.message);
}

/** "Send to Noor": POST /orders. Noor starts looking for a courier, or schedules the order for the chosen time. */
export async function noorSend(raw: unknown): Promise<NoorActionResult<NoorOrder>> {
  const { staff } = await requireOrdersAccess();
  const t = getAdminDictionary(staff.locale);
  const { value, errors } = checkNoorInput(readNoorInput(raw), new Date());
  if (!value) return invalid(t, errors);
  const result = await createOrder(buildNoorOrder(value), staff.locale);
  return result.ok ? result : failure(t, result.code, result.message);
}

/** "Check status": GET /orders/{id}, for an order sent to the server connected now. */
export async function noorCheck(id: unknown, server: unknown): Promise<NoorActionResult<NoorOrder>> {
  const { staff } = await requireOrdersAccess();
  const t = getAdminDictionary(staff.locale);
  if (!isNoorId(id)) return { ok: false, error: t.noor.errors.not_found };
  const mismatch = sameServer(server);
  if (mismatch) return failure(t, mismatch, "");
  const result = await getOrder(id, staff.locale);
  return result.ok ? result : failure(t, result.code, result.message);
}

/** "Cancel": PATCH /orders/{id}/cancel with the reason typed (required, at most NOOR_LIMITS.reason characters). */
export async function noorCancel(id: unknown, reason: unknown, server: unknown): Promise<NoorActionResult<null>> {
  const { staff } = await requireOrdersAccess();
  const t = getAdminDictionary(staff.locale);
  if (!isNoorId(id)) return { ok: false, error: t.noor.errors.not_found };
  const mismatch = sameServer(server);
  if (mismatch) return failure(t, mismatch, "");
  const why = typeof reason === "string" ? reason.trim() : "";
  if (why === "" || why.length > NOOR_LIMITS.reason) return { ok: false, error: t.noor.cancelReasonRequired(NOOR_LIMITS.reason) };
  const result = await cancelOrder(id, why, staff.locale);
  return result.ok ? result : failure(t, result.code, result.message);
}

/**
 * "Recent orders at Noor": GET /orders on the server connected now (the browser says which one it shows). Numbers,
 * our ids, stages, times and prices only: the customers and couriers in Noor's list never leave the server.
 */
export async function noorRecent(server: unknown): Promise<NoorActionResult<NoorOrderList>> {
  const { staff } = await requireOrdersAccess();
  const t = getAdminDictionary(staff.locale);
  const mismatch = sameServer(server);
  if (mismatch) return failure(t, mismatch, "");
  const result = await listOrders(staff.locale);
  if (!result.ok) return failure(t, result.code, result.message);
  const { count, orders, skipped } = result.data;
  return { ok: true, data: { count, orders, skipped, skippedShape: null } };
}

/**
 * The firm deliveries of a day (public.delivery_orders_v2, as on the delivery sheet) that have a map point. The day
 * must be one the sheet can show (30 days back to 60 ahead).
 */
export async function noorDayRows(day: unknown): Promise<NoorActionResult<NoorDay>> {
  const { supabase, staff } = await requireOrdersAccess();
  const t = getAdminDictionary(staff.locale);
  const asked = typeof day === "string" ? day : "";
  if (sheetDate(asked, new Date()).day !== asked) return { ok: false, error: t.noor.dayInvalid };
  return readNoorDay(supabase, asked, t);
}
