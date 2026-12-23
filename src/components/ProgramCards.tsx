import { ArrowRight } from "./icons";
import Image from "next/image";
import Link from "next/link";
import { ViewTransition } from "react";
import { LOCALE_TRANSITION } from "./locale-transition";
import type { Dictionary } from "@/i18n";
import { formatSum, type Locale } from "@/i18n/config";
import { localized } from "@/lib/data/localized";
import type { Program } from "@/lib/data/types";

/**
 * The program cards of the home page's Programs section and of /programs: white floating cards with the cover photo, name,
 * tagline, description, calorie levels and "from … per day". Phones: a snap row, each card 85 % wide so the next
 * one peeks in (dots where the browser draws ::scroll-marker). From md: a grid, three columns, or two when there are
 * exactly two programs, so the row is never a third empty. The whole card links
 * to the program page; the menu link sits above that. One list per page: the names carry the view-transition name
 * that grows into the program page's h1. The cards rise in one after another on first paint (.stagger, as the menu's
 * dish cards: the first one only moves, its photo may be the LCP) and lift under a pointer (.lift).
 */
export function ProgramCards({
  programs,
  locale,
  t,
  className = "mt-10",
  headingLevel = "h3",
}: {
  programs: Program[];
  locale: Locale;
  t: Dictionary;
  className?: string;
  /** The card titles' level: h3 under a section's h2 (home), h2 straight under the page's h1 (/programs). */
  headingLevel?: "h2" | "h3";
}) {
  const Heading = headingLevel;
  const listed = programs.filter((p) => p.variants.length > 0);
  return (
    <ul
      className={`program-row reveal stagger -mx-5 -mb-6 flex snap-x snap-mandatory scroll-px-5 gap-4 overflow-x-auto px-5 pb-8 pt-1 md:mx-0 md:mb-0 md:grid md:snap-none ${listed.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"} md:gap-5 md:overflow-visible md:px-0 md:pb-0 md:pt-0 ${className}`}
    >
      {listed.map((program) => {
        const from = Math.min(...program.variants.map((v) => v.price_per_day));
        const tagline = localized(program, "tagline", locale);
        return (
          <li
            key={program.id}
            className="card lift relative flex w-[85%] shrink-0 snap-start flex-col p-6 md:w-auto md:p-7"
          >
            {/* The cover photo fills the top of the card, edge to edge, with the card's radius. Without one
                the card is text only; cards stretch to one height in the row and the grid either way. */}
            {program.photo_url && (
              <div className="zoom relative -mx-6 -mt-6 mb-6 aspect-[3/2] rounded-t-[calc(var(--radius-card)-1px)] md:-mx-7 md:-mt-7 md:mb-7">
                <Image
                  src={program.photo_url}
                  alt={`${program.name} — ${tagline}`}
                  fill
                  sizes={`(min-width: 768px) ${listed.length === 2 ? 50 : 33}vw, 85vw`}
                  className="object-cover"
                />
              </div>
            )}
            <span className="h-1 w-10 rounded-full" style={{ background: program.tag_color }} />
            <p className="label mt-5">TAOMIQ</p>
            <Heading className="mt-1 text-4xl font-bold tracking-[-0.035em] text-foreground">
              <Link
                href={`/${locale}/programs/${program.slug}`}
                className="card-action after:absolute after:inset-0 after:rounded-(--radius-card) after:content-['']"
              >
                {/* The name grows into the program page's h1 (globals.css, .program-morph). The span
                    is the named box, so the link's card-wide ::after stays out of the snapshot. A change of
                    language meets the same name on the same page: nothing to morph. */}
                <ViewTransition
                  name={`program-name-${program.slug}`}
                  share={{ [LOCALE_TRANSITION]: "none", default: "program-morph" }}
                  default="none"
                >
                  <span className="inline-block">{program.name}</span>
                </ViewTransition>
              </Link>
            </Heading>
            <p className="mt-1 font-medium text-foreground">{tagline}</p>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{localized(program, "description", locale)}</p>

            <p className="label mt-6">{t.programs.levels}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {program.variants.map((variant) => (
                <span key={variant.id} className="rounded-full bg-secondary px-3 py-1 text-sm font-medium text-foreground tabular-nums">
                  {variant.kcal} {t.programs.kcal}
                </span>
              ))}
            </div>

            <p className="mt-6 text-sm text-muted-foreground">
              {/* Two unbreakable halves: in a narrow card (a tablet's three columns) the unit drops to its own line
                  whole, never "сум в" / "день". */}
              <span className="whitespace-nowrap">
                {t.hero.from}{" "}
                <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">{formatSum(from)}</span>
              </span>{" "}
              <span className="whitespace-nowrap">{t.hero.perDay}</span>
            </p>
            <div className="mt-auto flex flex-wrap gap-2 pt-6">
              {/* Looks like a button; the tap target is the whole card (the link on the name). */}
              <span aria-hidden className="btn btn-primary min-h-11 !px-5 !py-2.5 !text-sm">
                {t.programs.details}
                <ArrowRight aria-hidden className="cta-arrow size-4" />
              </span>
              <Link
                href={`/${locale}/menu?program=${program.slug}`}
                className="btn btn-secondary relative z-10 min-h-11 !px-5 !py-2.5 !text-sm"
              >
                {t.programs.viewMenu}
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
