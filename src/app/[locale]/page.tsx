import type { Metadata } from "next";
import { ArrowRight, Check } from "@/components/icons";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FaqList } from "@/components/FaqList";
import { MenuDay } from "@/components/MenuDay";
import { PageTransition } from "@/components/PageTransition";
import { ProgramCards } from "@/components/ProgramCards";
import { RationAnatomy } from "@/components/RationAnatomy";
import { RationLabel } from "@/components/RationLabel";
import { HowItWorks, Included } from "@/components/ServiceSections";
import { WeekCarousel, type WeekCard } from "@/components/WeekCarousel";
import { getDictionary } from "@/i18n";
import { formatSum, isLocale, plural } from "@/i18n/config";
import {
  getActivePromotions,
  getDurations,
  getMenuCycle,
  getMenuDay,
  getPrograms,
  getTodayCycleDay,
  isDemoCatalog,
  menuDayComplete,
} from "@/lib/data/catalog";
import { promotionCovers, promotionPct, promotionRule } from "@/lib/data/promotions";
import { localized } from "@/lib/data/localized";
import { withCycleDays } from "@/lib/data/cycle-copy";
import { getMenuWeek } from "@/lib/data/menu-week";
import { lowestPricePerDay, pricePerDay, dayNutrition, trialAtWeekPrice } from "@/lib/data/types";
import { directAnswer } from "@/lib/direct-answer";
import { pageMetadata } from "@/lib/seo";
import { contacts } from "@/lib/contacts";

export async function generateMetadata({ params }: PageProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return pageMetadata({
    locale,
    path: "",
    title: t.meta.title,
    description: t.meta.description,
    absoluteTitle: true,
  });
}

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  const programs = await getPrograms();
  const minPrice = lowestPricePerDay(programs);

  // "Today's menu" preview: the middle program at its first calorie level.
  const featured = programs.find((p) => p.slug === "balance") ?? programs[0];
  const featuredVariant = featured?.variants[0];
  const today = await getTodayCycleDay();
  // The cycle's length in the chips and the pillars ("30-day menu"); settings.cycle_days, cached with the catalogue.
  const { days: cycleDays } = await getMenuCycle();
  const cycleCopy = (text: string) => withCycleDays(text, cycleDays, t.menu.dayForms, locale);
  const todayMenu = featuredVariant ? await getMenuDay(featuredVariant.id, today) : [];
  // While the cook is still filling the cycle, fall back to day 1. With no dishes on either day the section is left
  // out: an empty box where the proof should be says less than nothing.
  const preview = todayMenu.length > 0 || !featuredVariant ? todayMenu : await getMenuDay(featuredVariant.id, 1);
  // The hero's ration label carries that day's totals only when the day is complete (every meal of the level is
  // on the menu): a half-filled day would print a total the customer never gets.
  const previewTotals =
    featuredVariant && (await menuDayComplete(featuredVariant, preview === todayMenu ? today : 1, preview))
      ? dayNutrition(preview)
      : undefined;

  // The week on a curve (docs/plans/menu-week-carousel.md): the next menu days of the same level, from today on. With
  // fewer than three filled days it is left out.
  const week = featured && featuredVariant ? await getMenuWeek(featuredVariant.id, today) : [];
  const weekCards: WeekCard[] =
    featured && featuredVariant && week.length >= 3
      ? week.map(({ day, entries }) => ({
          day,
          label: `${t.menu.day} ${day}`,
          kcal: `${formatSum(dayNutrition(entries).kcal)} ${t.programs.kcal}`,
          today: day === today ? t.menu.todayMark : undefined,
          href: `/${locale}/menu?program=${featured.slug}&kcal=${featuredVariant.kcal}&day=${day}`,
          meals: entries.map((entry) => ({ slot: t.slots[entry.slot], name: localized(entry.dish, "name", locale) })),
        }))
      : [];

  // The final call to action invites a trial: where the trial costs the same per day as a week, it says so, so the
  // trial never reads like a discount; while a promotion covers the trial, it states the promotion instead. Left out if
  // the durations cannot be read.
  let trialNote = "";
  // The hero's offer line and the final button invite the trial: its length, and the lowest price per day a visitor
  // really pays for it (the cheapest level at the trial's markup, with the promotion that applies to it), by the same
  // rule the order form and the database price it with. Without a trial (or without the durations) the plain "from" line.
  let trial: {
    days: number;
    label: string;
    href: string;
    offerHref: string;
    price: number | null;
    dealPct: number;
  } | null = null;
  try {
    const [durations, promotions] = await Promise.all([getDurations(), getActivePromotions()]);
    const trialDuration = durations.find((d) => d.is_trial);
    // The promotions that cover the trial for some program: their rule replaces "the same price as a week".
    const trialPromotions = trialDuration
      ? promotions.filter((promo) =>
          programs.some((p) => p.variants.length > 0 && promotionCovers(promo, { programId: p.id, days: trialDuration.days })),
        )
      : [];
    if (trialPromotions.length > 0) {
      trialNote = trialPromotions.map((promo) => promotionRule(promo, locale, t.durations)).join(" ");
    } else if (trialAtWeekPrice(durations)) trialNote = t.durations.trialSamePrice;
    if (trialDuration) {
      // The level a visitor pays least for on the trial (ties: the lower base price, then the first in catalogue
      // order; without a promotion that is the level with the lowest base price). A promotion may cover one program
      // only, so each level is priced with its own.
      let cheapest: { program: string; kcal: number; base: number; price: number; pct: number } | null = null;
      for (const p of programs) {
        const pct = promotionPct(promotions, p.id, trialDuration.days);
        for (const v of p.variants) {
          const price = pricePerDay(v.price_per_day, trialDuration.markup_pct, pct);
          if (!cheapest || price < cheapest.price || (price === cheapest.price && v.price_per_day < cheapest.base)) {
            cheapest = { program: p.slug, kcal: v.kcal, base: v.price_per_day, price, pct };
          }
        }
      }
      trial = {
        days: trialDuration.days,
        label: `${trialDuration.days} ${plural(trialDuration.days, t.durations.dayForms, locale)}`,
        href: `/${locale}/order?days=${trialDuration.days}`,
        // The offer line names the cheapest level's price, so it opens the form on that level: the bar then shows
        // exactly the number the line promised.
        offerHref: cheapest
          ? `/${locale}/order?program=${cheapest.program}&kcal=${cheapest.kcal}&days=${trialDuration.days}`
          : `/${locale}/order?days=${trialDuration.days}`,
        price: cheapest?.price ?? null,
        dealPct: cheapest?.pct ?? 0,
      };
    }
  } catch (error) {
    console.error("home: durations unavailable", error);
  }
  const [offerBefore, offerAfter] = t.hero.trialOffer.replace("{days}", trial?.label ?? "").split("{price}");

  return (
    <PageTransition>
      {/* Hero. .hero-ground: the editorial ground it shares with the ration anatomy further down (globals.css). Then the
          product first (docs/plans/landing-conversion.md, slice 2): programs, today's menu and the week, then how it
          works, the ration story, what is included, the FAQ and the final call to action. */}
      <section className="hero-ground bg-forest text-ivory">
        <div
          className={`container-page grid gap-10 py-16 md:items-center md:py-24 ${featuredVariant ? "md:grid-cols-[1.3fr_1fr]" : ""}`}
        >
          <div className="hero-enter">
            <p className="label text-ivory/70">{t.hero.eyebrow}</p>
            {/* Two-tone headline: the accent line a step quieter than the first (gold stays for the ground's dots). */}
            {/* At most 10 em wide: in the wide column of a full-HD window the lines stay as balanced as at 1440. */}
            <h1 className="mt-5 max-w-[10em] display-xl text-balance">
              {t.hero.title}
              <br />
              <span className="text-ivory/60">{t.hero.titleAccent}</span>
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-ivory/80 sm:text-lg">{t.hero.subtitle}</p>
            {/* Proof next to the ask: only facts the site already states (halal in the FAQ, delivery in the price,
                the open menu of the whole cycle). */}
            <ul className="mt-5 flex flex-wrap gap-2" data-hero-chips>
              {t.hero.chips.map(cycleCopy).map((chip) => (
                <li
                  key={chip}
                  className="inline-flex items-center gap-1.5 rounded-full border border-ivory/20 px-3 py-1.5 text-sm text-ivory/90"
                >
                  <Check aria-hidden className="size-4 shrink-0 text-ivory/70" strokeWidth={2} />
                  {chip}
                </li>
              ))}
            </ul>
            {/* .hero-cta: the phone call-to-action bar waits until these buttons scroll away. */}
            <div className="hero-cta mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <Link href={`/${locale}/order`} className="btn btn-accent w-full sm:w-auto">
                {t.hero.cta}
                <ArrowRight aria-hidden className="cta-arrow" />
              </Link>
              <Link href={`/${locale}/menu`} className="btn btn-outline btn-tracked w-full text-ivory sm:w-auto">
                {t.hero.secondary}
              </Link>
            </div>
            {/* The offer, one quiet line: the trial and the lowest price a visitor really pays for it. Never a
                struck-through price here. Without a trial, the plain "from" price. */}
            {trial && trial.price !== null ? (
              <p className="mt-4 text-sm text-ivory/70" data-hero-offer>
                <Link
                  href={trial.offerHref}
                  className="link inline-flex min-h-11 items-center gap-1 font-semibold text-ivory sm:min-h-0"
                >
                  <span>
                    {offerBefore}
                    <span className="tabular-nums">{formatSum(trial.price)}</span>
                    {offerAfter}
                  </span>
                  <ArrowRight aria-hidden className="cta-arrow size-4 shrink-0" />
                </Link>
                {trial.dealPct > 0 && (
                  <span className="block" data-hero-offer-deal>
                    {t.hero.trialDeal.replace("{pct}", String(trial.dealPct))}
                  </span>
                )}
              </p>
            ) : (
              minPrice !== null && (
                <p className="mt-4 text-sm text-ivory/70">
                  {t.hero.from} <span className="font-semibold text-ivory tabular-nums">{formatSum(minPrice)}</span>{" "}
                  {t.hero.perDay}
                </p>
              )
            )}
            <p className="mt-3 text-sm text-ivory/70">
              {t.quiz.teaser}{" "}
              <Link
                href={`/${locale}/quiz`}
                className="link inline-flex min-h-11 items-center gap-1 font-semibold text-ivory sm:min-h-0"
              >
                {t.quiz.teaserLink}
                <ArrowRight aria-hidden className="cta-arrow size-4" />
              </Link>
            </p>
          </div>

          {/* The product instead of a logo: the BALANCE ration's packaging label at its first calorie level, the
              same level as "Today's menu" below, so the day's totals on it are that menu's. Phones: the cover photo
              under the buttons, never above them; without a photo nothing, since the program cards right below say
              the same (docs/plans/landing-conversion.md, slice 2). */}
          {featured && featuredVariant &&
            (featured.photo_url ? (
              // With the program's cover photo: a tall frame with the label overlapping its lower left corner (from
              // md). On phones the photo alone, at most 320 px tall.
              <div className="hero-visual relative md:w-full md:max-w-[24rem] md:justify-self-center">
                <div className="relative h-80 overflow-hidden rounded-3xl md:aspect-[4/5] md:h-auto">
                  {/* The largest element of the page: load it at once. */}
                  <Image
                    src={featured.photo_url}
                    alt={`${featured.name} — ${localized(featured, "tagline", locale)}`}
                    fill
                    sizes="(min-width: 768px) 24rem, 100vw"
                    loading="eager"
                    fetchPriority="high"
                    className="object-cover"
                  />
                </div>
                <RationLabel
                  program={featured}
                  variant={featuredVariant}
                  totals={previewTotals}
                  locale={locale}
                  compact
                  className="absolute -bottom-8 -left-8 hidden w-60 md:block"
                />
              </div>
            ) : (
              // No photo yet: the label stands alone, from md only. The h1 stays the largest element.
              <RationLabel
                program={featured}
                variant={featuredVariant}
                totals={previewTotals}
                locale={locale}
                className="hero-visual w-full max-w-sm max-md:hidden md:max-w-[22rem] md:justify-self-center"
              />
            ))}
        </div>

        {/* Phones: a 2 × 2 grid of short blocks instead of four stacked ones; from sm as before. */}
        <ul className="container-page grid grid-cols-2 gap-px border-t border-ivory/10 pb-4 md:pb-6 lg:grid-cols-4">
          {t.pillars.map((pillar) => (
            <li key={pillar.title} className="py-4 pr-4 sm:py-6 sm:pr-6">
              <p className="label text-ivory">{pillar.title}</p>
              <p className="mt-1.5 text-sm leading-snug text-ivory/75 sm:mt-2 sm:leading-relaxed">{cycleCopy(pillar.text)}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Programs */}
      <section id="programs" className="scroll-mt-20 lg:scroll-mt-28 bg-secondary py-16 md:py-20">
        <div className="container-page">
          <h2 className="reveal display-lg text-foreground">{t.programs.title}</h2>
          <p className="mt-3 max-w-2xl text-muted-foreground">{t.programs.lead}</p>

          <ProgramCards programs={programs} locale={locale} t={t} />
          <p className="mt-4 text-sm text-muted-foreground">{t.programs.priceNote}</p>
        </div>
      </section>

      {/* Today's menu */}
      {featured && featuredVariant && preview.length > 0 && (
        <section className="container-page py-16 md:py-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="label label-wide tabular">
                TAOMIQ {featured.name} / {featuredVariant.kcal}
              </p>
              <h2 className="reveal mt-2 display-lg text-foreground">{t.menu.today}</h2>
            </div>
            <Link href={`/${locale}/menu`} className="btn btn-secondary">{cycleCopy(t.menu.full)}</Link>
          </div>
          <div className="mt-8">
            <MenuDay entries={preview} targetKcal={featuredVariant.kcal} locale={locale} t={t} />
          </div>
          {isDemoCatalog && <p className="mt-4 rounded-(--radius-card) bg-info-tint px-4 py-3 text-sm text-foreground">{t.menu.demoNote}</p>}
        </section>
      )}

      {/* The week on a curve: the row runs edge to edge, so the arch has the whole width. Phones: no padding below;
          the row's own foot (the arch's room and the pause button) is the gap to "How it works". */}
      {featured && featuredVariant && weekCards.length > 0 && (
        <section className="overflow-hidden md:pb-8" data-week-section>
          <div className="container-page">
            <p className="label label-wide tabular">
              TAOMIQ {featured.name} / {featuredVariant.kcal}
            </p>
            <h2 className="reveal mt-2 display-lg text-foreground">{t.menu.week.title}</h2>
            <p className="mt-3 max-w-xl text-muted-foreground">{t.menu.week.lead}</p>
          </div>
          <div className="mt-6">
            <WeekCarousel cards={weekCards} labels={t.menu.week} />
          </div>
        </section>
      )}

      {/* The direct answer (what, where, the "from" price and how to order; src/lib/direct-answer.ts) leads "How it
          works": in the server HTML, out of the hero. */}
      {/* Phones: the week's row already ends in room for its arch and the pause button, so no band padding below it
          and a shorter top here: the two read as one flow instead of 130 px of empty page. */}
      <HowItWorks
        t={t}
        id="how"
        lead={directAnswer(t.answer, t.answer.home, { brand: "TAOMIQ" }, minPrice)}
        className="max-md:pt-10"
      />

      {/* The ration assembling layer by layer (docs/plans/ration-anatomy.md). Chapter 4 prints the same complete-day
          totals as the hero label, or words only without them. */}
      <RationAnatomy
        locale={locale}
        totals={previewTotals}
        level={featured && featuredVariant ? { name: featured.name, kcal: featuredVariant.kcal } : undefined}
      />

      <Included t={t} />

      {/* FAQ */}
      {/* The FAQPage structured data lives on /faq, the page that owns the questions. From lg the heading and the
          link to all questions stand beside the list, as the heading of "Already included" stands beside its card,
          instead of leaving a third of the row empty. */}
      <section
        id="faq"
        className="container-page scroll-mt-20 py-16 md:py-20 lg:grid lg:scroll-mt-28 lg:grid-cols-[minmax(0,1fr)_48rem] lg:grid-rows-[auto_1fr] lg:gap-x-12"
      >
        <h2 className="reveal display-lg text-foreground">{t.faq.title}</h2>
        <div className="mt-8 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0">
          <FaqList items={t.faq.items} />
        </div>
        <Link href={`/${locale}/faq`} className="btn btn-secondary mt-8 lg:col-start-1 lg:row-start-2 lg:mt-6 lg:self-start lg:justify-self-start">
          {t.faq.all}
          <ArrowRight aria-hidden className="cta-arrow size-4" />
        </Link>
      </section>

      {/* Final call to action */}
      <section className="bg-secondary py-16 md:py-20">
        <div className="container-page text-center">
          <h2 className="reveal display-lg text-foreground">{t.cta.title}</h2>
          <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
            {t.cta.text}
            {trialNote && ` ${trialNote}`}
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {/* The sentence invites the trial, so the button opens the order form on it. */}
            <Link href={trial ? trial.href : `/${locale}/order`} className="btn btn-accent">
              {trial ? t.hero.trialCta.replace("{days}", trial.label) : t.cta.button}
              <ArrowRight aria-hidden className="cta-arrow" />
            </Link>
            <a href={contacts.telegram.url} className="btn btn-secondary" rel="noopener">{t.cta.telegram}</a>
          </div>
        </div>
      </section>
    </PageTransition>
  );
}
