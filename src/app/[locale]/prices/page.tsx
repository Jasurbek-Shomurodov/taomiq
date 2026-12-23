import type { Metadata } from "next";
import { ArrowRight } from "@/components/icons";
import Link from "next/link";
import { notFound } from "next/navigation";
import { IntroAnswer } from "@/components/IntroAnswer";
import { JsonLd } from "@/components/JsonLd";
import { PageTransition } from "@/components/PageTransition";
import { ProgramPrices } from "@/components/ProgramPrices";
import { getDictionary } from "@/i18n";
import { isLocale } from "@/i18n/config";
import { getActivePromotions, getDurations, getPrograms } from "@/lib/data/catalog";
import { localized } from "@/lib/data/localized";
import { lengthHasPromotion, promotionCovers, promotionRule, type Promotion } from "@/lib/data/promotions";
import { lengthRulesText } from "@/lib/data/length-words";
import { lowestPricePerDay, trialAtWeekPrice, type Duration, type Program } from "@/lib/data/types";
import { directAnswer } from "@/lib/direct-answer";
import { pageMetadata } from "@/lib/seo";
import { contacts } from "@/lib/contacts";
import { breadcrumbList, programPriceList } from "@/lib/structured-data";

export async function generateMetadata({ params }: PageProps<"/[locale]/prices">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return pageMetadata({ locale, path: "/prices", title: t.prices.metaTitle, description: t.prices.metaDescription });
}

/**
 * Every program × calorie level × order length from the catalogue: the price per day and the total for the
 * period, built by the same component as the program page's price table (ProgramPrices), so the figures can
 * never differ from the program pages or the order form.
 */
export default async function PricesPage({ params }: PageProps<"/[locale]/prices">) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  // The page still renders (heading, rules, Telegram) if the catalogue cannot be read.
  let programs: Program[] = [];
  let durations: Duration[] = [];
  let promotions: Promotion[] = [];
  try {
    [programs, durations, promotions] = await Promise.all([getPrograms(), getDurations(), getActivePromotions()]);
  } catch (error) {
    console.error("prices page: catalogue unavailable", error);
  }
  const listed = durations.length > 0 ? programs.filter((p) => p.variants.length > 0) : [];

  // The price rules as the site already states them (order form, delivery page, "included" list).
  // Where the trial costs the same per day as a week, that is a rule too: the trial is not a discount. While a promotion
  // covers the trial, that line would be wrong and is left out. Each promotion that applies to a listed price is a rule.
  const programIds = listed.map((p) => p.id);
  const shown = promotions.filter((promo) =>
    listed.some((p) => durations.some((d) => promotionCovers(promo, { programId: p.id, days: d.days }))),
  );
  const trial = durations.find((d) => d.is_trial);
  const rules = [
    t.prices.perDayRule,
    t.order.daysNote,
    // Any length 1..60 days, and the length discounts (docs/plans/any-length-orders.md).
    ...(durations.length > 0 ? [lengthRulesText(durations, t.durations, locale)] : []),
    ...shown.map((promo) => promotionRule(promo, locale, t.durations)),
    ...(trialAtWeekPrice(durations, trial ? lengthHasPromotion(promotions, trial.days, programIds) : false)
      ? [t.durations.trialSamePrice]
      : []),
    t.delivery.priceText,
    t.prices.samePrice,
  ];

  return (
    <PageTransition>
      {listed.length > 0 && (
        <JsonLd data={programPriceList(listed, durations, locale, t.programs.kcal, t.prices.title, promotions)} />
      )}
      <JsonLd data={breadcrumbList(locale, [{ name: t.prices.title, path: "/prices" }])} />
      <section>
        {/* No padding below: the price blocks bring their own, so there is one gap under the notes, not two. */}
        <div className="container-page pt-12 md:pt-16">
          <p className="label">TAOMIQ</p>
          <h1 className="mt-3 display-xl">{t.prices.title}</h1>
          <IntroAnswer
            text={directAnswer(t.answer, t.answer.prices, { brand: "TAOMIQ" }, lowestPricePerDay(listed))}
            more={t.answer.more}
            less={t.answer.less}
            className="mt-3 max-w-2xl text-lg text-muted-foreground"
          />
          <ul className="mt-6 grid max-w-2xl gap-2 text-muted-foreground">
            {rules.map((rule) => (
              <li key={rule} className="flex gap-3">
                <span className="mt-3 h-px w-4 shrink-0 bg-foreground" aria-hidden />
                <span>{rule}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {listed.length > 0 ? (
        <div className="container-page grid gap-14 py-12 md:gap-16 md:py-16">
          {listed.map((program) => (
            <section key={program.id} aria-labelledby={`prices-${program.slug}`}>
              <span className="block h-1 w-10 rounded-full" style={{ background: program.tag_color }} aria-hidden />
              <div className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
                <div>
                  <h2 id={`prices-${program.slug}`} className="display-lg text-foreground">
                    TAOMIQ {program.name}
                  </h2>
                  <p className="mt-1 font-medium text-foreground">{localized(program, "tagline", locale)}</p>
                </div>
                <Link
                  href={`/${locale}/programs/${program.slug}`}
                  className="link inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-foreground"
                >
                  {t.programs.details}
                  <ArrowRight aria-hidden className="cta-arrow size-4" />
                </Link>
              </div>
              <div className="mt-6">
                <ProgramPrices program={program} durations={durations} promotions={promotions} locale={locale} t={t} />
              </div>
            </section>
          ))}
        </div>
      ) : (
        <section className="container-page py-14 text-center md:py-20">
          <p className="mx-auto max-w-xl text-lg text-muted-foreground">{t.order.empty}</p>
          <a href={contacts.telegram.url} className="btn btn-primary mt-6" rel="noopener">
            {t.order.telegram}
          </a>
        </section>
      )}
    </PageTransition>
  );
}
