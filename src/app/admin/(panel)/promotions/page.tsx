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
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { PageIntro } from "../../kit/PageIntro";
import { Panel } from "../../kit/Panel";
import { TopBarActions } from "../../shell/TopBarSlot";
import { DurationsForm } from "../programs/Forms";
import { PromotionsList, type PromotionCard } from "./PromotionsList";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).promotions.title };
}

/** Running first, then the ones still to come, then the switched off, then the ended; newest first within each. */
const STATE_ORDER: PromotionState[] = ["running", "scheduled", "off", "ended"];

/**
 * Promotions (owner only; docs/plans/promotions.md, slice 1): every promotion with its state on today's Tashkent day,
 * percent, lengths, programs and dates, a switch that turns it on or off at once, and a link to edit it. Below them,
 * the length discounts (moved here from Programs and prices on 14 Dec 2026; discounts, not markups, since
 * docs/plans/any-length-orders.md): the percent off the price per day from each tier's number of days.
 * The list takes the page's width as cards under state chips with "New promotion" at their right end
 * (docs/plans/warm-wide-motion.md, slice 7); the discounts form keeps its 72 rem column.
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
      <div className="adm-page">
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

  const cards: PromotionCard[] = rows.map(({ promotion: p, state }) => {
    const lengths =
      p.durations.length === 0 ? tp.allDurations : [...p.durations].sort((a, b) => a - b).map((d) => tp.days(d)).join(", ");
    const names = p.programIds.map((id) => programName.get(id) ?? "—");
    return {
      id: p.id,
      name: p.names[locale],
      state,
      percent: tp.pct(p.percentOff),
      durations: tp.durationsLine(lengths),
      programs: tp.programsLine(names.length === 0 ? tp.allPrograms : names.join(", ")),
      dates: tp.dates(formatDay(p.startsOn, locale), p.endsOn === null ? null : formatDay(p.endsOn, locale)),
      active: p.active,
    };
  });

  return (
    <div className="adm-page">
      <PageIntro>{tp.lead}</PageIntro>
      {cards.length === 0 ? (
        <Panel>
          <EmptyState icon={BadgePercent} action={addLink}>
            {tp.empty}
          </EmptyState>
        </Panel>
      ) : (
        <PromotionsList cards={cards} states={STATE_ORDER} locale={locale} />
      )}
      {durations.length > 0 && (
        <div className="grid w-full max-w-[72rem]">
          <DurationsForm durations={durations.map((d) => ({ ...d, markup_pct: Number(d.markup_pct) }))} locale={locale} />
        </div>
      )}
    </div>
  );
}
