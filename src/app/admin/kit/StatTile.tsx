import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Tone } from "./Badge";

/**
 * One headline figure: a micro-label, the figure in the stat type with tabular digits (or "—" when it is unknown,
 * never a made-up 0), an icon chip, and an optional line under it (a comparison, a badge). A link when `href` is set:
 * then the whole tile lifts under the pointer and gives under a press (.adm-card-link). `tone` colours the icon chip
 * when the figure needs attention. The print sheets (admin.css) read the figure as the tile's direct <p>.
 *
 * A row of tiles is a .adm-stat-grid (admin.css): on phones two tiles share a row and the tile tightens (smaller
 * padding, chip and figure; a footer's text is held to two lines). A footer that is plain text is wrapped in a span
 * for that; a footer's own spans are held the same way, its buttons and badges never.
 */
export function StatTile({
  label,
  value,
  icon: Icon,
  href,
  tone = "accent",
  footer,
}: {
  label: ReactNode;
  value: ReactNode;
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
      <p className="adm-stat mt-2">{value ?? "—"}</p>
      {footer && (
        <div className="adm-stat-foot adm-caption mt-2 flex flex-wrap items-center gap-2">
          {typeof footer === "string" ? <span>{footer}</span> : footer}
        </div>
      )}
    </>
  );
  const className = "adm-panel adm-stat-tile block";
  return href ? (
    <Link href={href} className={`${className} adm-card-link`}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
