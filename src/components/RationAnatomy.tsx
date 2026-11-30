import { getDictionary } from "@/i18n";
import { getAnatomyCopy } from "@/i18n/anatomy";
import type { Locale } from "@/i18n/config";
import type { Nutrition } from "@/lib/data/types";
import { RationDrawing } from "./RationDrawing";

/** The section's id: the hero's scroll cue (AnatomyScrollCue) links to it. */
const ANATOMY_ID = "anatomy";

/**
 * The home page's ration anatomy (docs/plans/ration-anatomy.md): a TAOMIQ ration assembles layer by layer while four
 * numbered chapters scroll past it. The container comes first, then the grain base (01), the protein (02), the
 * vegetables and sauce (03), and the lid closes and the label lands (04). A thin gold line fills as the story advances.
 *
 * CSS only (globals.css, "Ration anatomy"), no JavaScript. The sticky stage and the scroll-driven layers exist only
 * where scroll-driven animations are supported and motion is welcome; everywhere else this is a normal section: the
 * finished drawing above four stacked chapters.
 *
 * Chapter 4's data line prints a complete day's real totals (the same `previewTotals` as the hero label) when the
 * caller has them; without them it says in words what every label carries. No number is made up.
 */
export function RationAnatomy({
  locale,
  totals,
  level,
}: {
  locale: Locale;
  /** A complete day's totals at `level`; left out when the day is not complete. */
  totals?: Nutrition;
  /** The program and calorie level those totals belong to (BALANCE / 1800). */
  level?: { name: string; kcal: number };
}) {
  const copy = getAnatomyCopy(locale);
  const t = getDictionary(locale);

  return (
    // scroll-mt: the cue's jump lands the section just under the sticky header (56 px, 64 px from lg).
    <section
      id={ANATOMY_ID}
      aria-labelledby="anatomy-title"
      className="anatomy scroll-mt-14 bg-forest-deep text-ivory lg:scroll-mt-16"
    >
      <div className="container-page pt-16 md:pt-24">
        <p className="label text-gold">{copy.eyebrow}</p>
        <h2 id="anatomy-title" className="reveal mt-4 max-w-2xl font-serif text-4xl leading-[1.1] md:text-5xl">
          {copy.title}
        </h2>
        <p className="mt-5 max-w-xl text-lg leading-relaxed text-ivory/80">{copy.lead}</p>
      </div>

      <div className="anatomy-track">
        <div className="anatomy-stage" aria-hidden>
          <div className="anatomy-figure">
            <RationDrawing />
          </div>
          <div className="anatomy-progress">
            <span />
          </div>
        </div>

        <ol className="anatomy-chapters">
          {copy.chapters.map((chapter, index) => {
            const last = index === copy.chapters.length - 1;
            const withTotals = last && totals !== undefined;
            return (
              <li key={chapter.eyebrow} className="anatomy-chapter">
                <article className={`anatomy-card anatomy-card-${index + 1}`}>
                  <p className="flex items-baseline gap-3">
                    <span className="font-serif text-lg italic text-gold tabular-nums">0{index + 1}</span>
                    <span aria-hidden className="h-px w-8 translate-y-[-0.3em] bg-gold/60" />
                    <span className="label text-gold">{chapter.eyebrow}</span>
                  </p>
                  <h3 className="mt-4 font-serif text-4xl leading-[1.1] 2xl:text-5xl">{chapter.title}</h3>
                  <p className="mt-4 leading-relaxed text-ivory/80">{chapter.text}</p>
                  <hr aria-hidden className="mt-6 h-px border-0 bg-ivory/15" />
                  {withTotals ? (
                    <p className="label label-wide mt-4 leading-loose text-ivory/85 tabular-nums">
                      <span className="sr-only">{copy.totalsNote}: </span>
                      <SpecLine
                        items={[
                          ...(level ? [`${level.name} / ${level.kcal}`] : []),
                          `${totals.kcal} ${t.programs.kcal}`,
                          [`${t.menu.protein} ${totals.protein}`, `${t.menu.proteinFull} ${totals.protein} ${t.menu.weight}`],
                          [`${t.menu.fat} ${totals.fat}`, `${t.menu.fatFull} ${totals.fat} ${t.menu.weight}`],
                          [`${t.menu.carbs} ${totals.carbs}`, `${t.menu.carbsFull} ${totals.carbs} ${t.menu.weight}`],
                        ]}
                      />
                    </p>
                  ) : (
                    <p className="label label-wide mt-4 leading-loose text-ivory/85">
                      <SpecLine items={chapter.spec} />
                    </p>
                  )}
                </article>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

/**
 * The hero's scroll cue (docs/plans/ration-anatomy.md, slice 2): a small tracked word over a hairline with a gold dot,
 * under the hero's pillars, linking down to the anatomy. The dot glides down the line twice and rests at its foot;
 * with reduced motion it simply rests there (globals.css, "Editorial ground").
 */
export function AnatomyScrollCue({ locale }: { locale: Locale }) {
  const { cue } = getAnatomyCopy(locale);
  return (
    <a href={`#${ANATOMY_ID}`} aria-label={cue.name} className="scroll-cue">
      <span className="label">{cue.label}</span>
      <span aria-hidden className="scroll-cue-line">
        <span />
      </span>
    </a>
  );
}

/**
 * The tracked data line: items split by gold dots. The space after each dot is the line's only break opportunity,
 * so a narrow card wraps between items, never inside one. An item given as [short, long] shows the short form and
 * reads the long one ("Б 38" is read as "Белки 38 г").
 */
function SpecLine({ items }: { items: readonly (string | readonly [string, string])[] }) {
  return items.map((item, i) => {
    const [short, long] = typeof item === "string" ? [item, undefined] : item;
    return (
      <span key={i}>
        {i > 0 && (
          <>
            <span aria-hidden className="px-[0.5em] text-gold">
              ·
            </span>{" "}
          </>
        )}
        {/* Short items never break inside; a long one (a whole phrase) may wrap on a narrow card. */}
        <span className={short.length <= 18 ? "whitespace-nowrap" : undefined}>
          {long ? (
            <>
              <span aria-hidden>{short}</span>
              <span className="sr-only">{long}</span>
            </>
          ) : (
            short
          )}
        </span>
      </span>
    );
  });
}
