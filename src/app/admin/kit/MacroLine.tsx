import { Fragment } from "react";
import { MacroDot } from "@/components/dish-parts";

/**
 * Protein, fat and carbohydrate as "Б 12 · Ж 8 · У 30", each item after its macro colour dot (--macro-*, the same dots
 * as the public site's; docs/plans/color-palette-theming.md, slice 4). The letters always name the macros, so the colour
 * is never the only signal; the figures keep the text colour around them. A dot never wraps away from its item.
 * Without `labels` it is the table form, "12 / 8 / 30", under a column header that carries the letters ("Б / Ж / У").
 * Plain module without hooks, so server and client screens both use it.
 */
export function MacroLine({
  protein,
  fat,
  carbs,
  labels,
}: {
  protein: number | string;
  fat: number | string;
  carbs: number | string;
  /** The short letters from the dictionary (t.common.p, f, c). Left out under a header that names them. */
  labels?: { p: string; f: string; c: string };
}) {
  const items = [
    ["protein", labels?.p, protein],
    ["fat", labels?.f, fat],
    ["carbs", labels?.c, carbs],
  ] as const;
  return items.map(([macro, letter, grams], i) => (
    <Fragment key={macro}>
      {i > 0 && (labels ? " · " : " / ")}
      <span className="whitespace-nowrap">
        <MacroDot macro={macro} className="mr-[0.35em] align-middle" />
        {letter ? `${letter} ${grams}` : grams}
      </span>
    </Fragment>
  ));
}
