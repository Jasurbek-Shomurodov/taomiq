import type { Metadata } from "next";
import { ArrowLeft, ArrowRight, ChevronDown } from "@/components/icons";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ViewTransition } from "react";
import { DayPicker } from "@/components/DayPicker";
import { IngredientStrip } from "@/components/IngredientStrip";
import { IntroAnswer } from "@/components/IntroAnswer";
import { JsonLd } from "@/components/JsonLd";
import { MenuDay } from "@/components/MenuDay";
import { MenuSkeleton } from "@/components/MenuSkeleton";
import { PageTransition } from "@/components/PageTransition";
import { ProgramLinks } from "@/components/ProgramLinks";
import { SuspenseInPlace } from "@/components/SuspenseInPlace";
import { ALLERGEN_SUMMARY, CHIP, MENU_PICKERS } from "@/components/menu-styles";
import { getDictionary, type Dictionary } from "@/i18n";
import { isLocale, plural, type Locale } from "@/i18n/config";
import { ALLERGEN_KEYS, allergenName, allergenWords, allergensIn, normalizeTags, parseAllergenParam, type AllergenKey } from "@/lib/allergens";
import {
  currentCycleDay,
  getLevelTopIngredients,
  getMenuCycle,
  getMenuDay,
  getPrograms,
  hasAnyMenu,
  hasMenu,
  isDemoCatalog,
} from "@/lib/data/catalog";
import { stripIngredients } from "@/lib/data/program-ingredients";
import { withCycleDays } from "@/lib/data/cycle-copy";
import { isCycleDay, lowestPricePerDay, nextCycleDay, prevCycleDay, type MenuEntry, type Program } from "@/lib/data/types";
import { brandWith, directAnswer } from "@/lib/direct-answer";
import { pageMetadata } from "@/lib/seo";
import { contacts } from "@/lib/contacts";
import { breadcrumbList } from "@/lib/structured-data";

export async function generateMetadata({ params }: PageProps<"/[locale]/menu">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return pageMetadata({ locale, path: "/menu", title: t.menu.metaTitle, description: t.menu.metaDescription });
}

export default async function MenuPage({ params, searchParams }: PageProps<"/[locale]/menu">) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  // Links to the program pages under the menu. The menu itself still renders without them.
  // The lead (the direct answer) promises a menu seen before paying; until any level has dishes it says the menu comes
  // before launch instead.
  let programs: Program[] = [];
  let published = true;
  // The cycle's length for the skeleton's day row (cached with the catalogue; never throws).
  const cycle = await getMenuCycle();
  try {
    programs = await getPrograms();
    published = await hasAnyMenu(programs);
  } catch (error) {
    console.error("menu page: catalogue unavailable", error);
  }

  return (
    <PageTransition>
      <JsonLd data={breadcrumbList(locale, [{ name: t.menu.title, path: "/menu" }])} />
      <section>
        {/* No padding below: the pickers' own top padding is the gap, so the title and the menu read as one page. */}
        <div className="container-page pt-12 md:pt-16">
          <p className="label">TAOMIQ</p>
          <h1 className="mt-3 display-xl">{t.menu.title}</h1>
          <IntroAnswer
            text={directAnswer(
              t.answer,
              // The cycle's length in the answer ("the 30-day menu"; settings.cycle_days).
              withCycleDays(published ? t.answer.menu : t.answer.menuSoon, cycle.days, t.menu.dayForms, locale),
              { brand: brandWith(t.answer, programs.filter((p) => p.variants.length > 0).map((p) => p.name)) },
              lowestPricePerDay(programs),
            )}
            more={t.answer.more}
            less={t.answer.less}
            className="mt-3 max-w-2xl text-muted-foreground"
          />
        </div>
      </section>

      <section className="container-page pb-10 pt-8 md:pb-14 md:pt-12">
        {/* The selection comes from the URL, so this part renders per request. The skeleton leaves
            quickly and the menu rises in after it (Suspense reveal). Later day changes keep the
            revealed menu on screen until the next day is ready, so the skeleton shows only once. A change of
            language shows no skeleton at all: the day on screen stays until it is ready in the new language. */}
        <SuspenseInPlace
          fallback={
            <ViewTransition exit="menu-skeleton-out" default="none">
              <MenuSkeleton t={t} locale={locale} days={cycle.days} />
            </ViewTransition>
          }
        >
          <ViewTransition enter="menu-content-in" default="none">
            <MenuBrowser locale={locale} t={t} searchParams={searchParams} />
          </ViewTransition>
        </SuspenseInPlace>
      </section>

      <div className="bg-secondary">
        <ProgramLinks programs={programs} locale={locale} t={t} />
      </div>
    </PageTransition>
  );
}

async function MenuBrowser({
  locale,
  t,
  searchParams,
}: {
  locale: Locale;
  t: Dictionary;
  searchParams: PageProps<"/[locale]/menu">["searchParams"];
}) {
  const query = await searchParams;
  const pick = (key: string) => {
    const value = query[key];
    return Array.isArray(value) ? value[0] : value;
  };

  const programs = await getPrograms();
  const program = programs.find((p) => p.slug === pick("program")) ?? programs[0];
  if (!program) return <p className="text-muted-foreground">{t.menu.empty}</p>;

  const variant = program.variants.find((v) => String(v.kcal) === pick("kcal")) ?? program.variants[0];
  // ?allergens=milk,nuts: the dishes holding any of them are outlined (docs/plans/allergen-exclusions.md). Rendered here,
  // on the server, so the outlined menu is in the HTML; unknown keys are dropped.
  const flagged = parseAllergenParam(query.allergens);
  const allergensParam: Record<string, string> = flagged.length > 0 ? { allergens: flagged.join(",") } : {};
  // The day is the menu's cycle day (1 to the cycle's length, settings.cycle_days), never the calendar date. Without
  // ?day= it is the day the kitchen cooks today, and the caption says so.
  const requestedDay = Number(pick("day"));
  // Per request (not cached): the "cooked today" mark and the default day turn over at midnight in Tashkent.
  const todayDay = await currentCycleDay();
  const { days: cycleDays } = await getMenuCycle();
  const day = isCycleDay(requestedDay, cycleDays) ? requestedDay : todayDay;
  const dayOf = (n: number) => withCycleDays(t.menu.dayOf.replace("{n}", String(n)), cycleDays, t.menu.dayForms, locale);

  const [entries, topIngredients] = variant
    ? await Promise.all([getMenuDay(variant.id, day), getLevelTopIngredients(variant.id)])
    : [[] as MenuEntry[], []];
  // A day with dishes is the answer already; only an empty day asks whether the level has a menu at all.
  const levelHasMenu = entries.length > 0 || (variant ? await hasMenu(variant.id) : false);
  // The level's most used products, linked to the full list on the program page (absent without a list).
  const strip = stripIngredients(topIngredients, locale);
  const levelName = variant ? `${program.name} ${variant.kcal} ${t.programs.kcal}` : "";

  /** A query string with the allergen list's commas kept readable (?allergens=milk,nuts). */
  const searchOf = (params: Record<string, string>) => new URLSearchParams(params).toString().replace(/%2C/g, ",");

  const href = (next: { program?: string; kcal?: number; day?: number; allergens?: readonly AllergenKey[] }) => {
    const p = next.program ?? program.slug;
    // Switching program resets the calorie level to that program's first one.
    const k = next.program ? undefined : (next.kcal ?? variant?.kcal);
    const d = next.day ?? day;
    const a = next.allergens ?? flagged;
    return `/${locale}/menu?${searchOf({
      program: p,
      ...(k ? { kcal: String(k) } : {}),
      ...(a.length > 0 ? { allergens: a.join(",") } : {}),
      day: String(d),
    })}`;
  };

  // .chip (globals.css) draws the look from data-selected, so a tapped chip can take the selected look before the
  // server answers (data-chip-group on the row, data-nav-pending from components/TapFeedback.tsx).
  const chip = `chip ${CHIP}`;

  // The cycle repeats, so the day before day 1 is its last day.
  const prevDay = prevCycleDay(day, cycleDays);
  const nextDay = nextCycleDay(day, cycleDays);
  const dayHref = `/${locale}/menu?${searchOf({
    program: program.slug,
    ...(variant ? { kcal: String(variant.kcal) } : {}),
    ...allergensParam,
  })}&day=`;

  // The line under the day: how many of its dishes hold the picked allergens, and the swap rule.
  const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  const flaggedCount = entries.filter((entry) => allergensIn(entry.dish.allergens, flagged).length > 0).length;
  const flaggedWords = allergenWords(flagged, locale);
  const flaggedLine =
    flaggedCount > 0
      ? `${capitalized(
          t.allergens.dayCount
            .replace("{names}", flaggedWords)
            .replace("{n}", String(flaggedCount))
            .replace("{dishes}", plural(flaggedCount, t.allergens.dishForms, locale)),
        )} ${t.allergens.swapNote}`
      : t.allergens.dayNone.replace("{names}", flaggedWords);

  return (
    <div>
      <div className={MENU_PICKERS}>
        <div>
          <p className="label text-muted-foreground">{t.menu.program}</p>
          <div className="mt-2 flex flex-wrap gap-2" data-chip-group="single">
            {programs.map((p) => (
              <Link
                key={p.id}
                href={href({ program: p.slug })}
                scroll={false}
                data-selected={p.id === program.id || undefined}
                className={`${chip} gap-2`}
              >
                {/* The program's catalogue colour, decoration beside its name. */}
                <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: p.tag_color }} />
                {p.name}
              </Link>
            ))}
          </div>
        </div>
        <div>
          <p className="label text-muted-foreground">{t.menu.level}</p>
          <div className="mt-2 flex flex-wrap gap-2" data-chip-group="single">
            {program.variants.map((v) => (
              <Link
                key={v.id}
                href={href({ kcal: v.kcal })}
                scroll={false}
                data-selected={v.id === variant?.id || undefined}
                className={`${chip} tabular-nums`}
              >
                {v.kcal} {t.programs.kcal}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {variant && (
        <IngredientStrip
          items={strip}
          title={t.ingredients.title}
          regionLabel={t.ingredients.stripRegion.replace("{level}", levelName)}
          allLabel={t.ingredients.stripAll}
          allAriaLabel={`${t.ingredients.stripAll}: ${levelName}`}
          href={`/${locale}/programs/${program.slug}?kcal=${variant.kcal}#ingredients`}
          className="mt-6"
        />
      )}

      {levelHasMenu ? (
        <>
          {/* The allergen filter. Phones: a closed row ("Есть аллергия?") that says how many are chosen, so the first
              dish is on the first screens (docs/plans/landing-conversion.md, slice 3); it opens to the chips. From md
              the row is not shown and the chips always are (globals.css, details.allergen-filter). The chips' links
              and the ?allergens= list are the same either way. */}
          <details className="allergen-filter mt-6" data-allergen-filter>
            <summary className={ALLERGEN_SUMMARY}>
              <span className="min-w-0 flex-1">{t.allergens.toggle}</span>
              {flagged.length > 0 && (
                <span className="shrink-0 rounded-full bg-selected px-2.5 py-1 text-xs text-on-selected tabular-nums" data-allergen-count>
                  {t.allergens.chosen.replace("{n}", String(flagged.length))}
                </span>
              )}
              <ChevronDown aria-hidden className="allergen-filter-chevron size-4 shrink-0 text-muted-foreground" />
            </summary>
            <div className="max-md:mt-3">
              <p id="menu-allergens-label" className="label text-muted-foreground max-md:sr-only">
                {t.allergens.filter}
              </p>
              <div
                role="group"
                aria-labelledby="menu-allergens-label"
                aria-describedby="menu-allergens-hint"
                className="mt-2 flex flex-wrap gap-2 max-md:mt-0"
                data-chip-group="multi"
              >
                {ALLERGEN_KEYS.map((key) => {
                  const on = flagged.includes(key);
                  const next = on ? flagged.filter((k) => k !== key) : normalizeTags([...flagged, key]);
                  return (
                    // Every combination is an address of its own: crawlers stay out (src/app/robots.ts).
                    <Link
                      key={key}
                      href={href({ allergens: next })}
                      rel="nofollow"
                      scroll={false}
                      aria-current={on || undefined}
                      data-selected={on || undefined}
                      className={chip}
                    >
                      {on && <span aria-hidden>✓ </span>}
                      {allergenName(key, locale)}
                    </Link>
                  );
                })}
                {flagged.length > 0 && (
                  <Link
                    href={href({ allergens: [] })}
                    rel="nofollow"
                    scroll={false}
                    className="press inline-flex min-h-11 items-center px-2 text-sm font-semibold text-foreground underline decoration-foreground/30 underline-offset-4"
                  >
                    {t.allergens.clear}
                  </Link>
                )}
              </div>
              <p id="menu-allergens-hint" className="mt-2 text-sm text-muted-foreground">
                {t.allergens.filterHint}
              </p>
            </div>
          </details>

          {/* Anchor for the previous / next buttons: they bring the reader back to the top of the day. */}
          <div id="menu-day" className="scroll-mt-20 lg:scroll-mt-24">
            <p id="menu-day-label" className="label mt-8 text-muted-foreground">
              {t.menu.cycleDay}
            </p>
            <div className="mt-2">
              <DayPicker
                days={cycleDays}
                active={day}
                hrefPrefix={dayHref}
                labelledBy="menu-day-label"
                describedBy="menu-day-hint"
              />
            </div>
            <p id="menu-day-hint" className="mt-2 text-sm text-muted-foreground">
              {withCycleDays(t.menu.cycleHint, cycleDays, t.menu.dayForms, locale)}
            </p>
          </div>

          {variant && (
            <div className="mt-8">
              {/* Same place, different content: the old day fades out and the new one in. */}
              <ViewTransition key={`${variant.id}-${day}`} name="menu-day-content" share="day-fade" default="none">
                <div>
                  {/* The day's heading (h2), so the dish names (h3) sit under it in the outline. */}
                  {/* Each part stays whole: on a phone the line breaks at a dot, never inside "day 10 of 10". */}
                  <h2 className="label label-wide mb-4 tabular">
                    <span className="whitespace-nowrap">TAOMIQ {program.name} / {variant.kcal}</span> ·{" "}
                    <span className="whitespace-nowrap">{dayOf(day)}</span>
                    {day === todayDay && (
                      <>
                        {" "}
                        · <span className="whitespace-nowrap">{t.menu.todayMark}</span>
                      </>
                    )}
                  </h2>
                  {flagged.length > 0 && entries.length > 0 && (
                    <p className="mb-4 rounded-(--radius-card) bg-warning-tint px-4 py-3 text-sm text-foreground" data-allergen-summary>
                      {flaggedLine}
                    </p>
                  )}
                  <MenuDay
                    entries={entries}
                    targetKcal={variant.kcal}
                    locale={locale}
                    t={t}
                    eagerFirstImage
                    flagged={flagged}
                  />
                </div>
              </ViewTransition>

              <div className="mt-6 grid grid-cols-2 gap-3 sm:flex sm:justify-between">
                <Link
                  href={`${dayHref}${prevDay}#menu-day`}
                  aria-label={`${t.menu.prevDay}: ${dayOf(prevDay)}`}
                  className="btn btn-secondary min-h-12"
                >
                  <ArrowLeft aria-hidden className="size-4" /> {t.menu.day} {prevDay}
                </Link>
                <Link
                  href={`${dayHref}${nextDay}#menu-day`}
                  aria-label={`${t.menu.nextDay}: ${dayOf(nextDay)}`}
                  className="btn btn-secondary min-h-12"
                >
                  {t.menu.day} {nextDay} <ArrowRight aria-hidden className="cta-arrow size-4" />
                </Link>
              </div>
            </div>
          )}
        </>
      ) : (
        // Nothing on any day of this level yet: one calm block instead of a row of empty days.
        <div className="mt-8 card p-6 md:p-8">
          <h2 className="display-md text-foreground">{t.menu.unpublished}</h2>
          <p className="mt-3 max-w-xl text-muted-foreground">{t.menu.unpublishedText}</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Link
              href={`/${locale}/order?${new URLSearchParams({
                program: program.slug,
                ...(variant ? { kcal: String(variant.kcal) } : {}),
              })}`}
              className="btn btn-primary"
            >
              {t.nav.cta}
              <ArrowRight aria-hidden className="cta-arrow" />
            </Link>
            <a href={contacts.telegram.url} className="btn btn-secondary" rel="noopener">
              {t.cta.telegram}
            </a>
          </div>
        </div>
      )}
      {isDemoCatalog && <p className="mt-4 rounded-(--radius-card) bg-info-tint px-4 py-3 text-sm text-foreground">{t.menu.demoNote}</p>}
    </div>
  );
}
