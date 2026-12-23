import type { ReactNode } from "react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { IntroAnswer } from "@/components/IntroAnswer";
import type { Dictionary } from "@/i18n";
import type { Locale } from "@/i18n/config";
import type { CalculatorProgram } from "@/lib/calculator";
import { getDurations, getPrograms } from "@/lib/data/catalog";
import { pricePerDay } from "@/lib/data/types";

/**
 * The calculator's shared server parts (also used by the quiz): the catalogue as the calculator needs it, the
 * hero and the "how we calculate" section.
 */

/** Programs with their levels and lowest price per day. Empty when the catalogue cannot be read. */
export async function getCalculatorPrograms(): Promise<CalculatorProgram[]> {
  try {
    const [allPrograms, durations] = await Promise.all([getPrograms(), getDurations()]);
    return allPrograms
      .filter((p) => p.variants.length > 0)
      .map((p) => ({
        slug: p.slug,
        name: p.name,
        tagColor: p.tag_color,
        variants: p.variants.map((v) => ({
          kcal: v.kcal,
          // Lowest price per day across durations, as "from … per day" elsewhere on the site.
          fromPrice:
            durations.length > 0
              ? Math.min(...durations.map((d) => pricePerDay(v.price_per_day, d.markup_pct)))
              : v.price_per_day,
        })),
      }));
  } catch (error) {
    console.error("calculator: catalogue unavailable", error);
    return [];
  }
}

/** The page head: Home › Calculator, the h1 and the lead (the direct answer). Also states the BreadcrumbList structured data. */
export function CalculatorHero({ locale, t, title, lead }: { locale: Locale; t: Dictionary; title: string; lead: string }) {
  return (
    <section>
      {/* From md the calculator brings its own top padding: one gap under the lead, not two. */}
      <div className="container-page pb-4 pt-10 md:pb-0 md:pt-14">
        <Breadcrumbs locale={locale} t={t} trail={[{ name: t.nav.calculator, path: "/calculator" }]} />
        <h1 className="hero-enter mt-5 display-xl">{title}</h1>
        {/* The direct answer: three lines and "read on" on phones (components/IntroAnswer.tsx). */}
        <IntroAnswer text={lead} more={t.answer.more} less={t.answer.less} className="mt-3 max-w-2xl text-lg text-muted-foreground" />
      </div>
    </section>
  );
}

/** How the number is calculated, then the "estimate, not medical advice" note. */
export function CalculatorHow({ t, steps, children }: { t: Dictionary; steps: readonly string[]; children?: ReactNode }) {
  return (
    <section className="bg-secondary py-14 md:py-16">
      <div className="container-page max-w-3xl">
        <h2 className="display-lg text-foreground">{t.calculator.howTitle}</h2>
        <ol className="mt-6 grid gap-4">
          {steps.map((text, index) => (
            <li key={text} className="flex gap-4 leading-relaxed text-foreground">
              <span className="label tabular pt-1">0{index + 1}</span>
              <span>{text}</span>
            </li>
          ))}
        </ol>
        {children}
        <p className="mt-8 border-t border-border pt-5 text-sm leading-relaxed text-muted-foreground">{t.calculator.disclaimer}</p>
      </div>
    </section>
  );
}
