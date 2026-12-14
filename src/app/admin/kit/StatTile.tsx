import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { RollingNumber } from "@/components/motion/RollingNumber";
import type { Tone } from "./Badge";

/**
 * One headline figure: a micro-label, the figure in the stat type with tabular digits (or "—" when it is unknown,
 * never a made-up 0), an icon chip, and an optional line under it (a comparison, a badge). A link when `href` is set:
 * then the whole tile lifts under the pointer and gives under a press (.adm-card-link). `tone` colours the icon chip
 * when the figure needs attention. The print sheets (admin.css) read the figure as the tile's direct <p>.
 *
 * A row of tiles is a .adm-stat-grid (admin.css): on phones two tiles share a row and the tile tightens (smaller
 * padding, chip and figure). A footer's text is shown whole and wraps; the tiles of a row are equally tall
 * (docs/plans/admin-ux-pass.md, A4). A footer that is plain text is wrapped in a span.
 *
 * `numeric` (docs/plans/warm-wide-motion.md, slice 3) shows a number as a rolling figure (components/motion/
 * RollingNumber.tsx) instead of `value`: the digits roll up on first paint and to a new value when it changes, the
 * unit ("сум") stays put beside them. `format` is the repo's own formatter (formatSum by default); null prints "—".
 */
export function StatTile({
  label,
  value,
  numeric,
  icon: Icon,
  href,
  tone = "accent",
  footer,
}: {
  label: ReactNode;
  /** The figure as markup. Ignored when `numeric` is set. */
  value?: ReactNode;
  numeric?: { value: number | null; format?: (value: number) => string; unit?: string };
  icon?: LucideIcon;
  href?: string;
  tone?: Tone;
  footer?: ReactNode;
}) {
  const body = (
    <>
      <div className="adm-stat-head flex items-start justify-between gap-3">
        <p className="adm-micro pt-0.5">{label}</p>
        {Icon && (
          <span className={`adm-tone-${tone} adm-stat-chip`}>
            <Icon aria-hidden="true" />
          </span>
        )}
      </div>
      <p className="adm-stat mt-2">
        {numeric ? (
          <RollingNumber
            value={numeric.value}
            format={numeric.format}
            unit={numeric.unit}
            unitClassName="ml-1.5 text-base font-medium text-adm-muted"
          />
        ) : (
          (value ?? "—")
        )}
      </p>
      {footer && (
        <div className="adm-stat-foot adm-caption">
          {typeof footer === "string" ? <span>{footer}</span> : footer}
        </div>
      )}
    </>
  );
  const className = "adm-panel adm-stat-tile";
  return href ? (
    <Link href={href} className={`${className} adm-card-link`}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
