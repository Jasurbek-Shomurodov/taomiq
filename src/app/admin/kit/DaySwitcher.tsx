"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { DateInput } from "./DateInput";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Moves a day sheet between dates: previous day, a date field, next day. The day lives in the address
 * (`<basePath>?date=YYYY-MM-DD`), so a sheet can be bookmarked, shared and reloaded; the page validates it again and
 * falls back to its default day. An arrow at the edge of the allowed range is drawn disabled. Under a finger the
 * field is 44 px tall like the arrows (admin.css, Touch).
 */
export function DaySwitcher({
  basePath,
  day,
  min,
  max,
  prev,
  next,
  labels,
  extraQuery = "",
}: {
  basePath: string;
  /** More of the address kept on every move, e.g. "&days=3". */
  extraQuery?: string;
  day: string;
  min: string;
  max: string;
  prev: string | null;
  next: string | null;
  labels: { group: string; date: string; prev: string; next: string };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const href = (value: string) => `${basePath}?date=${value}${extraQuery}`;

  // The field reports a day once it is typed in full and left (or Enter), or picked in the calendar.
  const go = (value: string) => {
    if (!ISO_DAY.test(value) || value < min || value > max || value === day) return;
    startTransition(() => router.push(href(value)));
  };

  return (
    <div
      role="group"
      aria-label={labels.group}
      aria-busy={pending || undefined}
      // In the strip under the bar on a phone it takes the whole row, the date field between the arrows.
      className="adm-no-print flex items-center gap-1.5 max-md:flex-1 max-md:pb-2"
    >
      <Arrow href={prev ? href(prev) : null} label={labels.prev}>
        <ChevronLeft aria-hidden="true" />
      </Arrow>
      <DateInput
        // Remount on a new day so the field shows it after an arrow or Back in the browser.
        key={day}
        defaultValue={day}
        min={min}
        max={max}
        required
        aria-label={labels.date}
        className="max-md:min-w-0 max-md:flex-1 md:w-[10.5rem]"
        inputClassName="adm-input-compact"
        onValueChange={go}
      />
      <Arrow href={next ? href(next) : null} label={labels.next}>
        <ChevronRight aria-hidden="true" />
      </Arrow>
    </div>
  );
}

function Arrow({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  const className = "adm-btn adm-btn-outline adm-btn-sm adm-btn-icon";
  return href ? (
    <Link href={href} aria-label={label} title={label} className={className}>
      {children}
    </Link>
  ) : (
    <span role="link" aria-disabled="true" aria-label={label} title={label} className={className}>
      {children}
    </span>
  );
}
