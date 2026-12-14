import { CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Lockup } from "@/components/Logo";
import { getAdminDictionary, type AdminDictionary } from "@/i18n/admin";
import { htmlLang, localeName, locales, type Locale } from "@/i18n/config";
import { allergenName } from "@/lib/allergens";
import { requireStaff } from "@/lib/admin/auth";
import type { DishNutrition } from "@/lib/admin/nutrition";
import { formatDateTime } from "@/lib/admin/orders";
import { listMenu, listPrograms, readMenuCycle } from "@/lib/admin/queries";
import {
  buildPrintDays,
  cycleDays,
  parsePrintParams,
  PRINT_RANGES,
  PRINT_VIEWS,
  printHref,
  withinTarget,
  type DishComposition,
  type PrintDay,
  type PrintMeal,
  type PrintParams,
} from "@/lib/admin/ration-print";
import { loadCompositions, loadDishNutrition } from "@/lib/admin/tech-card-queries";
import { localized } from "@/lib/data/localized";
import { DEFAULT_CYCLE_DAYS, type Dish, type MenuItem, type Program, type Variant } from "@/lib/data/types";
import { Badge } from "../../../kit/Badge";
import { EmptyState } from "../../../kit/EmptyState";
import { Notice } from "../../../kit/Notice";
import { Panel } from "../../../kit/Panel";
import { PrintButton, PrintTime } from "../../../kit/PrintButton";
import { Segmented } from "../../../kit/Segmented";
import { TopBarActions, TopBarBack, TopBarTitle } from "../../../shell/TopBarSlot";
import { nutritionReason } from "../../tech-cards/NutritionFigures";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).rationPrint.title };
}

type LevelVariant = Variant & { program: Program };

/**
 * The ration print (`/menu/print?variant=…&day=…`, optional `days=7`, `view=labels`, `lang=ru|uz|en`;
 * docs/plans/ingredient-catalogue-program-cards.md, slice 4), opened from the menu editor for the level and day shown.
 *
 *   Day sheet  for the kitchen, in the panel's language: per meal the dish, portion grams, kcal, protein, fat and carbs
 *              of the portion, the composition (public.dish_compositions, 0035: food ingredients, heaviest first) and
 *              the allergens; the day's total against the level's target. A dish typed by hand, one whose numbers are
 *              not verified and one whose card cannot be calculated ("—" and the reason, never 0) are marked.
 *   Labels     for the customers' containers, in the label language chosen on the page: one sticker per meal on A4,
 *              cut-ready (admin.css, "Ration labels"): dish, weight, kcal · Б · Ж · У, composition, allergens, program
 *              and level, the TAOMIQ mark.
 *
 * The numbers are the dish's per 100 g × the slot's grams with the site's rounding (src/lib/admin/ration-print.ts), so
 * paper and site agree. No prices anywhere: every staff role may open it.
 */
export default async function RationPrintPage({ searchParams }: PageProps<"/admin/menu/print">) {
  const { supabase, staff } = await requireStaff();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const tr = t.rationPrint;
  const query = await searchParams;
  // The day is checked against the cycle's length once it is read (beside the catalogue, below).
  let params = parsePrintParams(query, locale);
  const now = new Date();

  const backHref = params.variantId
    ? `/menu?variant=${encodeURIComponent(params.variantId)}&day=${params.day}`
    : "/menu";
  const head = (
    <>
      <TopBarBack href={backHref} label={tr.back} />
      <TopBarTitle>{tr.title}</TopBarTitle>
    </>
  );
  const failed = (href: string) => (
    <div className="adm-page">
      {head}
      <Notice tone="negative" retry={{ href, label: t.common.retry }}>
        {tr.loadFailed}
      </Notice>
    </div>
  );

  // The level's menu and the nutrition of every dish do not depend on the catalogue, so they are read beside it; the
  // menu read is only used once the catalogue confirms the level exists. Both are settled promises, so a failure is
  // handled where they are used and never rejects unhandled.
  const menuRead = params.variantId
    ? listMenu(supabase, params.variantId).then(
        (items) => ({ ok: true as const, items }),
        (error: unknown) => ({ ok: false as const, error }),
      )
    : null;
  const nutritionRead = loadDishNutrition(supabase).then(
    (cards) => ({ ok: true as const, cards }),
    (error: unknown) => ({ ok: false as const, error }),
  );

  let programs: Program[];
  let cycleLength: number;
  try {
    [programs, cycleLength] = await Promise.all([
      listPrograms(supabase),
      readMenuCycle(supabase).then(
        (cycle) => cycle.days,
        (error: unknown) => {
          console.error("ration print: cycle read failed", error instanceof Error ? error.message : error);
          return DEFAULT_CYCLE_DAYS;
        },
      ),
    ]);
  } catch (error) {
    console.error("ration print: programs failed", error instanceof Error ? error.message : error);
    return failed(params.variantId ? printHref({ ...params, variantId: params.variantId }) : "/menu");
  }
  const variant: LevelVariant | undefined = programs
    .flatMap((program) => program.variants.map((v) => ({ ...v, program })))
    .find((v) => v.id === params.variantId);
  if (!variant) {
    return (
      <div className="adm-page">
        {head}
        <Panel>
          <EmptyState
            icon={CalendarDays}
            action={
              <Link href="/menu" className="adm-btn adm-btn-outline">
                {tr.back}
              </Link>
            }
          >
            {tr.noVariant}
          </EmptyState>
        </Panel>
      </div>
    );
  }

  // A day past the cycle (an old link, a shortened cycle) prints day 1, as the menu board shows it.
  if (params.day > cycleLength) params = parsePrintParams(query, locale, cycleLength);
  const current: PrintParams & { variantId: string } = { ...params, variantId: variant.id };
  const dayList = cycleDays(params.day, params.days, cycleLength);
  let menu: MenuItem[];
  let dishes = new Map<string, Dish>();
  let nutrition = new Map<string, DishNutrition>();
  let compositions = new Map<string, DishComposition>();
  try {
    // The variant was found by this id, so menuRead is the read of its menu.
    const menuResult = await menuRead!;
    if (!menuResult.ok) throw menuResult.error;
    menu = menuResult.items.filter((item) => dayList.includes(item.cycle_day));
    const ids = [...new Set(menu.map((item) => item.dish_id))];
    if (ids.length > 0) {
      const [dishRows, cards, comps] = await Promise.all([
        supabase.from("dishes").select("*").in("id", ids),
        nutritionRead,
        loadCompositions(supabase, ids),
      ]);
      if (dishRows.error) throw new Error(`dishes: ${dishRows.error.code} ${dishRows.error.message}`);
      if (!cards.ok) throw cards.error;
      dishes = new Map(((dishRows.data ?? []) as Dish[]).map((dish) => [dish.id, dish]));
      nutrition = cards.cards;
      compositions = comps;
    }
  } catch (error) {
    console.error("ration print: read failed", error instanceof Error ? error.message : error);
    return failed(printHref(current));
  }

  const { days, missingDishes } = buildPrintDays({ days: dayList, menu, dishes, nutrition, compositions });
  const empty = days.every((day) => day.meals.length === 0);
  const variantLabel = `${variant.program.name} / ${variant.kcal}`;

  return (
    <div className="adm-page adm-sheet">
      {head}
      <TopBarActions>
        <PrintButton label={tr.print} />
      </TopBarActions>

      <div className="adm-no-print flex flex-wrap items-center gap-x-4 gap-y-3">
        <Segmented
          label={tr.viewsAria}
          value={params.view}
          items={PRINT_VIEWS.map((view) => ({ key: view, label: tr.views[view], href: printHref(current, { view }) }))}
        />
        <Segmented
          label={tr.rangeAria}
          value={String(params.days)}
          items={PRINT_RANGES.map((days) => ({ key: String(days), label: tr.range(days), href: printHref(current, { days }) }))}
        />
        {params.view === "labels" && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="adm-caption">{tr.langLead}</span>
            <Segmented
              label={tr.langAria}
              value={params.lang}
              items={locales.map((lang) => ({ key: lang, label: localeName[lang], href: printHref(current, { lang }) }))}
            />
          </div>
        )}
      </div>

      {missingDishes > 0 && <Notice tone="caution">{tr.missingDishes(missingDishes)}</Notice>}

      {empty ? (
        <Panel>
          <EmptyState icon={CalendarDays}>{tr.empty}</EmptyState>
        </Panel>
      ) : params.view === "sheet" ? (
        <>
          <p className="adm-print-only adm-print-header">
            <strong>TAOMIQ</strong> · {tr.title} · {variantLabel} · {t.kitchen.printed}{" "}
            <PrintTime initial={formatDateTime(now.toISOString(), locale)} locale={locale} />
          </p>
          {days.map((day) => (
            <DaySheet key={day.day} day={day} variantLabel={variantLabel} target={variant.kcal} locale={locale} t={t} />
          ))}
        </>
      ) : (
        <Labels
          days={days}
          variant={variant}
          variantLabel={variantLabel}
          lang={params.lang}
          manyDays={params.days > 1}
          locale={locale}
          t={t}
        />
      )}
    </div>
  );
}

/** The composition as text in a language: the card's food ingredients, else the composition typed on the dish. */
function compositionText(meal: PrintMeal, locale: Locale): { text: string; typed: boolean } | null {
  if (meal.composition.state === "ok") {
    return { text: meal.composition.items.map((item) => localized(item, "name", locale)).join(", "), typed: false };
  }
  const typed = localized(meal.dish, "ingredients", locale).trim();
  return typed ? { text: typed, typed: true } : null;
}

const allergensText = (dish: Dish, locale: Locale) => dish.allergens.map((code) => allergenName(code, locale)).join(", ");

/** One day of the level as a table: a row per meal, the total against the target. */
function DaySheet({
  day,
  variantLabel,
  target,
  locale,
  t,
}: {
  day: PrintDay;
  variantLabel: string;
  target: number;
  locale: Locale;
  t: AdminDictionary;
}) {
  const tr = t.rationPrint;
  const c = t.common;
  const num = (value: number | undefined) => (value === undefined ? "—" : String(value));
  const deviation = day.total ? day.total.kcal - target : 0;
  const status: ReactNode =
    day.meals.length === 0 ? null : day.total ? (
      <Badge status tone={withinTarget(day.total.kcal, target) ? "positive" : "caution"} className="tabular-nums">
        {withinTarget(day.total.kcal, target)
          ? t.menu.withinTarget
          : t.menu.offTarget(`${deviation > 0 ? "+" : ""}${deviation}`)}
      </Badge>
    ) : (
      <Badge status tone="caution">
        {tr.totalUnknown(day.unknownMeals)}
      </Badge>
    );

  return (
    <Panel flush className="adm-ration-day" title={tr.dayHeading(variantLabel, day.day)} actions={status} data-day={day.day}>
      {day.meals.length === 0 ? (
        <p className="adm-caption px-4 py-4 sm:px-5">{tr.emptyDay(day.day)}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="adm-table-head">
              <tr>
                <th className="px-4 py-2.5 font-medium">{tr.columns.meal}</th>
                <th className="px-4 py-2.5 font-medium">{tr.columns.dish}</th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">{tr.columns.weight}</th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">{tr.columns.kcal}</th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">{c.p}</th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">{c.f}</th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">{c.c}</th>
              </tr>
            </thead>
            <tbody>
              {day.meals.map((meal) => {
                const composition = compositionText(meal, locale);
                const allergens = allergensText(meal.dish, locale);
                const reason = meal.unknown ? nutritionReason(t, meal.unknown) : null;
                return (
                  <tr key={meal.slot} className="adm-row align-top" data-slot={meal.slot}>
                    <td className="whitespace-nowrap px-4 py-3 text-adm-muted">{t.menu.slots[meal.slot]}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-adm-text">{localized(meal.dish, "name", locale)}</p>
                      {(meal.byHand || !meal.dish.verified) && (
                        <p className="mt-1 flex flex-wrap gap-1.5">
                          {meal.byHand && <Badge tone="neutral">{tr.byHand}</Badge>}
                          {!meal.dish.verified && <Badge tone="caution">{tr.notVerified}</Badge>}
                        </p>
                      )}
                      {reason !== null && <p className="mt-1 text-[14px] print:text-[13px] font-medium text-adm-caution">{tr.unknown(reason)}</p>}
                      <p className="mt-1 text-[14px] print:text-[13px] text-adm-text">
                        <span className="font-medium">{tr.composition}:</span>{" "}
                        {composition ? (
                          <>
                            {composition.text}
                            {composition.typed && <span className="text-adm-muted"> ({tr.compositionTyped})</span>}
                            {!composition.typed && meal.composition.unordered > 0 && (
                              <span className="text-adm-muted"> ({tr.orderApprox})</span>
                            )}
                          </>
                        ) : (
                          <span className="text-adm-caution">{tr.noComposition}</span>
                        )}
                      </p>
                      <p className="mt-0.5 text-[14px] print:text-[13px] text-adm-text">
                        <span className="font-medium">{tr.allergens}:</span> {allergens || "—"}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{meal.weightG}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">{num(meal.nutrition?.kcal)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{num(meal.nutrition?.protein)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{num(meal.nutrition?.fat)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{num(meal.nutrition?.carbs)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="adm-ration-total border-t border-adm-border bg-adm-page font-semibold text-adm-text">
                <th scope="row" colSpan={2} className="px-4 py-3 text-left">
                  {t.menu.total}
                </th>
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                  {day.meals.reduce((sum, meal) => sum + meal.weightG, 0)}
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                  {num(day.total?.kcal)} <span className="font-medium text-adm-muted">/ {target}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{num(day.total?.protein)}</td>
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{num(day.total?.fat)}</td>
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{num(day.total?.carbs)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Panel>
  );
}

/**
 * The container labels: a cut-ready grid of stickers, one per meal, in the label language. What the screen knows and a
 * customer should not read (why numbers are missing) is said above the stickers, on screen only.
 */
function Labels({
  days,
  variant,
  variantLabel,
  lang,
  manyDays,
  locale,
  t,
}: {
  days: PrintDay[];
  variant: LevelVariant;
  variantLabel: string;
  /** The labels' language (customers read them). */
  lang: Locale;
  manyDays: boolean;
  /** The panel's language (what is said around the labels, on screen). */
  locale: Locale;
  t: AdminDictionary;
}) {
  const tr = t.rationPrint;
  const lt = getAdminDictionary(lang);
  const meals = days.flatMap((day) => day.meals);
  const names = (list: PrintMeal[]) => [...new Set(list.map((meal) => localized(meal.dish, "name", locale)))].join(", ");
  const unknown = meals.filter((meal) => meal.nutrition === null);
  const noComposition = meals.filter((meal) => compositionText(meal, lang) === null);
  // Printed figures nobody has checked against the card (the day sheet marks them; a sticker carries no such mark). A
  // dish without figures is already in `unknown`: its label prints "—", nothing to check.
  const notVerified = meals.filter((meal) => !meal.dish.verified && meal.nutrition !== null);
  const figure = (value: number | undefined) => (value === undefined ? "—" : String(value));

  return (
    <>
      <div className="adm-no-print grid gap-3">
        <p className="adm-caption">{tr.labelsLead}</p>
        {unknown.length > 0 && <Notice tone="caution">{tr.labelsUnknown(names(unknown))}</Notice>}
        {noComposition.length > 0 && <Notice tone="caution">{tr.labelsNoComposition(names(noComposition))}</Notice>}
        {notVerified.length > 0 && <Notice tone="caution">{tr.labelsNotVerified(names(notVerified))}</Notice>}
      </div>
      {days
        .filter((day) => day.meals.length > 0)
        .map((day) => (
          <section key={day.day} className="adm-labels-day" aria-label={tr.dayHeading(variantLabel, day.day)}>
            {manyDays && <h2 className="adm-labels-heading">{tr.dayHeading(variantLabel, day.day)}</h2>}
            <ul className="adm-labels" lang={htmlLang[lang]}>
              {day.meals.map((meal) => {
                const n = meal.nutrition;
                const composition = compositionText(meal, lang);
                const allergens = allergensText(meal.dish, lang);
                return (
                  <li key={meal.slot} className="adm-label-sticker" data-slot={meal.slot}>
                    <div className="adm-label-top">
                      <Lockup layout="inline" onDark={false} markSize={13} className="adm-logo adm-label-mark" />
                      <span className="adm-label-level">
                        {variant.program.name} · {variant.kcal} {lt.common.kcal}
                      </span>
                    </div>
                    <p className="adm-label-dish">{localized(meal.dish, "name", lang)}</p>
                    <p className="adm-label-figures">
                      <b>
                        {meal.weightG} {lt.common.g}
                      </b>{" "}
                      · {figure(n?.kcal)} {lt.common.kcal} · {lt.common.p} {figure(n?.protein)} · {lt.common.f}{" "}
                      {figure(n?.fat)} · {lt.common.c} {figure(n?.carbs)}
                    </p>
                    {composition && (
                      <p>
                        <b>{lt.rationPrint.composition}:</b> {composition.text}
                      </p>
                    )}
                    {allergens && (
                      <p>
                        <b>{lt.rationPrint.allergens}:</b> {allergens}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
    </>
  );
}
