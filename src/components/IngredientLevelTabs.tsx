"use client";

import { useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { CHIP } from "./menu-styles";

/**
 * The calorie level chips of the program page's ingredient section (components/ProgramIngredients.tsx): tabs over the
 * levels' lists, which the server renders all at once (`panels`, one per level, in the order of `levels`). Only which
 * panel is shown lives here.
 *
 * The page is prerendered, so the server cannot read ?kcal=. The server's HTML shows the first level; after hydration
 * the address is read (useSyncExternalStore with a server snapshot of null, so hydration matches) and ?kcal=1500 picks
 * that level, which makes a "Light 1500" link land on its list. A chip pressed writes its level back to the address
 * (history.replaceState: no request, no scroll). The ARIA tabs pattern: arrow keys, Home and End move between chips
 * and show their list at once; Tab goes on into the list.
 */
export function IngredientLevelTabs({
  idBase,
  label,
  levels,
  panels,
}: {
  /** Prefix of the tab and panel ids (unique on the page). */
  idBase: string;
  /** The tab list's accessible name ("Калорийность"). */
  label: string;
  levels: { kcal: number; label: string }[];
  panels: ReactNode[];
}) {
  const fromAddress = useSyncExternalStore(subscribeToAddress, readAddressKcal, () => null);
  const [chosen, setChosen] = useState<number | null>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  const known = (kcal: number | null) => kcal !== null && levels.some((level) => level.kcal === kcal);
  const current = known(chosen) ? chosen! : known(fromAddress) ? fromAddress! : levels[0]?.kcal;

  function choose(kcal: number) {
    setChosen(kcal);
    const url = new URL(window.location.href);
    url.searchParams.set("kcal", String(kcal));
    // null, as the Next.js docs do: its own state (with the __NA mark) would skip the router update.
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = levels.length - 1;
    const next =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? index === last
          ? 0
          : index + 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? index === 0
            ? last
            : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    choose(levels[next].kcal);
    tabs.current[next]?.focus();
  }

  return (
    <>
      <div role="tablist" aria-label={label} className="flex flex-wrap gap-2">
        {levels.map((level, index) => {
          const selected = level.kcal === current;
          return (
            <button
              key={level.kcal}
              ref={(node) => {
                tabs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`${idBase}-tab-${level.kcal}`}
              aria-selected={selected}
              aria-controls={`${idBase}-panel-${level.kcal}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => choose(level.kcal)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={`press ${CHIP} tabular-nums transition-colors ${
                selected
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-foreground hover:border-foreground"
              }`}
            >
              {level.label}
            </button>
          );
        })}
      </div>
      {levels.map((level, index) => (
        <div
          key={level.kcal}
          role="tabpanel"
          id={`${idBase}-panel-${level.kcal}`}
          aria-labelledby={`${idBase}-tab-${level.kcal}`}
          // The cards are not focusable: the panel itself takes the Tab after the chips (ARIA tabs pattern).
          tabIndex={0}
          hidden={level.kcal !== current}
          className="ingredient-panel mt-6 rounded-(--radius-card) outline-offset-4 focus-visible:outline-2 focus-visible:outline-(color:--focus-ring)"
        >
          {panels[index]}
        </div>
      ))}
    </>
  );
}

function subscribeToAddress(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

/** ?kcal= of the address as a whole number, or null. */
function readAddressKcal(): number | null {
  const raw = new URLSearchParams(window.location.search).get("kcal");
  if (!raw || !/^\d{3,4}$/.test(raw)) return null;
  return Number(raw);
}
