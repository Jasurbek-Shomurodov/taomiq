import { ArrowRight } from "./icons";
import Link from "next/link";
import type { Dictionary } from "@/i18n";
import { formatSum, type Locale } from "@/i18n/config";
import type { Program } from "@/lib/data/types";

/**
 * Compact links to every program page (name, calorie levels, "from … per day"), for pages that talk about
 * the service without selling a program themselves (menu, delivery), and for a program page's siblings. Renders
 * nothing without programs.
 */
export function ProgramLinks({
  programs,
  locale,
  t,
  title = t.programs.title,
}: {
  programs: Program[];
  locale: Locale;
  t: Dictionary;
  /** The heading; the program page uses "Other programs" for its siblings. */
  title?: string;
}) {
  const listed = programs.filter((p) => p.variants.length > 0);
  if (listed.length === 0) return null;

  return (
    <section className="container-page py-14 md:py-16">
      <h2 className="display-lg text-foreground">{title}</h2>
      <ul className="mt-6 grid gap-3 sm:grid-cols-3">
        {listed.map((program) => (
          <li key={program.id}>
            <Link
              href={`/${locale}/programs/${program.slug}`}
              className="lift flex h-full flex-col card p-5 text-foreground"
            >
              <span className="h-1 w-8 rounded-full" style={{ background: program.tag_color }} aria-hidden />
              <span className="mt-3 flex items-baseline justify-between gap-3">
                <span className="text-2xl font-bold tracking-tight">{program.name}</span>
                <ArrowRight aria-hidden className="cta-arrow size-5 text-muted-foreground" />
              </span>
              <span className="mt-1 text-sm text-muted-foreground tabular-nums">
                {program.variants.map((v) => v.kcal).join(" · ")} {t.programs.kcal}
              </span>
              <span className="mt-2 text-sm text-foreground">
                {t.hero.from}{" "}
                <span className="font-semibold tabular-nums">
                  {formatSum(Math.min(...program.variants.map((v) => v.price_per_day)))}
                </span>{" "}
                {t.hero.perDay}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
