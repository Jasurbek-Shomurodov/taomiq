import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminDictionary } from "@/i18n/admin";
import { loadDeliveryDay } from "@/lib/admin/deliveries";
import { isFirm } from "@/lib/admin/kitchen";
import { formatCoord } from "@/lib/order/location";
import type { NoorActionResult } from "./noor-rules";

/*
 * The destinations the Noor test sender offers (docs/plans/noor-delivery.md, slice 1a): a day's firm deliveries from
 * the delivery sheet's own read (public.delivery_orders_v2: owners and managers only) that have a map point, since
 * Noor needs one. Read through the signed-in session; personal data, staff only, never logged.
 */

/** A delivery of the day with a map point, as the destination picker lists it. */
export type NoorDayRow = {
  id: string;
  number: number;
  name: string;
  phone: string;
  address: string;
  comment: string;
  window: string;
  lat: string;
  lng: string;
};

export type NoorDay = {
  day: string;
  /** Firm deliveries (paid or active) that have a map point, by window then number. */
  rows: NoorDayRow[];
  /** Firm deliveries of the day without a map point: Noor cannot take them yet. */
  withoutPoint: number;
};

/** The page's first day and the noorDayRows action. A failed read is a sentence, never an empty list. */
export async function readNoorDay(supabase: SupabaseClient, day: string, t: AdminDictionary): Promise<NoorActionResult<NoorDay>> {
  const data = await loadDeliveryDay(supabase, day);
  if (data.orders === null) return { ok: false, error: t.deliveries.ordersFailed };
  const firm = data.orders.filter((order) => isFirm(order.status));
  const rows: NoorDayRow[] = [];
  for (const order of firm) {
    if (!order.location) continue;
    rows.push({
      id: order.id,
      number: order.number,
      name: order.customer_name,
      phone: order.phone,
      address: order.address,
      comment: order.comment,
      window: order.delivery_window,
      lat: formatCoord(order.location.lat),
      lng: formatCoord(order.location.lng),
    });
  }
  rows.sort((a, b) => (a.window < b.window ? -1 : a.window > b.window ? 1 : 0) || a.number - b.number);
  return { ok: true, data: { day, rows, withoutPoint: firm.length - rows.length } };
}
