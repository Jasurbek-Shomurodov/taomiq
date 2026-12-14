"use client";

import Link, { useLinkStatus } from "next/link";
import { useLayoutEffect, useRef, ViewTransition } from "react";
import { DAY_CIRCLE, DAY_ROW } from "./menu-styles";

/**
 * The menu cycle's days (not calendar dates; settings.cycle_days) as real links. The ink indicator is one named view transition: on a day change
 * the old and new indicator pair up and the browser glides it across. The active day's number is a second named
 * transition, after the indicator in the DOM so it is drawn above it: the new day's white number rides along on the
 * disc, so it is never hidden under the disc or missing while it travels. Without view transitions the indicator
 * simply appears on the new day.
 */
export function DayPicker({
  days,
  active,
  hrefPrefix,
  labelledBy,
  describedBy,
}: {
  days: number;
  active: number;
  /** URL up to and including "day=", e.g. "/uz/menu?program=balance&kcal=1800&day=". */
  hrefPrefix: string;
  labelledBy: string;
  /** The hint that says these are menu days, not dates. */
  describedBy?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);

  // Keep the active day in the middle of the row: at once on mount (landing on day 22 must not show
  // days 1–7), smoothly when the day changes (e.g. from the previous / next buttons).
  useLayoutEffect(() => {
    const row = scroller.current;
    const current = row?.querySelector<HTMLElement>('[aria-current="true"]');
    const first = !mounted.current;
    mounted.current = true;
    if (!row || !current || row.scrollWidth <= row.clientWidth) return;

    const left = current.offsetLeft - (row.clientWidth - current.offsetWidth) / 2;
    const smooth = !first && window.matchMedia("(prefers-reduced-motion: no-preference)").matches;
    row.scrollTo({ left, behavior: smooth ? "smooth" : "instant" });
  }, [active]);

  return (
    <nav aria-labelledby={labelledBy} aria-describedby={describedBy}>
      {/* The circles show their own pending ring (below), so the document-wide marker and progress line stay out
          (data-nav-feedback="own", components/TapFeedback.tsx); a day picked is a choice made, so it gives the tap pulse. */}
      <div ref={scroller} className={DAY_ROW} data-nav-feedback="own" data-haptic="tap">
        {Array.from({ length: days }, (_, i) => i + 1).map((d) => {
          const isActive = d === active;
          return (
            <Link
              key={d}
              href={`${hrefPrefix}${d}`}
              scroll={false}
              aria-current={isActive ? "true" : undefined}
              className={`press ${DAY_CIRCLE} ${
                isActive
                  ? "border-transparent font-semibold text-on-selected"
                  : "border-border bg-card text-foreground hover:border-foreground"
              }`}
            >
              {isActive && (
                <ViewTransition name="menu-day-indicator" share="day-glide" default="none">
                  <span aria-hidden className="absolute -inset-px rounded-full bg-selected" />
                </ViewTransition>
              )}
              <PendingRing />
              {isActive ? (
                // The disc's full box, so the snapshot keeps one size whether the number has one digit or two.
                <ViewTransition name="menu-day-number" share="day-number" default="none">
                  <span className="relative flex size-full items-center justify-center">{d}</span>
                </ViewTransition>
              ) : (
                <span className="relative">{d}</span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/** Immediate feedback on the tapped day while its menu loads. Always rendered: no layout shift. */
function PendingRing() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute -inset-[3px] rounded-full border-2 border-foreground/40 transition-opacity duration-150 ${
        pending ? "opacity-100" : "opacity-0"
      }`}
    />
  );
}
