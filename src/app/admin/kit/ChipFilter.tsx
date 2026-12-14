"use client";

import type { LucideIcon } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";
import { ScrollFade } from "./ScrollFade";

export type Chip<K extends string> = {
  /** null is "all": no filter. */
  key: K | null;
  label: string;
  icon: LucideIcon;
  /** A picture of the group, when it has one: drawn in the icon's round place. */
  photo?: string | null;
  /** A drawn mark of the group's own (an ingredient category's icon chip), in place of the round icon. */
  glyph?: ReactNode;
  /** How many rows the chip shows; left out when it is not known. */
  count?: number;
};

/**
 * A row of filter chips (docs/plans/warm-wide-motion.md, slice 5, after Zar Kebab's menu categories): rounded pills,
 * each with its icon (or the group's photo) in a round, its words and its count. The chosen chip is the filled control
 * (forest, ivory in the dark theme); the others are plain pills that take the hover tint. One is always chosen
 * (aria-pressed). From a tablet up the chips wrap onto more rows; on a phone the row scrolls sideways under a finger,
 * the side with more fading out (kit/ScrollFade.tsx), declared as a sideways scroller (data-scroll-x).
 */
export function ChipFilter<K extends string>({
  label,
  chips,
  value,
  onChange,
  wrap = false,
}: {
  /** The group's accessible name. */
  label: string;
  chips: Chip<K>[];
  value: K | null;
  onChange: (next: K | null) => void;
  /** Wrap onto more rows on a phone too, instead of scrolling sideways (a filter whose every option should show). */
  wrap?: boolean;
}) {
  return (
    <ScrollFade className="adm-chip-frame">
      <div
        role="group"
        aria-label={label}
        className={wrap ? "adm-chips adm-chips-wrap" : "adm-chips"}
        data-scroll-x={wrap ? undefined : ""}
      >
        {chips.map(({ key, label: words, icon: Icon, photo, glyph, count }) => (
          <button
            key={key ?? ""}
            type="button"
            aria-pressed={value === key}
            onClick={() => onChange(key)}
            className="adm-chip"
          >
            {glyph ?? (
              <span className="adm-chip-icon">
                {photo ? <Image src={photo} alt="" fill sizes="28px" className="object-cover" /> : <Icon aria-hidden="true" />}
              </span>
            )}
            <span>{words}</span>
            {count !== undefined && <span className="adm-chip-count">{count}</span>}
          </button>
        ))}
      </div>
    </ScrollFade>
  );
}
