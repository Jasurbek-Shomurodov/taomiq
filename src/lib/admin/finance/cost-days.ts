import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";
import { requireOwner } from "../auth";

/**
 * The daily cost record (docs/plans/cost-history.md, slice 2; migration 0038): record_cost_days() stores every finished
 * Tashkent day not stored yet (never the running day), at most 62 a call, skipping the days of a closed month, and is
 * safe to call any number of times. The nightly route (src/app/api/costs/daily) calls it with the secret key at 00:10;
 * Finance calls it with the owner's session, so a missed night heals the next time the owner opens Finance.
 */
export type CostDaysRun = {
  recorded: { day: string; late: boolean }[];
  through: string | null;
  more: boolean;
  /** The days of a closed month this call left unrecorded, or null. */
  skippedClosed: { from: string; to: string } | null;
};

export type CostDaysResult = { ok: true; run: CostDaysRun } | { ok: false; code: string };

function parseRun(data: unknown): CostDaysRun {
  const raw = (data ?? {}) as { recorded?: unknown; through?: unknown; more?: unknown; skipped_closed?: unknown };
  const recorded = Array.isArray(raw.recorded)
    ? raw.recorded.flatMap((r) => {
        const row = r as { day?: unknown; late?: unknown };
        return typeof row.day === "string" ? [{ day: row.day, late: row.late === true }] : [];
      })
    : [];
  const skipped = (raw.skipped_closed ?? null) as { from?: unknown; to?: unknown } | null;
  return {
    recorded,
    through: typeof raw.through === "string" ? raw.through : null,
    more: raw.more === true,
    skippedClosed:
      skipped && typeof skipped.from === "string" && typeof skipped.to === "string"
        ? { from: skipped.from, to: skipped.to }
        : null,
  };
}

/** Runs the catch-up once. Never throws: a failure comes back as its error code. */
export async function recordCostDays(client: SupabaseClient, timeoutMs: number): Promise<CostDaysResult> {
  try {
    const { data, error } = await client.rpc("record_cost_days").abortSignal(AbortSignal.timeout(timeoutMs));
    if (error) return { ok: false, code: error.code || "unknown" };
    return { ok: true, run: parseRun(data) };
  } catch (e) {
    return { ok: false, code: e instanceof Error && e.name ? e.name : "unknown" };
  }
}

/**
 * Finance's catch-up, once per request (React cache): the Finance layout calls it, and a Finance page that reads the
 * record (slice 3) must await it itself before its reads. A layout and its page render concurrently, so the layout's
 * call alone does not make the healed days visible to the page's reads on the same render; awaiting this in both costs
 * nothing extra, the second await gets the first call's promise. Owner only (requireOwner). Short limit; a failure or a
 * timeout is logged and ignored: Finance still opens, and the days are stored on the next call.
 */
export const catchUpCostDays = cache(async (): Promise<void> => {
  const { supabase } = await requireOwner();
  const result = await recordCostDays(supabase, 4_000);
  if (!result.ok) console.error("cost days: finance catch-up failed", result.code);
});
