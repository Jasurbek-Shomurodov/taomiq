import type { ReactNode } from "react";
import type { Tone } from "./Badge";

/** The ring's colour per tone: the same as the bars (ProgressRow's TONE_FILL), as a stroke. */
const TONE_STROKE: Record<Tone, string> = {
  positive: "stroke-adm-positive",
  negative: "stroke-adm-negative",
  caution: "stroke-adm-caution",
  info: "stroke-adm-info",
  warm: "stroke-adm-warm-ink",
  accent: "stroke-adm-accent",
  neutral: "stroke-adm-muted",
};

/** The ring's circumference in the SVG's units (r = 100 / 2π), so a share of 0.25 is a dash of 25. */
const RADIUS = 15.915494;
/** The white gap between two segments, in the same units. */
const GAP = 0.8;

/**
 * A ring split into shares (docs/plans/warm-wide-motion.md, slice 4: the overview's payment methods, as Zar Kebab's
 * side panel). Decoration only: the shares are always written out beside it (the rows under it), so the SVG is
 * aria-hidden. `children` is drawn in the hole (a total). Each segment draws in from the top on first paint
 * (admin.css, .adm-donut), never under reduced motion or in print.
 */
export function Donut({
  slices,
  children,
  className = "",
}: {
  slices: { key: string; value: number; tone: Tone }[];
  children?: ReactNode;
  className?: string;
}) {
  const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.value), 0);
  const shown = slices.filter((slice) => slice.value > 0);
  let start = 0;
  return (
    <div className={`adm-donut ${className}`}>
      <svg viewBox="0 0 42 42" aria-hidden="true" focusable="false">
        <circle cx="21" cy="21" r={RADIUS} className="adm-donut-track" />
        {total > 0 &&
          shown.map((slice, index) => {
            const length = (slice.value / total) * 100;
            // One segment alone is the whole ring, with no gap.
            const dash = shown.length > 1 ? Math.max(length - GAP, 0.01) : 100;
            const offset = 25 - start;
            start += length;
            return (
              <circle
                key={slice.key}
                cx="21"
                cy="21"
                r={RADIUS}
                className={`adm-donut-slice ${TONE_STROKE[slice.tone]}`}
                strokeDasharray={`${dash} ${100 - dash}`}
                strokeDashoffset={offset}
                style={{ "--i": index } as React.CSSProperties}
              />
            );
          })}
      </svg>
      {children && <div className="adm-donut-hole">{children}</div>}
    </div>
  );
}
