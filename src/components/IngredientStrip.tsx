import Link from "next/link";
import { ArrowRight } from "./icons";
import { IngredientIcon, ingredientIconTone, type IngredientIconKey } from "@/lib/ingredient-icons";
import { INGREDIENT_TONE } from "./ingredient-styles";

/** One card of the strip: the name already in the page's language. */
export type StripIngredient = { id: string; name: string; icon: IngredientIconKey };

/**
 * The chosen level's most used ingredients on /order and /menu (docs/plans/ingredient-catalogue-program-cards.md,
 * slice 6): a short label, one row of up to twelve small cards (the program page's card, smaller) and a link to the
 * whole list on the program page. The row scrolls sideways with snap when it is wider than its column, inside its own
 * box (never the page); it is a focusable, named region, so a keyboard can scroll it too. Renders nothing without
 * cards. No hooks: the menu page renders it on the server, the order form on the client.
 */
export function IngredientStrip({
  items,
  title,
  regionLabel,
  allLabel,
  allAriaLabel,
  href,
  className = "",
}: {
  items: StripIngredient[];
  /** The visible label above the row ("Из чего готовим"). */
  title: string;
  /** The row's accessible name (which level's products these are). */
  regionLabel: string;
  /** The link's text ("Все продукты"). */
  allLabel: string;
  /** The link's accessible name, starting with its text and naming the level. */
  allAriaLabel: string;
  /** /{locale}/programs/{slug}?kcal={kcal}#ingredients */
  href: string;
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <div className={`min-w-0 ${className}`} data-ingredient-strip>
      <div className="flex items-center justify-between gap-3">
        <p className="label text-muted-foreground">{title}</p>
        <Link
          href={href}
          aria-label={allAriaLabel}
          className="press -mr-1 inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-semibold text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground"
        >
          {allLabel}
          <ArrowRight aria-hidden className="cta-arrow size-4" />
        </Link>
      </div>
      <div
        role="region"
        aria-label={regionLabel}
        tabIndex={0}
        className="mt-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-xl pb-1 outline-offset-2 [scrollbar-width:thin] focus-visible:outline-2 focus-visible:outline-(color:--focus-ring)"
      >
        <ul className="flex w-max gap-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex shrink-0 snap-start items-center gap-2 rounded-xl border border-border bg-card py-1.5 pl-1.5 pr-3"
            >
              <span
                aria-hidden="true"
                className={`${INGREDIENT_TONE[ingredientIconTone(item.icon)]} grid size-7 shrink-0 place-items-center rounded-full`}
              >
                <IngredientIcon icon={item.icon} className="size-3.5" />
              </span>
              <span className="whitespace-nowrap text-[13px] font-medium leading-tight text-foreground">{item.name}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
