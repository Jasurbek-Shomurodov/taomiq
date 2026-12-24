import { ArrowRight, ChevronDown } from "./icons";
import Link from "next/link";
import type { Dictionary } from "@/i18n";
import { formatSum, plural, type Locale } from "@/i18n/config";
import { DealBadge } from "./DealBadge";
import { promotionPct, type Promotion } from "@/lib/data/promotions";
import { rangeWords } from "@/lib/data/length-words";
import { pricePerDay, type Duration, type Program } from "@/lib/data/types";

/**
 * One program's prices: per calorie level and order length, the price per day and the total for the period,
 * each level linking to the order form with that program and level chosen. Phones get one card per level that
 * opens to its prices (the first one starts open), from md a table. Used on the program page and on /prices, so both always show the same figures; the order
 * form and the Offer structured data compute them with the same pricePerDay().
 *
 * `promotions`: the promotions that apply today (getActivePromotions): a length one of them covers for this program gets
 * a «−15%» badge, and each of its prices the regular one struck through before the price with the promotion.
 */
export function ProgramPrices({
  program,
  durations,
  promotions = [],
  locale,
  t,
}: {
  program: Program;
  durations: Duration[];
  promotions?: readonly Promotion[];
  locale: Locale;
  t: Dictionary;
}) {
  const orderHref = (kcal: number) => `/${locale}/order?program=${program.slug}&kcal=${kcal}`;
  // One column per length discount range (docs/plans/any-length-orders.md, slice 3): "2–6 дней", "14+ дней"; Russian
  // agrees the noun with the last number, Uzbek repeats one form. Its prices are those of the range's first length.
  const durationLabel = (d: Duration) =>
    `${d.is_trial ? `${t.durations.trial} · ` : ""}${rangeWords(d.days, d.max_days, t.durations.dayForms, locale)}`;
  /** "1 197 000 за 7 дней", "7 kun uchun: 1 197 000": a range's total is for its first length. */
  const totalFor = (perDay: number, d: Duration) =>
    t.durations.totalFor
      .replace("{sum}", formatSum(perDay * d.days))
      .replace("{days}", `${d.days} ${plural(d.days, t.durations.dayForms, locale)}`);
  // The percent off each length for this program (0: none).
  const pctOf = (d: Duration) => promotionPct(promotions, program.id, d.days);
  const dealBadge = (d: Duration) => {
    const pct = pctOf(d);
    return pct > 0 ? <DealBadge pct={pct} /> : null;
  };
  /** The regular price struck through, before the price with the promotion; nothing without one. */
  const wasPrice = (variant: Program["variants"][number], d: Duration) =>
    pctOf(d) > 0 ? (
      <s className="mr-1.5 text-sm font-normal text-muted-foreground" data-regular-price>
        <span className="sr-only">{t.durations.regularPrice}: </span>
        {formatSum(pricePerDay(variant.price_per_day, d.markup_pct))}
      </s>
    ) : null;

  return (
    <>
      {/* Phones: one card per calorie level, each a <details>: closed, a row with the level and its lowest price a day;
          open, the durations as a list and a full-width order button. The first level starts open, so the page shows
          how a level reads; six levels closed are one screen instead of six (the page was 3 000 px of prices).
          Without JavaScript it works the same; a closed level's prices stay in the HTML. */}
      <ul className="grid gap-3 md:hidden" data-price-levels>
        {program.variants.map((variant, index) => {
          const lowest = Math.min(...durations.map((d) => pricePerDay(variant.price_per_day, d.markup_pct, pctOf(d))));
          return (
            <li key={variant.id} className="card">
              <details className="disclosure group" open={index === 0}>
                <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-5 py-4">
                  {/* The heading is the summary's own child (a heading inside a <span> is not valid HTML), so a screen
                      reader's list of headings keeps every level. */}
                  <h3 className="min-w-0 flex-1">
                    <span className="display-md block text-foreground tabular-nums">
                      {variant.kcal} <span className="text-base text-muted-foreground">{t.programs.kcal}</span>
                    </span>
                    <span className="mt-1 block text-xs font-normal tracking-normal text-muted-foreground">
                      {variant.meals_per_day} {plural(variant.meals_per_day, t.programs.mealForms, locale)}
                    </span>
                  </h3>
                  {durations.length > 0 && (
                    <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums" data-price-from>
                      <span className="block whitespace-nowrap">
                        {t.hero.from} <span className="text-base font-semibold text-foreground">{formatSum(lowest)}</span>
                      </span>
                      <span className="block whitespace-nowrap">{t.hero.perDay}</span>
                    </span>
                  )}
                  <ChevronDown
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground transition-[rotate] duration-(--duration-base) ease-out-calm group-open:rotate-180"
                  />
                </summary>
                <div className="px-5 pb-5">
                  <dl className="divide-y divide-border border-y border-border tabular-nums">
                    {durations.map((d) => {
                      const perDay = pricePerDay(variant.price_per_day, d.markup_pct, pctOf(d));
                      return (
                        <div key={d.days} className="flex items-baseline justify-between gap-4 py-3">
                          <dt className="text-sm text-foreground">
                            <span className="mr-2">{durationLabel(d)}</span>
                            {dealBadge(d)}
                          </dt>
                          <dd className="text-right">
                            {wasPrice(variant, d)}
                            <span className="font-semibold text-foreground">{formatSum(perDay)}</span>
                            <span className="block text-xs text-muted-foreground">
                              <span className="block">{t.durations.perDay}</span>
                              <span className="block whitespace-nowrap">{totalFor(perDay, d)}</span>
                            </span>
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                  <Link href={orderHref(variant.kcal)} className="btn btn-primary mt-5 min-h-12 w-full">
                    {t.nav.cta}
                    <ArrowRight aria-hidden className="cta-arrow" />
                  </Link>
                </div>
              </details>
            </li>
          );
        })}
      </ul>

      {/* From md: the full table. */}
      <div className="hidden overflow-x-auto card md:block">
        <table className="w-full min-w-[34rem] text-left tabular-nums">
          <thead>
            <tr className="border-b border-border">
              <th className="label p-4 text-muted-foreground">{t.programs.levels}</th>
              {durations.map((d) => (
                <th key={d.days} className="label p-4 text-muted-foreground">
                  <span className="mr-2">{durationLabel(d)}</span>
                  {dealBadge(d)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {program.variants.map((variant) => (
              <tr key={variant.id} className="border-b border-border last:border-0">
                <th className="p-4 text-2xl font-bold tracking-tight text-foreground">
                  {variant.kcal} <span className="text-base text-muted-foreground">{t.programs.kcal}</span>
                  <span className="block text-xs font-normal tracking-normal text-muted-foreground">
                    {variant.meals_per_day} {plural(variant.meals_per_day, t.programs.mealForms, locale)}
                  </span>
                  <Link
                    href={orderHref(variant.kcal)}
                    className="mt-2 inline-block text-sm font-semibold tracking-normal text-foreground underline decoration-foreground/30 underline-offset-4"
                  >
                    {t.nav.cta}
                  </Link>
                </th>
                {durations.map((d) => {
                  const perDay = pricePerDay(variant.price_per_day, d.markup_pct, pctOf(d));
                  return (
                    <td key={d.days} className="p-4">
                      {wasPrice(variant, d)}
                      <span className="font-semibold text-foreground">{formatSum(perDay)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {t.durations.perDay} · {totalFor(perDay, d)}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

