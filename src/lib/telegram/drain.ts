import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { reportFailure } from "@/lib/ops/report-failure";
import { createSecretClient } from "@/lib/supabase/secret";
import { isOwnerTelegramConfigured, telegramBotToken, telegramOwnerChatId } from "./config";
import { buildMenuCard, menuCardCaption, menuCardText, type MenuCard } from "./menuCard";
import { loadMenuDay } from "./menuDay";
import { buildPricesCard, pricesCaption, pricesCardTexts, pricesUnavailableText, type PricesCard } from "./pricesCard";
import { loadPricesDay } from "./pricesDay";
import { renderTelegramMessage } from "./render";
import { DEFAULT_TELEGRAM_LOCALE } from "./rules";
import {
  PHOTO_SEND_TIMEOUT_MS,
  SEND_TIMEOUT_MS,
  sendTelegramMediaGroup,
  sendTelegramPhoto,
  sendTelegramText,
  type SendOutcome,
} from "./send";

/*
 * Delivery of the owner group's outbox (docs/plans/zarkebab-feature-port.md, slice 9a; migration 0026). Runs after the
 * response of the back-office actions that cause events (scheduleTelegramDrain) and from the daily endpoint, with the
 * server's secret key (the functions are granted to service_role only).
 *
 * One run:
 *   1. takes the "drain running" mark (telegram_drain_begin); while another drain holds it this run ends at once, and
 *      that drain picks up the new rows: telegram_drain_end reports what is due when it gives the mark back, and the
 *      holder goes on while there is anything due and it has time;
 *   2. claims due rows (telegram_claim: a 2-minute lease, skip locked; rows due for more than 24 hours are skipped
 *      there, so switching the chat on later never sends days of old events), sends each, and reports each with its
 *      claim token (telegram_finish);
 *   3. at most 20 messages, one every 3 seconds (Telegram allows a group about 20 a minute). On the first 429 it stops,
 *      sets that row's next attempt to Telegram's retry_after, and hands every other claimed row back (release, the
 *      attempt not counted). Near the end of its time it also hands back what it did not try.
 *
 * Retries: a row that asked for a retry comes back after 30 s, 2 min, 8 min, 32 min (telegram_finish). When a run ends
 * with a retry due within 30 seconds and time is left, the same after() waits for it and runs once more (once, never a
 * loop). Later retries (2, 8 and 32 minutes) ride on the next drain: the next save in the back office that queues or
 * changes something, a resend from Settings, or the morning run. That is a known limit of having no frequent schedule
 * on this plan (Hobby: the one daily schedule); Settings shows how many rows are waiting to retry.
 *
 * Giving up is reported (reportFailure, scope telegram_outbox: PostHog and, once an hour, the group itself): a message that
 * ends failed (Telegram refused it, or its 5th attempt asked for another), or a run that stopped on a database error. An
 * uncertain message may have been delivered, so it is not reported; Settings lists it.
 *
 * Without the owner's chat configured nothing is sent: the daily endpoint marks what is pending as skipped
 * (not_configured).
 *
 * Language: every message is rendered in Russian (docs/plans/telegram-menu-and-changes.md: the owner asked for Russian
 * always), whatever the stored telegram_owner_locale says.
 *
 * The menu row (kind 'menu', migration 0042) is one picture per program, sent as an album when there are several:
 * tomorrow's menu is read when the row is sent (menuDay.ts, one deadline for the whole read), drawn (menuImage.ts, a
 * dynamic import, so its font configuration is set before sharp loads; not waited for past its own deadline) and sent.
 *   - The drawing fails or Telegram refuses the pictures: the same menu as text (menuCardText).
 *   - The read fails: the row is tried again later (retry, menu_read); on its last attempt a short text says so.
 *   - The day has no dishes: a short text says so.
 *   - The row is sent late, on its own day: "Меню на сегодня"; after its day it is skipped (menu_past), as the kitchen
 *     has cooked it.
 * A run starts a menu row only with room for its worst case (MENU_ROW_RESERVE_MS); otherwise it leaves the row pending
 * and takes no more menu rows in that run.
 *
 * A menu row with payload { view: "prices", day } is the ingredient price card instead (pricesDay.ts, pricesCard.ts,
 * pricesImage.ts): every ingredient the menu uses with its usual price, one picture, or an album of several when the
 * list is long (one request, so one outcome). For now such rows are queued by hand, on request (kind 'menu', dedupe_key
 * 'prices:<day>'; no migration or schedule queues them). The same deadlines, reserve, deferral, retry of a failed read
 * and text fallback as the menu (the text in as many messages as it needs, while the row's time lasts); the day is only
 * the "as of" date the card shows, so it is never skipped as past.
 */

const MAX_MESSAGES = 20;
const BATCH = 5;
/** Without a chat, rows are only marked skipped: no network, so more per run. */
const MAX_SKIPPED = 1000;
const SKIP_BATCH = 20;
/** At most one message every 3 seconds to the group. */
export const PACE_MS = 3000;
const RPC_TIMEOUT_MS = 5000;
/** The whole read of the day's menu (two round trips under one AbortSignal). */
const MENU_READ_TIMEOUT_MS = 8000;
/** Drawing the card (loading sharp and the fonts the first time included); not waited for longer. */
const MENU_RENDER_TIMEOUT_MS = 8000;
/** A row's attempts before telegram_finish (0026) ends a retry as failed. */
const MAX_ATTEMPTS = 5;
/**
 * The longest a menu row takes after its pause: the read, the drawing, the photo, the text after a refused photo and the
 * report (8 + 8 + 20 + 5 + 5 = 46 s). Every step has its own deadline, so this is a bound, not a guess.
 */
const MENU_ROW_RESERVE_MS = MENU_READ_TIMEOUT_MS + MENU_RENDER_TIMEOUT_MS + PHOTO_SEND_TIMEOUT_MS + SEND_TIMEOUT_MS + RPC_TIMEOUT_MS;
/** The longest a run waits for a retry before its one follow-up run. */
const FOLLOW_UP_WAIT_MAX_MS = 30_000;
/**
 * What the drain after an action may use in all, its one follow-up included, after the response is sent. Server actions
 * run with the platform's default function duration (300 s with Vercel's Fluid compute), well above this.
 */
export const ACTION_DRAIN_BUDGET_MS = 60_000;

export type DrainSummary = {
  sent: number;
  retry: number;
  failed: number;
  uncertain: number;
  skipped: number;
  released: number;
  /** Telegram answered 429 and the run stopped. */
  rateLimited: boolean;
  /** Another drain held the mark, so this one did nothing. */
  busy: boolean;
  /** A follow-up run for a retry due within 30 seconds took place. */
  followUp: boolean;
  /** The run stopped on a database error (logged by code). */
  error: boolean;
  /** Messages that ended failed and will not be tried again (not the reports about that: isDeliveryReport). */
  gaveUp: number;
  /** The latest of those messages' error code. */
  gaveUpCode: string | null;
};

type ClaimedRow = { id: number; kind: string; payload: unknown; lease: string; attempts: number };

type DrainOptions = {
  /** Milliseconds this drain may take from its start, the follow-up included. */
  budgetMs?: number;
  /** Send for real (default: whether the owner's chat is configured). False marks every due row skipped. */
  deliver?: boolean;
  /** Wait for a retry due within 30 seconds and run once more (default true). */
  followUp?: boolean;
  /** For checks without the network. */
  fetchImpl?: typeof fetch;
  client?: SupabaseClient;
  /** For checks: the gap between two messages (default PACE_MS). */
  paceMs?: number;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const errorName = (error: unknown) => (error instanceof Error ? error.name : "unknown error");

const emptySummary = (): DrainSummary => ({
  sent: 0,
  retry: 0,
  failed: 0,
  uncertain: 0,
  skipped: 0,
  released: 0,
  rateLimited: false,
  busy: false,
  followUp: false,
  error: false,
  gaveUp: 0,
  gaveUpCode: null,
});

function claimedRows(data: unknown): ClaimedRow[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const r = row as { id?: unknown; kind?: unknown; payload?: unknown; lease_until?: unknown; attempts?: unknown };
    const id = Number(r.id);
    // The lease is passed back exactly as it came (a string with microseconds): it is the claim token.
    return Number.isSafeInteger(id) && typeof r.kind === "string" && typeof r.lease_until === "string"
      ? [{ id, kind: r.kind, payload: r.payload, lease: r.lease_until, attempts: Number(r.attempts) || 1 }]
      : [];
  });
}

/** Every owner-group message is in Russian (the plan's rule), whatever the stored language setting says. */
const MESSAGE_LOCALE = DEFAULT_TELEGRAM_LOCALE;

/**
 * The message about messages that were given up on (migration 0057). When it fails too, that is not reported again, or one
 * broken chat would report itself without end.
 */
function isDeliveryReport(row: ClaimedRow): boolean {
  const payload = row.payload as { view?: unknown; scope?: unknown } | null;
  return payload?.view === "failure" && payload.scope === "telegram_outbox";
}

type RowOutcome = { result: SendOutcome["result"] | "skipped"; code: string | null; retryAfter?: number };

/** Today in Tashkent (UTC+5 all year), "YYYY-MM-DD". */
const tashkentToday = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

/** `promise`, or a rejection after `ms` (the work itself is not stopped, only no longer waited for). */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The gap between the messages of one text fallback that takes several. */
const TEXT_PART_GAP_MS = 1000;

/**
 * Sends `texts` in order, the first always, each further one only while it fits before `deadline` (the row's reserve).
 * The row's outcome is the first message's: once it is delivered, a later part that fails or has no time is only logged
 * (sending the row again would repeat the first). Never throws.
 */
async function sendTexts(texts: string[], deadline: number, fetchImpl?: typeof fetch): Promise<RowOutcome> {
  const first = await sendTelegramText(telegramBotToken, telegramOwnerChatId, texts[0] ?? "", fetchImpl);
  if (first.result !== "sent") return first;
  for (let i = 1; i < texts.length; i++) {
    if (Date.now() + TEXT_PART_GAP_MS + SEND_TIMEOUT_MS > deadline) {
      console.error("telegram drain: text parts left unsent", texts.length - i);
      break;
    }
    await sleep(TEXT_PART_GAP_MS);
    const next = await sendTelegramText(telegramBotToken, telegramOwnerChatId, texts[i], fetchImpl);
    if (next.result !== "sent") {
      console.error("telegram drain: text part not sent", next.result, next.code);
      break;
    }
  }
  return first;
}

/** Sends a prices row (see the top of this file). Never throws. */
async function sendPrices(supabase: SupabaseClient, row: ClaimedRow, fetchImpl?: typeof fetch): Promise<RowOutcome> {
  // The row's own time: what MENU_ROW_RESERVE_MS reserved for it, less its report.
  const deadline = Date.now() + MENU_ROW_RESERVE_MS - RPC_TIMEOUT_MS;
  const day = (row.payload as { day?: unknown } | null)?.day;
  const asOf = typeof day === "string" && ISO_DAY.test(day) ? day : tashkentToday();

  let card: PricesCard;
  try {
    card = buildPricesCard(await loadPricesDay(supabase, asOf, AbortSignal.timeout(MENU_READ_TIMEOUT_MS)));
  } catch (error) {
    console.error("telegram drain: prices read failed", errorName(error));
    if (row.attempts < MAX_ATTEMPTS) return { result: "retry", code: "prices_read" };
    return sendTexts([pricesUnavailableText(asOf)], deadline, fetchImpl);
  }
  const texts = pricesCardTexts(card);
  if (card.count === 0) return sendTexts(texts, deadline, fetchImpl);

  let pngs: Buffer[];
  try {
    pngs = await withTimeout(
      import("./pricesImage").then((image) => image.renderPricesPngs(card)),
      MENU_RENDER_TIMEOUT_MS,
    );
  } catch (error) {
    console.error("telegram drain: prices image failed", errorName(error));
    return sendTexts(texts, deadline, fetchImpl);
  }
  const outcome =
    pngs.length === 1
      ? await sendTelegramPhoto(telegramBotToken, telegramOwnerChatId, pngs[0], pricesCaption(card), `prices-${asOf}.png`, fetchImpl)
      : await sendTelegramMediaGroup(
          telegramBotToken,
          telegramOwnerChatId,
          pngs,
          pricesCaption(card),
          (i) => `prices-${asOf}-${i + 1}.png`,
          fetchImpl,
        );
  // Surely not delivered and a retry would not help (Telegram refused the pictures): the same list as text.
  if (outcome.result === "failed") {
    console.error("telegram drain: prices photo refused", outcome.code);
    return sendTexts(texts, deadline, fetchImpl);
  }
  return outcome;
}

/** How many waiting customers the digest names; the rest are counted. */
const WAITING_LISTED = 10;

/**
 * The digest's payload with the orders waiting for a call (status 'new', oldest first): number, name and phone, read at
 * send time (Jasurbek asked for names and phones on 18 Dec 2026). Added only to the text being sent, never written to
 * the outbox, so the stored payload stays free of personal data. A failed read sends the digest without the list.
 */
async function withWaiting(supabase: SupabaseClient, payload: unknown): Promise<unknown> {
  const base = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  try {
    const { data, error, count } = await supabase
      .from("orders")
      .select("number, customer_name, phone", { count: "exact" })
      .eq("status", "new")
      .order("created_at", { ascending: true })
      .limit(WAITING_LISTED)
      .abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS));
    if (error || !data) {
      console.error("telegram drain: waiting read failed", error?.code);
      return base;
    }
    return {
      ...base,
      // The live count, so the header and "и ещё N" match the list (the stored new_orders is from when it was queued).
      new_orders: count ?? data.length,
      waiting: data.map((o) => ({ number: o.number, name: o.customer_name, phone: o.phone })),
    };
  } catch (error) {
    console.error("telegram drain: waiting read failed", errorName(error));
    return base;
  }
}

/** Sends a menu row (see the top of this file for every case). Never throws. */
async function sendMenu(supabase: SupabaseClient, row: ClaimedRow, fetchImpl?: typeof fetch): Promise<RowOutcome> {
  if ((row.payload as { view?: unknown } | null)?.view === "prices") return sendPrices(supabase, row, fetchImpl);
  const sendText = (text: string) => sendTelegramText(telegramBotToken, telegramOwnerChatId, text, fetchImpl);
  const payload = row.payload;
  const day = (payload as { day?: unknown } | null)?.day;
  if (typeof day !== "string") return sendText(renderTelegramMessage("menu", payload, MESSAGE_LOCALE));
  const today = tashkentToday();
  if (day < today) return { result: "skipped", code: "menu_past" };

  let card: MenuCard;
  try {
    const input = await loadMenuDay(supabase, day, AbortSignal.timeout(MENU_READ_TIMEOUT_MS));
    if (!input) {
      return sendText(renderTelegramMessage("menu", { ...(payload as object), empty: true }, MESSAGE_LOCALE));
    }
    card = buildMenuCard(input, today);
  } catch (error) {
    console.error("telegram drain: menu read failed", errorName(error));
    // Later, while attempts remain; on the last one, the short text rather than nothing.
    if (row.attempts < MAX_ATTEMPTS) return { result: "retry", code: "menu_read" };
    return sendText(renderTelegramMessage("menu", payload, MESSAGE_LOCALE));
  }

  // One picture per program (an album when there are several); the same menu as text when drawing fails.
  let pngs: Buffer[];
  try {
    pngs = await withTimeout(
      import("./menuImage").then((image) => image.renderMenuPngs(card)),
      MENU_RENDER_TIMEOUT_MS,
    );
  } catch (error) {
    console.error("telegram drain: menu image failed", errorName(error));
    return sendText(menuCardText(card));
  }
  if (pngs.length === 0) return sendText(menuCardText(card));
  const outcome =
    pngs.length === 1
      ? await sendTelegramPhoto(telegramBotToken, telegramOwnerChatId, pngs[0], menuCardCaption(card), `menu-${day}.png`, fetchImpl)
      : await sendTelegramMediaGroup(
          telegramBotToken,
          telegramOwnerChatId,
          pngs,
          menuCardCaption(card),
          (i) => `menu-${day}-${i + 1}.png`,
          fetchImpl,
        );
  // Surely not delivered and a retry would not help (Telegram refused the pictures): the same menu as text.
  if (outcome.result === "failed") {
    console.error("telegram drain: menu photo refused", outcome.code);
    return sendText(menuCardText(card));
  }
  return outcome;
}

async function rpc(supabase: SupabaseClient, fn: string, args: Record<string, unknown>) {
  try {
    const { data, error } = await supabase.rpc(fn, args).abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS));
    if (error) {
      console.error(`telegram drain: ${fn} failed`, error.code);
      return { ok: false as const, data: null };
    }
    return { ok: true as const, data };
  } catch (error) {
    console.error(`telegram drain: ${fn} failed`, errorName(error));
    return { ok: false as const, data: null };
  }
}

/** applied: the row was updated. no_row: this claim no longer holds it. call_failed: the database did not answer. */
type FinishResult = "applied" | "no_row" | "call_failed";

/** Reports one row with its claim token. A failed report keeps the lease: the row becomes uncertain, never resent. */
async function finish(
  supabase: SupabaseClient,
  row: ClaimedRow,
  status: string,
  code: string | null,
  retryAfter?: number,
): Promise<FinishResult> {
  const result = await rpc(supabase, "telegram_finish", {
    p_id: row.id,
    p_lease: row.lease,
    p_status: status,
    p_error: code,
    p_retry_after: retryAfter ?? null,
  });
  if (!result.ok) return "call_failed";
  return result.data === true ? "applied" : "no_row";
}

type RunResult = { summary: DrainSummary; nextRetryInMs: number | null };

/** One run (steps 1–3 above) within `budgetMs` from `started`. */
async function runOnce(
  supabase: SupabaseClient,
  options: { deliver: boolean; budgetMs: number; paceMs: number; fetchImpl?: typeof fetch },
): Promise<RunResult> {
  const started = Date.now();
  const summary = emptySummary();
  const { deliver, budgetMs, paceMs } = options;
  // Room for one more pause, send and report before the time is up; a menu row needs room for its worst case.
  const hasTime = () => Date.now() - started < budgetMs - paceMs - SEND_TIMEOUT_MS - RPC_TIMEOUT_MS;
  const hasTimeForMenu = () => Date.now() - started < budgetMs - paceMs - MENU_ROW_RESERVE_MS;
  // Menu rows this run had no room for: released once, then left alone (a claim would hand them back every time).
  const deferred = new Set<number>();
  let onlyDeferredLeft = false;
  const limit = deliver ? MAX_MESSAGES : MAX_SKIPPED;
  let handled = 0;
  let lastSendAt: number | null = null;
  let nextRetryInMs: number | null = null;

  while (true) {
    const begun = await rpc(supabase, "telegram_drain_begin", { p_seconds: Math.ceil(budgetMs / 1000) + 10 });
    if (!begun.ok) {
      summary.error = true;
      break;
    }
    const token = typeof begun.data === "string" ? begun.data : null;
    if (!token) {
      // Another drain is running: it reports what is due when it ends and takes it then.
      summary.busy = handled === 0;
      break;
    }

    const handledBefore = handled;
    while (handled < limit && hasTime() && !summary.rateLimited) {
      const claimed = await rpc(supabase, "telegram_claim", {
        p_limit: Math.min(deliver ? BATCH : SKIP_BATCH, limit - handled),
      });
      if (!claimed.ok) {
        summary.error = true;
        break;
      }
      const rows = claimedRows(claimed.data);
      if (rows.length === 0) break;
      const fresh = rows.filter((row) => !deferred.has(row.id));
      if (fresh.length === 0) {
        // Nothing but menu rows already put off: hand them back and stop, rather than claim them again and again.
        for (const row of rows) await finish(supabase, row, "release", null);
        onlyDeferredLeft = true;
        break;
      }
      handled += fresh.length;

      for (const row of rows) {
        if (!deliver) {
          if ((await finish(supabase, row, "skipped", "not_configured")) === "applied") summary.skipped++;
          continue;
        }
        if (deferred.has(row.id)) {
          await finish(supabase, row, "release", null);
          continue;
        }
        if (summary.rateLimited || !hasTime() || (row.kind === "menu" && !hasTimeForMenu())) {
          if (row.kind === "menu") deferred.add(row.id);
          if ((await finish(supabase, row, "release", null)) === "applied") summary.released++;
          continue;
        }
        if (lastSendAt !== null) {
          const wait = lastSendAt + paceMs - Date.now();
          if (wait > 0) await sleep(wait);
        }
        lastSendAt = Date.now();
        const payload = row.kind === "digest" ? await withWaiting(supabase, row.payload) : row.payload;
        const outcome: RowOutcome =
          row.kind === "menu"
            ? await sendMenu(supabase, row, options.fetchImpl)
            : await sendTelegramText(
                telegramBotToken,
                telegramOwnerChatId,
                renderTelegramMessage(row.kind, payload, MESSAGE_LOCALE),
                options.fetchImpl,
              );
        if (outcome.result !== "sent") console.error("telegram drain: not sent", row.kind, outcome.result, outcome.code);
        if (outcome.code === "http_429") summary.rateLimited = true;
        const finished = await finish(supabase, row, outcome.result, outcome.code, outcome.retryAfter);
        if (finished === "applied") summary[outcome.result]++;
        // telegram_finish ends a retry as failed on the last attempt. When its call failed the message is lost all the
        // same, so it counts here too; the run itself goes on (summary.error is not set).
        const undelivered = outcome.result === "failed" || (outcome.result === "retry" && row.attempts >= MAX_ATTEMPTS);
        if (undelivered && finished !== "no_row" && !isDeliveryReport(row)) {
          summary.gaveUp++;
          summary.gaveUpCode = outcome.code;
        }
      }
    }

    const ended = await rpc(supabase, "telegram_drain_end", { p_token: token });
    const info = (ended.data ?? {}) as { due?: unknown; next_retry_in?: unknown };
    const nextIn = Number(info.next_retry_in);
    nextRetryInMs = info.next_retry_in != null && Number.isFinite(nextIn) ? Math.max(nextIn, 0) * 1000 : null;
    // Rows queued while the mark was held (their own drain found it taken): take them now, if there is room.
    const due = Number(info.due) || 0;
    // A pass that claimed nothing (the due rows are locked by a save still open) stops here instead of spinning.
    const progressed = handled > handledBefore;
    if (
      !ended.ok ||
      summary.error ||
      summary.rateLimited ||
      onlyDeferredLeft ||
      !progressed ||
      due === 0 ||
      handled >= limit ||
      !hasTime()
    ) {
      break;
    }
  }

  return { summary, nextRetryInMs };
}

function merge(a: DrainSummary, b: DrainSummary): DrainSummary {
  return {
    sent: a.sent + b.sent,
    retry: a.retry + b.retry,
    failed: a.failed + b.failed,
    uncertain: a.uncertain + b.uncertain,
    skipped: a.skipped + b.skipped,
    released: a.released + b.released,
    rateLimited: a.rateLimited || b.rateLimited,
    busy: a.busy,
    followUp: true,
    error: a.error || b.error,
    gaveUp: a.gaveUp + b.gaveUp,
    gaveUpCode: b.gaveUpCode ?? a.gaveUpCode,
  };
}

/** Delivers (or, without a chat, skips) what is due, with at most one follow-up run for a near retry. Never throws. */
export async function drainTelegramOutbox(options: DrainOptions = {}): Promise<DrainSummary> {
  const summary = await drain(options);
  if (summary.gaveUp > 0) {
    const code = summary.gaveUpCode ?? "unknown";
    reportFailure("telegram_outbox", { code, message: `telegram outbox: gave up on a message (${code})` }, { step: "send" });
  } else if (summary.error) {
    reportFailure(
      "telegram_outbox",
      { code: "database_error", message: "telegram outbox: the run stopped on a database error" },
      { step: "database" },
    );
  }
  return summary;
}

async function drain(options: DrainOptions): Promise<DrainSummary> {
  const started = Date.now();
  const budget = options.budgetMs ?? ACTION_DRAIN_BUDGET_MS;
  const deliver = options.deliver ?? isOwnerTelegramConfigured;
  const paceMs = options.paceMs ?? PACE_MS;
  const remaining = () => budget - (Date.now() - started);

  try {
    const supabase = options.client ?? createSecretClient();
    const run = { deliver, paceMs, fetchImpl: options.fetchImpl };
    const first = await runOnce(supabase, { ...run, budgetMs: remaining() });

    // One follow-up for a retry due within 30 seconds (a 429's retry_after, or the first 30-second backoff), when the
    // wait and one more send still fit. Once, never a loop.
    const wait = first.nextRetryInMs;
    const minRun = paceMs + SEND_TIMEOUT_MS + 3 * 5000;
    if (
      deliver &&
      (options.followUp ?? true) &&
      !first.summary.error &&
      wait !== null &&
      wait <= FOLLOW_UP_WAIT_MAX_MS &&
      remaining() - wait - 500 >= minRun
    ) {
      await sleep(wait + 500);
      const second = await runOnce(supabase, { ...run, budgetMs: remaining() });
      return merge(first.summary, second.summary);
    }
    return first.summary;
  } catch (error) {
    console.error("telegram drain: failed", errorName(error));
    return { ...emptySummary(), error: true };
  }
}

/**
 * Delivers what the action just queued, after the response is sent: a Telegram outage never slows or fails the save.
 * Does nothing unless the owner's chat is configured (then the rows wait, and the daily endpoint skips them). Never
 * throws.
 */
export function scheduleTelegramDrain(): void {
  if (!isOwnerTelegramConfigured) return;
  try {
    after(async () => {
      await drainTelegramOutbox();
    });
  } catch (error) {
    console.error("telegram drain: not scheduled", errorName(error));
  }
}
