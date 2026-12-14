/**
 * A figure whose digits roll into place (docs/plans/warm-wide-motion.md, slice 3, "Why Zar Kebab's roll misaligns,
 * and how ours avoids it"). Styles: globals.css, "Rolling numbers".
 *
 * The value is formatted once (`format`, the repo's own formatters; formatSum by default), then split into
 * characters: every digit is a mask one em tall holding a strip of eleven one-em lines (a blank, then 0–9), and the
 * strip moves by an exact multiple of the line, translateY(calc(-1em * position)), never a percentage. The root sets
 * line-height: 1em and the masks and strips repeat it, so no part inherits another line-height; every part sits at the
 * top of the root's one-em line, so all digits and the static characters (grouping spaces, a minus, "—") share one
 * baseline. Digits are tabular ("tnum"), so a roll never changes a width.
 *
 * Motion (only under prefers-reduced-motion: no-preference, never in print):
 * - on first paint every strip rolls up from its blank line to its digit (a CSS animation, no script);
 * - a new value moves each strip with a transition on transform, so a value that changes mid-roll carries on from
 *   where the strip is, never jumps;
 * - a digit that is new on the left (999 → 1 000) mounts and rolls in from blank like the first paint; one that goes
 *   away leaves at once.
 * `enter={false}` leaves out the first-paint roll (and with it the roll-in of a new left digit, which then just
 * appears): for a figure the visitor reads at once, a price or a result the server already drew, that should only
 * move when something the visitor chose changes it (the customer site's order summary and calculator).
 *
 * The real figure, with its unit, is in a visually hidden span, so screen readers, copy and text checks read
 * "12 345 сум" once, and what is drawn is aria-hidden. The drawn copy holds no text of its own: the strips' digits,
 * the static characters and the unit are generated content (::before), so the element's text is the figure once.
 * The unit sits on the figure's baseline in its own style (`unitClassName`), not rolled.
 *
 * No hooks and no "use client": it renders the same on the server and in the browser, so a server component may pass
 * a `format` function (StatTile's numeric mode) and a client component may re-render it with a new value.
 */
import type { CSSProperties } from "react";
import { formatSum } from "@/i18n/config";

const DASH = "—";

export function RollingNumber({
  value,
  format = formatSum,
  unit,
  unitClassName = "",
  className = "",
  enter = true,
}: {
  /** null (unknown) shows "—", never a made-up 0. */
  value: number | null;
  format?: (value: number) => string;
  /** After the figure ("сум"), not rolled; left out with "—". */
  unit?: string;
  unitClassName?: string;
  className?: string;
  /** Roll in from blank on first paint (default). false: the first value stands still; only later changes roll. */
  enter?: boolean;
}) {
  const known = value !== null && Number.isFinite(value);
  const text = known ? format(value) : DASH;
  const chars = Array.from(text);
  return (
    <span className={`rn ${enter ? "" : "rn-still "}${className}`} data-rolling-number="">
      <span className="sr-only">{unit && known ? `${text} ${unit}` : text}</span>
      <span className="rn-figure" aria-hidden="true">
        {chars.map((char, index) => {
          // Keyed from the right, so the units keep their strips when a digit is added or removed on the left.
          const fromEnd = chars.length - 1 - index;
          const digit = char >= "0" && char <= "9" ? Number(char) : null;
          return digit === null ? (
            <span key={`s${fromEnd}`} className="rn-char" data-ch={char} />
          ) : (
            <span key={`d${fromEnd}`} className="rn-mask">
              {/* Line 0 is blank, line n + 1 is the digit n. */}
              <span className="rn-strip" style={{ "--rn-p": digit + 1 } as CSSProperties} />
            </span>
          );
        })}
      </span>
      {unit && known && <span className={`rn-unit ${unitClassName}`} data-ch={unit} aria-hidden="true" />}
    </span>
  );
}
