"use client";

import { BadgePercent, CalendarClock, CalendarX2, CircleCheck, CirclePause, Plus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import type { PromotionState } from "@/lib/data/promotions";
import { Badge, type Tone } from "../../kit/Badge";
import { ChipFilter } from "../../kit/ChipFilter";
import { PromotionSwitch } from "./PromotionSwitch";

/** One promotion as its card needs it, already worded; the server page builds these in their order. */
export type PromotionCard = {
  id: string;
  name: string;
  state: PromotionState;
  /** "−15%". */
  percent: string;
  durations: string;
  programs: string;
  dates: string;
  active: boolean;
};

const STATE_TONE: Record<PromotionState, Tone> = {
  running: "positive",
  scheduled: "info",
  ended: "caution",
  off: "neutral",
};

const STATE_ICON: Record<PromotionState, LucideIcon> = {
  running: CircleCheck,
  scheduled: CalendarClock,
  off: CirclePause,
  ended: CalendarX2,
};

/**
 * The promotions as cards (docs/plans/warm-wide-motion.md, slice 7): a row of state chips with their counts and "New
 * promotion" at its right end, then a card per promotion: the percent large, its state, name, lengths, programs and
 * dates, and the switch at its foot. The card opens the promotion's form (a dialog over the list) and lifts under the
 * pointer. The chips filter here; a state with nothing in it has no chip.
 */
export function PromotionsList({
  cards,
  states,
  locale,
}: {
  cards: PromotionCard[];
  /** The states in the list's order. */
  states: PromotionState[];
  locale: Locale;
}) {
  const tp = getAdminDictionary(locale).promotions;
  const [state, setState] = useState<PromotionState | null>(null);
  const count = (key: PromotionState) => cards.filter((card) => card.state === key).length;
  const shown = state ? cards.filter((card) => card.state === state) : cards;

  return (
    <>
      {/* The button is a chip's height and sits on the chips' first row when they wrap onto more. */}
      <div className="adm-list-toolbar items-start max-sm:flex-nowrap">
        <div className="min-w-0 flex-1">
          <ChipFilter
            label={tp.filterAria}
            value={state}
            onChange={setState}
            chips={[
              { key: null, label: tp.filterAll, icon: BadgePercent, count: cards.length },
              ...states
                .filter((key) => count(key) > 0)
                .map((key) => ({ key, label: tp.states[key], icon: STATE_ICON[key], count: count(key) })),
            ]}
          />
        </div>
        <Link href="/promotions/new" title={tp.add} className="adm-btn adm-btn-primary ml-auto min-h-11 shrink-0">
          <Plus aria-hidden="true" />
          <span className="max-sm:sr-only">{tp.add}</span>
        </Link>
      </div>

      <ul aria-label={tp.listAria} className="adm-card-grid motion-stagger">
        {shown.map((card) => (
          <li key={card.id} className="min-w-0" data-promotion-row={card.state}>
            <article className="adm-panel adm-panel-flush adm-card-link adm-photo-card">
              {/* The words are one link, named by the promotion's name alone. */}
              <Link
                href={`/promotions/${card.id}`}
                className="adm-photo-card-main"
                aria-labelledby={`promotion-${card.id}`}
              >
                <div className="adm-photo-card-body">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <span className="adm-promo-figure">{card.percent}</span>
                    <Badge tone={STATE_TONE[card.state]} status>
                      {tp.states[card.state]}
                    </Badge>
                  </div>
                  <h2 id={`promotion-${card.id}`} className="mt-1 font-semibold leading-snug text-adm-text [overflow-wrap:anywhere]">
                    {card.name}
                  </h2>
                  <p className="adm-caption">{card.durations}</p>
                  <p className="adm-caption">{card.programs}</p>
                  <p className="adm-caption tabular-nums">{card.dates}</p>
                </div>
              </Link>
              <div className="adm-photo-card-foot justify-between">
                <span className="adm-caption">{tp.active}</span>
                <PromotionSwitch id={card.id} name={card.name} active={card.active} locale={locale} />
              </div>
            </article>
          </li>
        ))}
      </ul>
    </>
  );
}
