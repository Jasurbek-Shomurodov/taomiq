import "server-only";
import { after } from "next/server";
import { isAnalyticsEnabled } from "@/lib/analytics/config";
import { createSecretClient } from "@/lib/supabase/secret";
import { isOwnerTelegramConfigured } from "@/lib/telegram/config";
import {
  deliverFailure,
  describeFailure,
  type FailureChannels,
  type FailureExtra,
  type FailureReport,
  type FailureScope,
} from "./failure";

/*
 * Failures a person should hear about (docs/plans/review-high-fixes.md, slice 6). A caught failure that is only logged
 * is seen by nobody, so the places where it matters also call reportFailure(). It tells
 *   - PostHog error tracking, when analytics is on: every failure;
 *   - the Telegram group, through the outbox (telegram_queue_failure, migration 0057): one short Russian message, at most
 *     one per scope in any 60 minutes.
 * What either may say is decided in failure.ts: never a customer's name, phone or address, nor an order's contents.
 *
 * Best effort: it never throws, and it runs after the response (after(), as the order alert does), so it never delays the
 * customer. When the database itself is down no message can be queued; PostHog still hears of it.
 */

const QUEUE_TIMEOUT_MS = 5000;
/** The delivery after a report: a few messages. What it has no time for goes with the next drain. */
const DRAIN_BUDGET_MS = 20_000;

/**
 * The Production deployment only: an error of `next dev`, a local `next start` or a Preview is no news for the group, and
 * must not use up the hour of a real one, even when that machine holds the bot's token.
 */
const tellsTelegram =
  isOwnerTelegramConfigured && process.env.NODE_ENV === "production" && process.env.VERCEL_ENV === "production";

/** False when the scope's message of the last hour is already there, or when it could not be queued (logged by code). */
async function queue(report: FailureReport): Promise<boolean> {
  const { data, error } = await createSecretClient()
    .rpc("telegram_queue_failure", {
      p_scope: report.scope,
      p_code: report.code,
      p_route: report.route,
      p_step: report.step,
    })
    .abortSignal(AbortSignal.timeout(QUEUE_TIMEOUT_MS));
  if (error) {
    console.error("failure report: not queued", report.scope, error.code);
    return false;
  }
  return data === "queued";
}

const channels: FailureChannels = {
  capture: isAnalyticsEnabled
    ? async (report) => (await import("@/lib/analytics/server")).captureFailure(report)
    : null,
  queue: tellsTelegram ? queue : null,
  // Loaded only here: the drain reports its own failures through this file, and the order action stays light.
  drain: async () => {
    const { drainTelegramOutbox } = await import("@/lib/telegram/drain");
    await drainTelegramOutbox({ budgetMs: DRAIN_BUDGET_MS, followUp: false });
  },
};

/**
 * Runs the report after the response and returns null. Without a request to run it after, it starts at once and the promise
 * is returned: error tracking and the queue only (a few seconds at most), as the response may be waiting for it; the queued
 * message goes with the next drain.
 */
function schedule(report: FailureReport): Promise<void> | null {
  try {
    after(() => deliverFailure(report, channels));
    return null;
  } catch {
    return deliverFailure(report, { ...channels, drain: null });
  }
}

/** Reports a caught failure, after the response. Never throws, returns at once. */
export function reportFailure(scope: FailureScope, error: unknown, extra?: FailureExtra): void {
  if (!channels.capture && !channels.queue) return;
  try {
    void schedule(describeFailure(scope, error, extra));
  } catch (failure) {
    console.error("failure report: not made", scope, failure instanceof Error ? failure.name : "unknown error");
  }
}

/**
 * The same for an error Next.js caught itself in the back office (src/instrumentation.ts). Next.js awaits it, and some of
 * those calls come when the request's own scope is gone: then the report is awaited here, or the function could be frozen
 * before it is sent. Never throws.
 */
export async function reportAdminError(error: unknown, route: string): Promise<void> {
  if (!channels.capture && !channels.queue) return;
  try {
    await schedule(describeFailure("admin", error, { route }));
  } catch (failure) {
    console.error("failure report: not made", "admin", failure instanceof Error ? failure.name : "unknown error");
  }
}
