import { createHash, timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { recordCostDays } from "@/lib/admin/finance/cost-days";
import { reportFailure } from "@/lib/ops/report-failure";
import { createSecretClient, isOrderingConfigured } from "@/lib/supabase/secret";
import { cronSecret } from "@/lib/telegram/config";

/**
 * The nightly cost record (docs/plans/cost-history.md, slice 2): at 00:10 Tashkent, by the schedule "costs-daily" in
 * vercel.json, record_cost_days() (migration 0038) stores yesterday, the day that has just finished, with the prices,
 * tech cards and menu as they stand, and any earlier day a missed night left out (at most 62 a call; the answer says
 * when more are left, and the next call takes them). It never stores the running day, so a schedule that fires early
 * or late changes nothing but the late mark: a day stored before 03:00 of the next day is on time. Days of a closed
 * month are skipped (skipped_closed). Idempotent: a second call the same night stores nothing.
 *
 * Served as taomiq.uz/api/costs/daily: src/proxy.ts never sees /api/* (its matcher skips it). Protected exactly like
 * the daily Telegram run (src/app/api/telegram/daily/route.ts), with the same variable, CRON_SECRET, which Vercel sends
 * as "Authorization: Bearer <CRON_SECRET>": 503 while it is not configured, 401 for any other header (compared in
 * constant time). GET (the schedule) and POST both run it. The answer holds the recorded days only, no figures. A failed
 * run is reported (reportFailure: PostHog and the Telegram group).
 */

/** The record (50 s at most) and, after a failed one, its report. */
export const maxDuration = 90;

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" } as const;

const json = (body: unknown, status: number) => Response.json(body, { status, headers: HEADERS });

/** Constant-time: both sides are hashed first, so neither the length nor a prefix of the secret leaks. */
function authorized(header: string | null, secret: string): boolean {
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  const given = createHash("sha256").update(header ?? "").digest();
  return timingSafeEqual(expected, given);
}

async function run(request: Request): Promise<Response> {
  await connection();
  if (!cronSecret) return json({ error: "not_configured" }, 503);
  if (!authorized(request.headers.get("authorization"), cronSecret)) return json({ error: "unauthorized" }, 401);
  if (!isOrderingConfigured) return json({ error: "database_not_configured" }, 503);

  const result = await recordCostDays(createSecretClient(), 50_000);
  if (!result.ok) {
    console.error("costs daily: record failed", result.code);
    reportFailure("costs_daily", { code: result.code, message: `record_cost_days failed: ${result.code}` });
    return json({ error: "failed" }, 500);
  }
  return json(result.run, 200);
}

export async function GET(request: Request): Promise<Response> {
  return run(request);
}

export async function POST(request: Request): Promise<Response> {
  return run(request);
}
