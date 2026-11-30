import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Tone } from "./Badge";

/**
 * One headline figure: a micro-label, the figure in the stat type with tabular digits (or "—" when it is unknown,
 * never a made-up 0), an icon chip, and an optional line under it (a comparison, a badge). A link when `href` is set:
 * then the whole tile lifts under the pointer and gives under a press (.adm-card-link). `tone` colours the icon chip
 * when the figure needs attention. The print sheets (admin.css) read the figure as the tile's direct <p>.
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
      <div className="flex items-start justify-between gap-3">
        <p className="adm-micro pt-0.5">{label}</p>
        {Icon && (
          <span className={`adm-tone-${tone} grid size-8 shrink-0 place-items-center rounded-adm-control`}>
            <Icon aria-hidden="true" className="size-4" />
          </span>
        )}
      </div>
      <p className="adm-stat mt-2">{value ?? "—"}</p>
      {footer && <div className="adm-caption mt-2 flex flex-wrap items-center gap-2">{footer}</div>}
    </>
  );
  const className = "adm-panel block";
  return href ? (
    <Link href={href} className={`${className} adm-card-link`}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
