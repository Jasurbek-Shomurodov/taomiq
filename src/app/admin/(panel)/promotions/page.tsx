import { BadgePercent, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import { requireOwner, requireStaff } from "@/lib/admin/auth";
import { formatDay } from "@/lib/admin/orders";
import { listPromotions } from "@/lib/admin/promotion-queries";
import { listDurations, listPrograms } from "@/lib/admin/queries";
import { promotionState, type Promotion, type PromotionState } from "@/lib/data/promotions";
import type { Duration, Program } from "@/lib/data/types";
import { tashkentToday } from "@/lib/order/days";
import { Badge, type Tone } from "../../kit/Badge";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { PageIntro } from "../../kit/PageIntro";
import { Panel } from "../../kit/Panel";
import { TopBarActions } from "../../shell/TopBarSlot";
import { DurationsForm } from "../programs/Forms";
import { PromotionSwitch } from "./PromotionSwitch";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).promotions.title };
}

const STATE_TONE: Record<PromotionState, Tone> = {
  running: "positive",
  scheduled: "info",
  ended: "caution",
  off: "neutral",
};

/** Running first, then the ones still to come, then the switched off, then the ended; newest first within each. */
const STATE_ORDER: PromotionState[] = ["running", "scheduled", "off", "ended"];

/**
 * Promotions (owner only; docs/plans/promotions.md, slice 1): every promotion with its state on today's Tashkent day,
 * percent, lengths, programs and dates, a switch that turns it on or off at once, and a link to edit it. Below them,
 * the terms and their markups (moved here from Programs and prices on 14 Dec 2026): the regular price of each term.
 */
export default async function PromotionsPage() {
  const { supabase, staff } = await requireOwner();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const tp = t.promotions;
  const today = tashkentToday();

  const addLink = (
    <Link href="/promotions/new" title={tp.add} className="adm-btn adm-btn-primary">
      <Plus aria-hidden="true" />
      <span className="adm-bar-label">{tp.add}</span>
    </Link>
  );

  let promotions: Promotion[];
  let programs: Program[];
  let durations: Duration[];
  try {
    [promotions, programs, durations] = await Promise.all([
      listPromotions(supabase),
      listPrograms(supabase),
      listDurations(supabase),
    ]);
  } catch (error) {
    console.error("promotions failed", error instanceof Error ? error.message : error);
    return (
      <div className="adm-page adm-page-form">
        <TopBarActions>{addLink}</TopBarActions>
        <Notice tone="negative" retry={{ href: "/promotions", label: t.common.retry }}>
          {tp.loadFailed}
        </Notice>
      </div>
    );
  }

  const programName = new Map(programs.map((p) => [p.id, p.name]));
  const rows = promotions
    .map((p) => ({ promotion: p, state: promotionState(p, today) }))
    .sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state));

  return (
    <div className="adm-page adm-page-form">
      <TopBarActions>{addLink}</TopBarActions>
      <div className="grid w-full gap-5">
        <PageIntro>{tp.lead}</PageIntro>
        {rows.length === 0 ? (
          <Panel>
            <EmptyState icon={BadgePercent} action={addLink}>
              {tp.empty}
            </EmptyState>
          </Panel>
        ) : (
          <Panel flush>
            <ul aria-label={tp.listAria} className="divide-y divide-adm-border">
              {rows.map(({ promotion: p, state }) => {
                const name = p.names[locale];
                const lengths =
                  p.durations.length === 0
                    ? tp.allDurations
                    : [...p.durations].sort((a, b) => a - b).map((d) => tp.days(d)).join(", ");
                const names = p.programIds.map((id) => programName.get(id) ?? "—");
                return (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5"
                    data-promotion-row={state}
                  >
                    <span className="w-16 shrink-0 text-xl font-semibold tabular-nums text-adm-text">
                      {tp.pct(p.percentOff)}
                    </span>
                    <div className="grid min-w-0 flex-1 basis-64 gap-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Link href={`/promotions/${p.id}`} className="font-medium text-adm-text underline-offset-2 hover:underline">
                          {name}
                        </Link>
                        <Badge tone={STATE_TONE[state]} status>
                          {tp.states[state]}
                        </Badge>
                      </div>
                      <p className="adm-caption">
                        {tp.durationsLine(lengths)} ·{" "}
                        {tp.programsLine(names.length === 0 ? tp.allPrograms : names.join(", "))}
                      </p>
                      <p className="adm-caption tabular-nums">
                        {tp.dates(formatDay(p.startsOn, locale), p.endsOn === null ? null : formatDay(p.endsOn, locale))}
                      </p>
                    </div>
                    <PromotionSwitch id={p.id} name={name} active={p.active} locale={locale} />
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}
        {durations.length > 0 && (
          <DurationsForm durations={durations.map((d) => ({ ...d, markup_pct: Number(d.markup_pct) }))} locale={locale} />
        )}
      </div>
    </div>
  );
}
