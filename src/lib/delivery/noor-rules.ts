import { staffPhone } from "@/lib/admin/order-form";
import { parseLocation, type LatLng } from "@/lib/order/location";

/*
 * The Noor test sender's rules (docs/plans/noor-delivery.md, slice 1a), pure and not server-only, so the page, the
 * server actions and the tests (e2e/noor-rules.spec.ts) share them: which environment counts as connected, the checks
 * on what staff typed, the order body Noor's POST /orders/eval and POST /orders take, and the reading of Noor's answers
 * (its nullable fields come wrapped as {valid, string} / {valid, time} / {valid, int64} / {valid, value}).
 *
 * Noor works in UTC; Tashkent is UTC+5 all year (no summer time), so a Tashkent wall-clock time is moved by 5 hours.
 * Nothing here logs or stores anything.
 */

// ---------- connection ----------

export type NoorServer = "test" | "production";
export type NoorConfig = { base: string; server: NoorServer };

/**
 * NOOR_API_TOKEN and NOOR_API_BASE as the server reads them → where to call, or null for "not connected": no token, or a
 * base that is not an https:// URL on noor.uz (or a subdomain of it), so a mistyped base never sends the token anywhere
 * else. "tback" is Noor's test server; any other noor.uz host counts as production.
 */
export function readNoorConfig(token: string | undefined, base: string | undefined): NoorConfig | null {
  if (!token || token.trim() === "" || !base) return null;
  let url: URL;
  try {
    url = new URL(base.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (host !== "noor.uz" && !host.endsWith(".noor.uz")) return null;
  if (url.search || url.hash) return null;
  return { base: `${url.origin}${url.pathname.replace(/\/+$/, "")}`, server: host.startsWith("tback.") ? "test" : "production" };
}

/** Why a call to Noor failed (src/lib/delivery/noor.ts); each has a sentence in the admin dictionaries (noor.errors). */
export type NoorErrorCode =
  | "not_configured"
  | "unauthorized"
  | "bad_request"
  | "not_found"
  | "timeout"
  | "network"
  | "server"
  /** A create that timed out, failed on the way, or got a 5xx or an unreadable answer: Noor may have the order. */
  | "maybe_created"
  /** The order was sent to the other Noor server (test vs production) than the one connected now. */
  | "other_server";

/** What the test sender's server actions answer: the data, or a sentence in the staff member's language (and field problems). */
export type NoorActionResult<T> = { ok: true; data: T } | { ok: false; error: string; fields?: NoorErrors };

// ---------- what staff typed ----------

export const NOOR_PAYMENT_TYPES = ["BALANCE", "CARD", "CASH"] as const;
export type NoorPaymentType = (typeof NOOR_PAYMENT_TYPES)[number];

/** Noor's product type "Issiq ovqat" (hot food), GET /products/types. */
export const NOOR_HOT_FOOD_TYPE = 2;
export const NOOR_ITEM_NAME = "TaomIQ ratsion";

export const NOOR_LIMITS = { name: 255, address: 500, comment: 500, reason: 255 } as const;
/** How far ahead a scheduled ("At") delivery may be set. */
export const NOOR_MAX_DAYS_AHEAD = 60;

export type NoorPointInput = { name: string; phone: string; address: string; lat: string; lng: string; comment: string };

/** The form as the browser sends it: plain strings, checked again on the server. */
export type NoorFormInput = {
  pickup: NoorPointInput;
  destination: NoorPointInput;
  /** The TaomIQ order number when the destination came from the delivery sheet; "" for one typed by hand. */
  orderNumber: string;
  /**
   * Our id for this order at Noor (noorTestVendorId), made once by the browser per form and kept across retries, so a
   * retry after a timeout carries the same id instead of looking like a second order.
   */
  vendorId: string;
  when: "now" | "at";
  /** Tashkent day and time ("YYYY-MM-DD", "HH:MM"), for "at" only. */
  day: string;
  time: string;
  payment: string;
};

export const EMPTY_NOOR_POINT: NoorPointInput = { name: "", phone: "", address: "", lat: "", lng: "", comment: "" };

const text = (value: unknown) => (typeof value === "string" ? value : "");

function readPoint(raw: unknown): NoorPointInput {
  const point = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    name: text(point.name),
    phone: text(point.phone),
    address: text(point.address),
    lat: text(point.lat),
    lng: text(point.lng),
    comment: text(point.comment),
  };
}

/** Whatever reached a server action → the form's shape, every field a string (missing ones ""). */
export function readNoorInput(raw: unknown): NoorFormInput {
  const form = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    pickup: readPoint(form.pickup),
    destination: readPoint(form.destination),
    orderNumber: text(form.orderNumber),
    vendorId: text(form.vendorId),
    when: form.when === "at" ? "at" : "now",
    day: text(form.day),
    time: text(form.time),
    payment: text(form.payment),
  };
}

/**
 * "41.311081, 69.240562" (as Yandex and Google copy a point) → the two numbers as text; null when the text is not two
 * decimal numbers. Lets a pasted pair fill both fields.
 */
export function splitLatLng(value: string): { lat: string; lng: string } | null {
  const m = /^\s*([+-]?\d{1,3}\.\d{1,12})\s*[,;\s]\s*([+-]?\d{1,3}\.\d{1,12})\s*$/.exec(value);
  return m ? { lat: m[1], lng: m[2] } : null;
}

export type NoorPointField = "name" | "phone" | "address" | "point" | "comment";
export type NoorField = `pickup_${NoorPointField}` | `destination_${NoorPointField}` | "when" | "payment" | "order_number" | "vendor_id";
export type NoorProblem = "required" | "phone" | "point" | "too_long" | "past" | "invalid";
export type NoorErrors = Partial<Record<NoorField, NoorProblem>>;

export type NoorPoint = { name: string; phone: string; address: string; location: LatLng; comment: string };

/** The checked input: what buildNoorOrder turns into Noor's body. */
export type NoorOrderInput = {
  pickup: NoorPoint;
  destination: NoorPoint;
  orderNumber: number | null;
  vendorId: string;
  /** For "at": the moment in UTC, "2026-12-16T03:00:00Z". */
  delivery: { type: "EXPRESS" } | { type: "DELAYED"; time: string };
  payment: NoorPaymentType;
};

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A Tashkent wall-clock day and time → the same moment in UTC as Noor wants it ("2026-12-16", "09:00" →
 * "2026-12-16T04:00:00Z"); null when either is not a real day or time.
 */
export function tashkentToUtcIso(day: string, time: string): string | null {
  const d = ISO_DAY.exec(day);
  const t = HHMM.exec(time);
  if (!d || !t) return null;
  const [y, m, dd] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const check = new Date(Date.UTC(y, m - 1, dd));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== dd) return null;
  // Tashkent is UTC+5: 09:00 there is 04:00 UTC (a day earlier before 05:00).
  const moment = new Date(Date.UTC(y, m - 1, dd, Number(t[1]) - 5, Number(t[2])));
  return moment.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function checkPoint(point: NoorPointInput, prefix: "pickup" | "destination", errors: NoorErrors): NoorPoint | null {
  const name = point.name.trim();
  const address = point.address.trim();
  const comment = point.comment.trim();
  const phone = staffPhone(point.phone);
  if (name === "") errors[`${prefix}_name`] = "required";
  else if (name.length > NOOR_LIMITS.name) errors[`${prefix}_name`] = "too_long";
  if (point.phone.trim() === "") errors[`${prefix}_phone`] = "required";
  else if (!phone) errors[`${prefix}_phone`] = "phone";
  if (address === "") errors[`${prefix}_address`] = "required";
  else if (address.length > NOOR_LIMITS.address) errors[`${prefix}_address`] = "too_long";
  if (comment.length > NOOR_LIMITS.comment) errors[`${prefix}_comment`] = "too_long";
  const location = parseLocation(point.lat, point.lng);
  if (point.lat.trim() === "" && point.lng.trim() === "") errors[`${prefix}_point`] = "required";
  else if (!location) errors[`${prefix}_point`] = "point";
  if (!phone || !location || name === "" || address === "") return null;
  return { name, phone, address, location, comment };
}

const isPayment = (value: string): value is NoorPaymentType => (NOOR_PAYMENT_TYPES as readonly string[]).includes(value);

/**
 * Checks the form: names, phones (+998 and 9 digits, as the order form takes them), addresses, map points inside
 * Tashkent (lib/order/location.ts), the payment type and, for "at", a real Tashkent day and time after `now` and at most
 * NOOR_MAX_DAYS_AHEAD days ahead. `value` is null whenever `errors` has anything.
 */
export function checkNoorInput(input: NoorFormInput, now: Date): { value: NoorOrderInput | null; errors: NoorErrors } {
  const errors: NoorErrors = {};
  const pickup = checkPoint(input.pickup, "pickup", errors);
  const destination = checkPoint(input.destination, "destination", errors);

  const numberText = input.orderNumber.trim();
  const orderNumber = numberText === "" ? null : /^\d{1,10}$/.test(numberText) ? Number(numberText) : NaN;
  if (Number.isNaN(orderNumber)) errors.order_number = "invalid";
  const vendorId = input.vendorId.trim();
  if (!isNoorTestVendorId(vendorId, Number.isNaN(orderNumber) ? null : (orderNumber as number | null))) errors.vendor_id = "invalid";

  const payment = input.payment.trim();
  if (!isPayment(payment)) errors.payment = "invalid";

  let delivery: NoorOrderInput["delivery"] = { type: "EXPRESS" };
  if (input.when === "at") {
    const time = tashkentToUtcIso(input.day, input.time);
    if (!time) errors.when = input.day === "" || input.time === "" ? "required" : "invalid";
    else if (Date.parse(time) <= now.getTime()) errors.when = "past";
    else if (Date.parse(time) > now.getTime() + NOOR_MAX_DAYS_AHEAD * 86_400_000) errors.when = "invalid";
    else delivery = { type: "DELAYED", time };
  }

  if (Object.keys(errors).length > 0 || !pickup || !destination || !isPayment(payment)) return { value: null, errors };
  return { value: { pickup, destination, orderNumber: orderNumber as number | null, vendorId, delivery, payment }, errors };
}

// ---------- Noor's order body ----------

type NoorPointBody = {
  location: { lat: number; long: number };
  client: { name: string; phone: string };
  order: number;
  address?: string;
  comment?: string;
  products?: { type_id: number; items: { name: string; quantity: number }[] };
};

/** The body of POST /orders/eval and POST /orders (Noor's types.CreateOrderDto). */
export type NoorOrderBody = {
  vendor_order_id: string;
  origin: NoorPointBody[];
  destination: NoorPointBody[];
  payment_type: NoorPaymentType;
  delivery: {
    product_paid: true;
    send_link: false;
    door_to_door: true;
    /** Not in Noor's create schema, but its orders carry it; to confirm with Noor (plan, section 7). */
    type: "EXPRESS" | "DELAYED";
    time?: string;
  };
  is_integration: true;
};

/** "20261215230501": a moment's UTC digits, for the vendor order id. */
function utcStamp(now: Date): string {
  return now.toISOString().replace(/\.\d{3}Z$/, "").replace(/\D/g, "");
}

/** Our id for a test order: "taomiq-test-1042-20261215230501", or "taomiq-test-manual-…" for a typed destination. */
export function noorTestVendorId(orderNumber: number | null, now: Date): string {
  return `taomiq-test-${orderNumber ?? "manual"}-${utcStamp(now)}`;
}

const VENDOR_ID = /^taomiq-test-(manual|[1-9]\d{0,9})-(\d{14})$/;

/**
 * A vendor id as noorTestVendorId writes it, for this form's order number ("manual" when there is none): checked on the
 * server, since the browser makes it. At most 64 characters (Noor takes 255).
 */
export function isNoorTestVendorId(value: string, orderNumber: number | null): boolean {
  if (value.length > 64) return false;
  const m = VENDOR_ID.exec(value);
  return m !== null && m[1] === String(orderNumber ?? "manual");
}

function pointBody(point: NoorPoint, extra: Pick<NoorPointBody, "products"> = {}): NoorPointBody {
  return {
    location: { lat: point.location.lat, long: point.location.lng },
    client: { name: point.name, phone: point.phone },
    order: 1,
    address: point.address,
    ...(point.comment ? { comment: point.comment } : {}),
    ...extra,
  };
}

/**
 * The order Noor is asked to price or create: one pickup (the kitchen) and one drop (the customer, with one hot-food
 * ration), already paid (`product_paid`: the courier collects nothing from the customer), Noor's own SMS off,
 * door to door. EXPRESS goes now; DELAYED at the chosen time (UTC).
 */
export function buildNoorOrder(input: NoorOrderInput): NoorOrderBody {
  return {
    vendor_order_id: input.vendorId,
    origin: [pointBody(input.pickup)],
    destination: [
      pointBody(input.destination, {
        products: { type_id: NOOR_HOT_FOOD_TYPE, items: [{ name: NOOR_ITEM_NAME, quantity: 1 }] },
      }),
    ],
    payment_type: input.payment,
    delivery: {
      product_paid: true,
      send_link: false,
      door_to_door: true,
      type: input.delivery.type,
      ...(input.delivery.type === "DELAYED" ? { time: input.delivery.time } : {}),
    },
    is_integration: true,
  };
}

// ---------- Noor's answers ----------

type Json = Record<string, unknown>;
const obj = (value: unknown): Json | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null);

/**
 * One of Noor's nullable fields → its plain value, or null. Takes the wrapped form ({valid: true, string: "…"}, with
 * `key` naming the inner field: string, time, int64, float64 or value) and also a plain value, in case a field comes
 * unwrapped.
 */
export function unwrapNoor(value: unknown, key: "string" | "time" | "int64" | "float64" | "value"): unknown {
  const wrapped = obj(value);
  if (wrapped && "valid" in wrapped) return wrapped.valid === true ? (wrapped[key] ?? null) : null;
  return value ?? null;
}

const asInt = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null);
const asText = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);

/** A tracking link is shown as a link only when it is an https:// address. */
function safeLink(value: unknown): string | null {
  const link = asText(value);
  if (!link) return null;
  try {
    return new URL(link).protocol === "https:" ? link : null;
  } catch {
    return null;
  }
}

export type NoorEval = {
  /** Total delivery price, UZS. */
  price: number | null;
  /** The trip's length (Noor's order_distance; assumed metres). */
  distance: number | null;
  /** Noor's ETAs as sent (UTC timestamps): to the pickup and to the drop. */
  etaPickup: string | null;
  etaDelivery: string | null;
  /** Points Noor does not serve, by Noor's numbering. */
  outOfZone: number[];
};

/** POST /orders/eval's answer (types.PrecalculateOrderDto). */
export function parseNoorEval(raw: unknown): NoorEval {
  const data = obj(raw) ?? {};
  return {
    price: asInt(data.total_delivery_price),
    distance: asInt(data.order_distance),
    etaPickup: asText(unwrapNoor(data.eta_to_pu, "string")),
    etaDelivery: asText(unwrapNoor(data.eta_to_del, "string")),
    outOfZone: Array.isArray(data.out_of_zone_points) ? data.out_of_zone_points.filter((n): n is number => Number.isInteger(n)) : [],
  };
}

export type NoorOrder = {
  /** Noor's id (for GET /orders/{id} and cancel). */
  id: number;
  /** The number Noor's staff and panel show. */
  displayId: number | null;
  stage: number | null;
  price: number | null;
  link: string | null;
  /** The courier, once one is assigned: personal data, shown to staff and kept nowhere. */
  courier: { name: string; phone: string | null } | null;
  /** The drop's ETA as sent (UTC). */
  eta: string | null;
  /** The scheduled time as sent (UTC), for a DELAYED order. */
  time: string | null;
  type: string | null;
  /** Noor's reason for a cancel or a failure. */
  reason: string | null;
};

/** A whole number Noor sent as a number or as digits ("501"), positive and safe; else null. */
function asWhole(value: unknown): number | null {
  const n = typeof value === "string" && /^\s*\d{1,15}\s*$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** The order's own id: `id`, or `order_id` when `id` is missing. */
const orderId = (data: Json): number | null => asWhole(data.id) ?? (data.id === undefined || data.id === null ? asWhole(data.order_id) : null);

/** Where an order may sit in an answer: the answer itself, or one of these wrappers. */
const ORDER_WRAPPERS = ["order", "data", "result"] as const;

/** The object in an answer that carries the order's id: the answer itself, else its `order`, `data` or `result`. */
function orderRecord(raw: unknown): { data: Json; id: number } | null {
  const top = obj(raw);
  if (!top) return null;
  const own = orderId(top);
  if (own !== null) return { data: top, id: own };
  for (const key of ORDER_WRAPPERS) {
    const inner = obj(top[key]);
    const id = inner ? orderId(inner) : null;
    if (inner && id !== null) return { data: inner, id };
  }
  return null;
}

/**
 * GET /orders/{id} and POST /orders's answer (types.Order); null without an id. The order may come as it is or wrapped
 * as `order`, `data` or `result`; its id as a number or as digits, as `id` or (without one) `order_id`.
 */
export function parseNoorOrder(raw: unknown): NoorOrder | null {
  const found = orderRecord(raw);
  if (!found) return null;
  const { data, id } = found;
  const pricing = obj(data.pricing);
  const delivery = obj(data.delivery);
  const courierValue = obj(unwrapNoor(data.courier, "value"));
  const courierName = courierValue
    ? [unwrapNoor(courierValue.first_name, "string"), unwrapNoor(courierValue.last_name, "string")]
        .map(asText)
        .filter(Boolean)
        .join(" ")
    : "";
  const drop = Array.isArray(data.destination) ? obj(data.destination[0]) : null;
  return {
    id,
    displayId: asWhole(data.display_id),
    stage: asInt(data.stage),
    price: asInt(pricing?.total),
    link: safeLink(unwrapNoor(data.link, "string")),
    courier: courierValue
      ? { name: courierName, phone: asText(unwrapNoor(courierValue.phone, "string")) }
      : null,
    eta: asText(unwrapNoor(drop?.eta, "string")),
    time: asText(unwrapNoor(delivery?.time, "time")),
    type: asText(delivery?.type),
    reason: asText(unwrapNoor(data.reason, "string")),
  };
}

function jsonType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

/** A key as it goes into a log line: a plain identifier, else "?" (a key is never a value, but stay safe). */
const keyName = (key: string) => (/^[A-Za-z0-9_]{1,40}$/.test(key) ? key : "?");

/**
 * The shape of an answer for a log line, never its values: each top-level key with its JSON type ("id:string,
 * stage:number"), and for an `order`, `data` or `result` object its own keys in brackets ("data:object(id:string)").
 * At most 30 keys at each level. Not an object: its type alone ("(array)").
 */
export function noorShape(raw: unknown): string {
  const describe = (value: Json, nested: boolean): string => {
    const keys = Object.keys(value);
    const parts = keys.slice(0, 30).map((key) => {
      const type = jsonType(value[key]);
      const inner = obj(value[key]);
      const deeper = nested && inner && (ORDER_WRAPPERS as readonly string[]).includes(key) ? `(${describe(inner, false)})` : "";
      return `${keyName(key)}:${type}${deeper}`;
    });
    if (keys.length > 30) parts.push(`+${keys.length - 30}`);
    return parts.join(",");
  };
  const top = obj(raw);
  return top ? describe(top, true) || "(empty object)" : `(${jsonType(raw)})`;
}

/** How many orders "Recent orders at Noor" asks for (GET /orders?limit=…&skip=0). */
export const NOOR_RECENT_LIMIT = 10;

/**
 * One order of GET /orders as the back office lists it: numbers, our id, stage, times and price only. Noor's list
 * carries the customer and the courier too; they stay on the server.
 */
export type NoorListedOrder = {
  id: number;
  displayId: number | null;
  /** Our vendor_order_id ("taomiq-test-…"), as Noor has it. */
  vendorId: string | null;
  stage: number | null;
  price: number | null;
  /** When Noor created it, as sent (UTC). */
  createdAt: string | null;
  /** The scheduled time as sent (UTC), for a DELAYED order. */
  time: string | null;
};

export type NoorOrderList = {
  /** Noor's total count of orders, when it sent one. */
  count: number | null;
  /** Newest first; at most NOOR_RECENT_LIMIT. */
  orders: NoorListedOrder[];
  /** Entries dropped for want of an id (logged by shape on the server). */
  skipped: number;
  /** The shape of the first dropped entry, for the log line. */
  skippedShape: string | null;
};

/** One entry of GET /orders → its listed form; null without an id. */
export function parseNoorListedOrder(raw: unknown): NoorListedOrder | null {
  const order = parseNoorOrder(raw);
  const found = orderRecord(raw);
  if (!order || !found) return null;
  const vendorId = asText(unwrapNoor(found.data.vendor_order_id, "string"));
  return {
    id: order.id,
    displayId: order.displayId,
    vendorId: vendorId ? vendorId.slice(0, 255) : null,
    stage: order.stage,
    price: order.price,
    createdAt: asText(unwrapNoor(found.data.created_at, "time")),
    time: order.time,
  };
}

const timeOf = (value: string | null) => {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? -Infinity : ms;
};

/**
 * GET /orders's answer ({count, current_page, data: Order[] | null, last_page, page_size}; a bare array is taken too)
 * → its orders newest first (by created_at, then by id), at most NOOR_RECENT_LIMIT; null when it is neither.
 */
export function parseNoorOrderList(raw: unknown): NoorOrderList | null {
  const top = obj(raw);
  const items: unknown = Array.isArray(raw) ? raw : top ? top.data : undefined;
  if (items !== null && !Array.isArray(items)) return null;
  const list = items ?? [];
  const orders: NoorListedOrder[] = [];
  let skipped = 0;
  let skippedShape: string | null = null;
  for (const item of list) {
    const order = parseNoorListedOrder(item);
    if (order) orders.push(order);
    else {
      skipped++;
      skippedShape ??= noorShape(item);
    }
  }
  orders.sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt) || b.id - a.id);
  const count = top ? asWhole(top.count) ?? (top.count === 0 ? 0 : null) : null;
  return { count, orders: orders.slice(0, NOOR_RECENT_LIMIT), skipped, skippedShape };
}

/** A Noor id typed or kept in the browser: a positive whole number. */
export function isNoorId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}
