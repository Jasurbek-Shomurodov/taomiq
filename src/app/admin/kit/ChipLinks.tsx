import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { ScrollFade } from "./ScrollFade";

export type ChipLink = {
  key: string;
  label: string;
  icon: LucideIcon;
  href: string;
  /** How many rows the chip shows; left out when it is not known. */
  count?: number;
};

/**
 * Filter chips kept in the address (docs/plans/warm-wide-motion.md, slice 7): kit/ChipFilter.tsx's rounded pills with
 * an icon in a round, as links, so the server renders the filtered list. The current one carries aria-current and is
 * the filled control. `wrap` keeps a long row wrapping on a phone too (every option on the screen); without it the row
 * scrolls sideways under a finger in its fading frame, as ChipFilter's.
 */
export function ChipLinks({
  label,
  chips,
  value,
  wrap = false,
}: {
  /** The group's accessible name. */
  label: string;
  chips: ChipLink[];
  value: string;
  wrap?: boolean;
}) {
  return (
    <ScrollFade className="adm-chip-frame">
      <nav aria-label={label} className={wrap ? "adm-chips adm-chips-wrap" : "adm-chips"} data-scroll-x={wrap ? undefined : ""}>
        {chips.map(({ key, label: words, icon: Icon, href, count }) => (
          <Link key={key} href={href} aria-current={key === value ? "true" : undefined} scroll={false} className="adm-chip">
            <span className="adm-chip-icon">
              <Icon aria-hidden="true" />
            </span>
            <span>{words}</span>
            {count !== undefined && <span className="adm-chip-count">{count}</span>}
          </Link>
        ))}
      </nav>
    </ScrollFade>
  );
}
