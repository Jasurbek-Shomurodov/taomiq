import "server-only";
import type { Locale } from "@/i18n/config";
import {
  NOOR_RECENT_LIMIT,
  noorShape,
  parseNoorEval,
  parseNoorOrder,
  parseNoorOrderList,
  readNoorConfig,
  type NoorConfig,
  type NoorErrorCode,
  type NoorEval,
  type NoorOrder,
  type NoorOrderBody,
  type NoorOrderList,
  type NoorServer,
} from "./noor-rules";

export type { NoorErrorCode };

/*
 * The Noor courier API (docs/plans/noor-delivery.md, section 3 and slice 1a). Server only: the token never reaches a
 * browser. Two variables, entered by the owner in Vercel and never in code:
 *   NOOR_API_TOKEN  the merchant's static token, sent as X-Auth on every call
 *   NOOR_API_BASE   https://tback.noor.uz/api/v1 (test) or https://back.noor.uz/api/v1 (production)
 * Either missing, or a base that is not https on noor.uz → not connected: every call answers not_configured and
 * nothing is sent.
 *
 * Each call waits at most 10 s. A failure logs the endpoint and the HTTP status only: never the token, the body sent
 * (names, phones, addresses, points) or Noor's answer. An answer we cannot read logs its shape (key names and JSON
 * types, noorShape), never a value.
 */

const TIMEOUT_MS = 10_000;

/** `message` is Noor's own text for a refused request (in the staff member's language when Noor has one), else "". */
export type NoorResult<T> = { ok: true; data: T } | { ok: false; code: NoorErrorCode; message: string };

/** Read per call, so a changed variable counts on the next request. */
function config(): (NoorConfig & { token: string }) | null {
  const token = process.env.NOOR_API_TOKEN;
  const found = readNoorConfig(token, process.env.NOOR_API_BASE);
  return found && token ? { ...found, token: token.trim() } : null;
}

/** Whether Noor is connected and to which server; never the token or the address itself. */
export function noorConnection(): { connected: false } | { connected: true; server: NoorServer } {
  const found = config();
  return found ? { connected: true, server: found.server } : { connected: false };
}

/** Noor's error text ({"message": "…"}), when the answer has one. */
async function errorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    const message = body && typeof body === "object" ? (body as { message?: unknown }).message : null;
    return typeof message === "string" ? message.slice(0, 300) : "";
  } catch {
    return "";
  }
}

function codeOf(status: number): NoorErrorCode {
  if (status === 401) return "unauthorized";
  if (status === 404) return "not_found";
  // 403 is what Noor answers a cancel it does not allow (the order is too far along): a refusal, with its reason.
  if (status >= 400 && status < 500) return "bad_request";
  return "server";
}

/**
 * One call. `endpoint` is the path as Noor documents it (for the log line); `path` the real one. A 204 is `null`.
 */
async function call(
  method: "GET" | "POST" | "PATCH",
  endpoint: string,
  path: string,
  locale: Locale,
  body?: unknown,
): Promise<NoorResult<unknown>> {
  const found = config();
  if (!found) return { ok: false, code: "not_configured", message: "" };
  let response: Response;
  try {
    response = await fetch(`${found.base}${path}`, {
      method,
      headers: {
        "X-Auth": found.token,
        "Accept-Language": locale,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    console.error(`noor: ${method} ${endpoint} ${timedOut ? "timed out" : "failed to connect"}`);
    return { ok: false, code: timedOut ? "timeout" : "network", message: "" };
  }

  if (!response.ok) {
    console.error(`noor: ${method} ${endpoint} answered ${response.status}`);
    const code = codeOf(response.status);
    return { ok: false, code, message: code === "bad_request" ? await errorMessage(response) : "" };
  }
  if (response.status === 204) return { ok: true, data: null };
  try {
    return { ok: true, data: (await response.json()) as unknown };
  } catch {
    console.error(`noor: ${method} ${endpoint} answered ${response.status} without JSON`);
    return { ok: false, code: "server", message: "" };
  }
}

/** POST /orders/eval: Noor's price and ETAs for this order. Creates nothing. */
export async function evalOrder(body: NoorOrderBody, locale: Locale): Promise<NoorResult<NoorEval>> {
  const result = await call("POST", "/orders/eval", "/orders/eval", locale, body);
  return result.ok ? { ok: true, data: parseNoorEval(result.data) } : result;
}

function orderResult(endpoint: string, method: string, result: NoorResult<unknown>): NoorResult<NoorOrder> {
  if (!result.ok) return result;
  const order = parseNoorOrder(result.data);
  if (order) return { ok: true, data: order };
  console.error(`noor: ${method} ${endpoint} answered without an order id; keys: ${noorShape(result.data)}`);
  return { ok: false, code: "server", message: "" };
}

/**
 * POST /orders: creates the order; Noor starts looking for a courier (EXPRESS) or schedules it (DELAYED). When the
 * answer is lost (a timeout or a broken connection) or is a 5xx or unreadable, Noor may still have created the order:
 * that is `maybe_created`, never a plain "try again", so nobody books a second courier without looking first. A
 * retry of the same form carries the same vendor_order_id.
 */
export async function createOrder(body: NoorOrderBody, locale: Locale): Promise<NoorResult<NoorOrder>> {
  const result = orderResult("/orders", "POST", await call("POST", "/orders", "/orders", locale, body));
  if (!result.ok && (result.code === "timeout" || result.code === "network" || result.code === "server")) {
    return { ok: false, code: "maybe_created", message: "" };
  }
  return result;
}

/** GET /orders/{id}: the order as Noor has it now (stage, courier, ETA, tracking link). */
export async function getOrder(id: number, locale: Locale): Promise<NoorResult<NoorOrder>> {
  return orderResult("/orders/{id}", "GET", await call("GET", "/orders/{id}", `/orders/${id}`, locale));
}

/** PATCH /orders/{id}/cancel with a reason (Noor answers 204). */
export async function cancelOrder(id: number, reason: string, locale: Locale): Promise<NoorResult<null>> {
  const result = await call("PATCH", "/orders/{id}/cancel", `/orders/${id}/cancel`, locale, { id, reason });
  return result.ok ? { ok: true, data: null } : result;
}

/**
 * GET /orders: the latest orders Noor has for this token, newest first. Only `limit` and `skip` are sent (the format
 * of Noor's fromDate is not documented), so the order and the cut are ours (parseNoorOrderList).
 */
export async function listOrders(locale: Locale): Promise<NoorResult<NoorOrderList>> {
  const result = await call("GET", "/orders", `/orders?limit=${NOOR_RECENT_LIMIT}&skip=0`, locale);
  if (!result.ok) return result;
  const list = parseNoorOrderList(result.data);
  if (!list) {
    console.error(`noor: GET /orders answered without an order list; keys: ${noorShape(result.data)}`);
    return { ok: false, code: "server", message: "" };
  }
  if (list.skipped > 0) {
    console.error(`noor: GET /orders: ${list.skipped} order(s) without an id; keys: ${list.skippedShape ?? ""}`);
  }
  return { ok: true, data: list };
}
