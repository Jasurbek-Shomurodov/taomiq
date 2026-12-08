/**
 * Pieces shared by the dish card (server, MenuDay) and the dish detail sheet (client, DishSheet).
 * Plain module without hooks, so both sides import it.
 */

export type NutritionLabels = {
  kcal: string;
  weight: string;
  protein: string;
  fat: string;
  carbs: string;
  proteinFull: string;
  fatFull: string;
  carbsFull: string;
};

/** `weight` is the portion's net weight; leave it out for a whole day's totals (the ration label). */
type Nutrition = { kcal: number; protein: number; fat: number; carbs: number; weight?: number };

export type Macro = "protein" | "fat" | "carbs" | "kcal";

/** The macro colours as fills (globals.css, --macro-*): bars and dots only, never text. Figures stay ink. */
export const MACRO_FILL: Record<Macro, string> = {
  protein: "bg-macro-protein",
  fat: "bg-macro-fat",
  carbs: "bg-macro-carbs",
  kcal: "bg-macro-kcal",
};

/** The 6 px dot before a macro's label: its colour, which the label next to it always names in words. */
export function MacroDot({ macro, className = "" }: { macro: Macro; className?: string }) {
  return <span aria-hidden className={`inline-block size-1.5 shrink-0 rounded-full ${MACRO_FILL[macro]} ${className}`} />;
}

/**
 * The brandbook's data line: `297 ккал · Б 11 · Ж 8 · У 46 · 270 г`, tracked sans, kcal in forest and the rest muted.
 * Screen readers get the full macro words; the line wraps between items, never inside one. `dots`: a macro colour dot
 * before Б, Ж and У (the ration label's day totals).
 */
export function DishDataLine({
  kcal,
  protein,
  fat,
  carbs,
  weight,
  labels,
  dots = false,
  className = "",
}: Nutrition & { labels: NutritionLabels; dots?: boolean; className?: string }) {
  const macros = [
    ["protein", labels.protein, labels.proteinFull, protein],
    ["fat", labels.fat, labels.fatFull, fat],
    ["carbs", labels.carbs, labels.carbsFull, carbs],
  ] as const;
  // The space after the dot is the line's only break opportunity: a narrow card wraps between items, never inside one.
  const dot = (
    <>
      <span aria-hidden className="pl-[0.35em] text-muted-foreground/50">
        ·
      </span>{" "}
    </>
  );
  return (
    <p className={`text-[0.72rem] font-medium leading-relaxed tracking-[0.12em] text-muted-foreground tabular-nums ${className}`}>
      <span className="whitespace-nowrap font-semibold text-foreground">
        {kcal} {labels.kcal}
      </span>
      {macros.map(([macro, short, long, grams]) => (
        <span key={long}>
          {dot}
          <span className="whitespace-nowrap">
            {dots && <MacroDot macro={macro} className="mr-[0.35em] align-middle" />}
            <span aria-hidden>
              {short} {grams}
            </span>
            <span className="sr-only">
              {long} {grams} {labels.weight}
            </span>
          </span>
        </span>
      ))}
      {weight !== undefined && (
        <>
          {dot}
          <span className="whitespace-nowrap">
            {weight} {labels.weight}
          </span>
        </>
      )}
    </p>
  );
}

/** Data badges ("High protein", "Up to 350 kcal"): small pills in the warm tint, the words in warm ink (6:1 and up). */
export function DishBadges({ badges, className = "" }: { badges: readonly string[]; className?: string }) {
  if (badges.length === 0) return null;
  return (
    <ul className={`flex flex-wrap gap-1 ${className}`}>
      {badges.map((badge) => (
        <li
          key={badge}
          className="inline-flex h-5 items-center rounded-full bg-warm-tint px-2 text-[0.7rem] font-semibold leading-none text-warm-ink"
        >
          {badge}
        </li>
      ))}
    </ul>
  );
}
