import { createHash, timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { addDays, tashkentDay } from "@/lib/admin/stats";
import { reportFailure } from "@/lib/ops/report-failure";
import { createSecretClient, isOrderingConfigured } from "@/lib/supabase/secret";
import { cronSecret, isOwnerTelegramConfigured } from "@/lib/telegram/config";
import { drainTelegramOutbox } from "@/lib/telegram/drain";

/**
 * The daily run of the owner group's Telegram messages (docs/plans/zarkebab-feature-port.md, slice 9a): once a day at
 * 08:00 Tashkent, by the schedule "telegram-daily" in vercel.json. It
 *   1. skips pending messages due for more than 24 hours (telegram_expire), so switching the chat on later never floods
 *      it with old news;
 *   2. queues the morning digest for the Tashkent day, once per day however often it is called (dedupe_key
 *      digest:<day>; nothing when the owner switched the digest off or no chat is configured);
 *   2b. queues tomorrow's menu card (docs/plans/telegram-menu-and-changes.md, migration 0042: the kitchen cooks for
 *      tomorrow), once per day (dedupe_key menu:<day>; nothing when the day has no menu or no chat is configured);
 *   3. delivers what is due (at most 20 messages, one every 3 seconds), or, without a chat configured, marks it skipped.
 *
 * Served as taomiq.uz/api/telegram/daily: src/proxy.ts never sees /api/* (its matcher skips it), so the path is not
 * redirected to a locale. Protected by CRON_SECRET, which Vercel sends as "Authorization: Bearer <CRON_SECRET>": 503
 * while the secret is not configured, 401 for any other header (compared in constant time). GET (the schedule) and
 * POST both run it. The answer holds counts only. A step that fails is reported (reportFailure: PostHog and the Telegram
 * group); the drain reports its own failures.
 */

/*
 * What the scheduler must send: GET https://taomiq.uz/api/telegram/daily with the header
 *   Authorization: Bearer <the value of CRON_SECRET in the Production environment>
 * Vercel adds that header itself when CRON_SECRET is set (schedule "telegram-daily", a path target). A 401 in the
 * schedule's execution history means the secret or the header is wrong (the variable missing from Production, set after
 * the last deployment, or different from what is sent); a 503 means CRON_SECRET is not set at all.
 */

/**
 * The whole run, from the request's start, and a failure's report after the response stay inside this (Vercel allows up to
 * 300 s with Fluid compute).
 */
export const maxDuration = 180;
/**
 * All the work of one call, counted from the request's start: expire, digest, menu and the drain. Room for the menu
 * card's worst case (about 50 s: menu read, drawing, photo upload and a text fallback, each with its own deadline, in
 * src/lib/telegram/drain.ts) after the digest and a few other messages, well before maxDuration. A menu row
 * there is no room for waits for the next drain.
 */
const RUN_BUDGET_MS = 105_000;

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" } as const;

const json = (body: unknown, status: number) => Response.json(body, { status, headers: HEADERS });

/** Constant-time: both sides are hashed first, so neither the length nor a prefix of the secret leaks. */
function authorized(header: string | null, secret: string): boolean {
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  const given = createHash("sha256").update(header ?? "").digest();
  return timingSafeEqual(expected, given);
}

type StepError = { code?: string; message: string };

/** Logs a failed step by its code and reports it. */
function stepFailed(step: "expire" | "digest" | "menu", error: StepError): void {
  console.error(`telegram daily: ${step} failed`, error.code);
  reportFailure("telegram_daily", error, { step });
}

async function run(request: Request): Promise<Response> {
  const started = Date.now();
  await connection();
  if (!cronSecret) return json({ error: "not_configured" }, 503);
  if (!authorized(request.headers.get("authorization"), cronSecret)) return json({ error: "unauthorized" }, 401);
  if (!isOrderingConfigured) return json({ error: "database_not_configured" }, 503);

  const supabase = createSecretClient();
  const day = tashkentDay(new Date())!;

  let expired: number | null = null;
  const expire = await supabase.rpc("telegram_expire").abortSignal(AbortSignal.timeout(10_000));
  if (expire.error) stepFailed("expire", expire.error);
  else expired = Number(expire.data) || 0;

  let digest: string = "not_configured";
  if (isOwnerTelegramConfigured) {
    const queued = await supabase
      .rpc("telegram_queue_digest", { p_day: day })
      .abortSignal(AbortSignal.timeout(15_000));
    if (queued.error) {
      stepFailed("digest", queued.error);
      digest = "failed";
    } else {
      digest = typeof queued.data === "string" ? queued.data : "unknown";
    }
  }

  let menu: string = "not_configured";
  if (isOwnerTelegramConfigured) {
    const queued = await supabase
      .rpc("telegram_queue_menu", { p_day: addDays(day, 1) })
      .abortSignal(AbortSignal.timeout(10_000));
    if (queued.error) {
      stepFailed("menu", queued.error);
      menu = "failed";
    } else {
      menu = typeof queued.data === "string" ? queued.data : "unknown";
    }
  }

  // What is left of the run's time after the expire, digest and menu calls, so the function never outlives maxDuration.
  const drained = await drainTelegramOutbox({ budgetMs: RUN_BUDGET_MS - (Date.now() - started), client: supabase });
  const failed = expire.error !== null || digest === "failed" || menu === "failed" || drained.error;
  return json({ day, expired, digest, menu, drained }, failed ? 500 : 200);
}

export async function GET(request: Request): Promise<Response> {
  return run(request);
}

export async function POST(request: Request): Promise<Response> {
  return run(request);
}
