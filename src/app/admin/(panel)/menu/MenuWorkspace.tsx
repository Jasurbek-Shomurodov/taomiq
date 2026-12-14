"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { cycleHref } from "@/lib/admin/menu-board";
import { TopBarTabs } from "../../shell/TopBarSlot";
import { CycleLength, type CycleInfo } from "./CycleLength";
import { MenuTabs } from "./MenuTabs";

/** A day of the board. `?variant=` of older links is ignored: the board shows every program. */
export const menuHref = (day: number) => `/menu?day=${day}`;

export type PickerProps = {
  day: number;
  /** The menu cycle: the grid shows its days; the owner changes its length here. */
  cycle: CycleInfo;
  /** Saved meals per cycle day across every calorie level, day 1 first (one per day of the cycle). */
  filledByDay: number[];
  /** The meals each day needs: every calorie level's meals of that day (menu-board.ts daySlots), added up. */
  neededByDay: number[];
  locale: Locale;
};

/**
 * The program a phone shows (docs/plans/menu-board-ux.md, item 7: one program at a time below lg). It lives here, outside
 * the keyed board, so a day switch keeps it; null: the first program.
 */
const ShownProgramContext = createContext<readonly [string | null, (id: string) => void]>([null, () => {}]);

/** For the day board: the program on a phone's screen, and the switch. */
export function useShownProgram() {
  return useContext(ShownProgramContext);
}

/** The day board tells the workspace whether it has unsaved changes. */
const DirtyContext = createContext<(dirty: boolean) => void>(() => {});

/** For the day board: report unsaved changes (and none once it unmounts or its page is hidden). */
export function useReportDirty(dirty: boolean) {
  const setDirty = useContext(DirtyContext);
  useEffect(() => {
    setDirty(dirty);
  }, [dirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);
}

/**
 * The menu screen's frame: the day picker, rendered once for the route (search params keep the page's state, so it
 * does not remount when the day changes and focus stays on the day just chosen), and the keyed day board as children.
 *
 * While the board has unsaved changes, every same-site link on the page (the picker, the sidebar, the top bar)
 * asks first, and closing or reloading the tab gets the browser's own question.
 */
export function MenuWorkspace({
  picker,
  programs,
  program,
  children,
}: {
  picker: PickerProps;
  /** The board's programs, for the "All days" tab's link. */
  programs: { id: string; slug: string }[];
  /** The program a phone shows first (`?program=`), or null for the first. */
  program: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const m = getAdminDictionary(picker.locale).menu;
  const [dirty, setDirty] = useState(false);
  const [shown, setShown] = useState<string | null>(program);
  const shownProgram = programs.find((p) => p.id === shown) ?? programs[0];
  const [target, setTarget] = useState<string | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  // Capture phase on the document, ahead of next/link and the browser: a plain left click on a same-site link to
  // another address. New tabs, downloads and other sites go as usual.
  useEffect(() => {
    if (!dirty) return;
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if ((anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      returnFocus.current = anchor;
      setTarget(`${url.pathname}${url.search}${url.hash}`);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function leave() {
    if (!target) return;
    const href = target;
    // Until the next page reports, nothing is unsaved: the person chose to drop the changes.
    setDirty(false);
    setTarget(null);
    router.push(href);
  }

  return (
    <DirtyContext.Provider value={setDirty}>
      <ShownProgramContext.Provider value={[shown, setShown] as const}>
        <TopBarTabs>
          <MenuTabs
            locale={picker.locale}
            current="day"
            dayHref={menuHref(picker.day)}
            cycleHref={shownProgram ? cycleHref(shownProgram) : "/menu/cycle"}
          />
        </TopBarTabs>
        <MenuPicker {...picker} />
        {children}
      </ShownProgramContext.Provider>

      <AlertDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      >
        <AlertDialogContent
          onOverlayClick={() => setTarget(null)}
          // Back to the link that was pressed: on the picker it is the newly chosen day after leaving.
          finalFocus={() => {
            const el = returnFocus.current;
            return el && el.isConnected && el.getClientRects().length > 0 ? el : true;
          }}
          className="rounded-adm-dialog border border-adm-border bg-adm-surface text-adm-text"
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="font-sans text-lg font-semibold text-adm-text">
              {m.leaveTitle(picker.day)}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-adm-muted">{m.leaveText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-adm-btn border-adm-border px-4 py-0 text-sm text-adm-text">
              {m.stay}
            </AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={leave} className="rounded-adm-btn px-4 py-0 text-sm">
              {m.leaveButton}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DirtyContext.Provider>
  );
}

const STATE_CELL = {
  selected:
    "border-adm-highlight bg-adm-highlight text-adm-on-highlight font-semibold ring-2 ring-adm-text ring-offset-2 ring-offset-adm-surface",
  complete: "border-adm-accent bg-adm-accent text-adm-on-accent",
  partial: "border-adm-accent bg-adm-surface text-adm-accent-ink",
  empty: "border-dashed border-adm-muted/60 bg-adm-surface text-adm-muted",
} as const;

const STATE_SWATCH = {
  selected: "border-adm-highlight bg-adm-highlight ring-2 ring-adm-text ring-offset-1 ring-offset-adm-surface",
  complete: "border-adm-accent bg-adm-accent",
  partial: "border-adm-accent bg-adm-surface text-adm-accent-ink",
  empty: "border-dashed border-adm-muted/60 bg-adm-surface",
} as const;

/**
 * The cycle's days as a grid with a legend. A day is complete when every calorie level has all its meals. Day states
 * differ in shape as well as colour: a ring for the selected day, a fill when complete, a dot when partly filled, a
 * dashed outline when empty. Each day is a small card (docs/plans/warm-wide-motion.md, slice 9): it lifts under the
 * pointer and gives under a press (.adm-card-link), and the days rise in one after another when the menu is first
 * painted (the grid stays mounted across day switches, so they do not rise again).
 */
function MenuPicker({ day, cycle, filledByDay, neededByDay, locale }: PickerProps) {
  const m = getAdminDictionary(locale).menu;

  return (
    <section className="adm-panel adm-panel-flush">
      <div className="grid gap-4 p-4 sm:p-5">
        <nav aria-label={m.daysAria} className="motion-stagger grid grid-cols-6 gap-2 sm:max-w-xl sm:grid-cols-10">
          {Array.from({ length: cycle.days }, (_, i) => i + 1).map((d) => {
            const filled = filledByDay[d - 1] ?? 0;
            const needed = neededByDay[d - 1] ?? 0;
            const partial = filled > 0 && filled < needed;
            const state = d === day ? "selected" : needed > 0 && filled >= needed ? "complete" : partial ? "partial" : "empty";
            const tooltip = m.dayTooltip(d, filled, needed);
            return (
              <Link
                key={d}
                href={menuHref(d)}
                title={tooltip}
                aria-current={d === day ? "true" : undefined}
                className={`adm-card-link relative flex aspect-square w-full flex-col items-center justify-center rounded-lg border text-sm tabular-nums ${STATE_CELL[state]}`}
              >
                <span aria-hidden="true">{d}</span>
                {partial && (
                  <span aria-hidden="true" className="absolute bottom-1.5 size-1.5 rounded-full bg-current" />
                )}
                <span className="sr-only">{tooltip}</span>
              </Link>
            );
          })}
        </nav>

        <ul aria-label={m.legendAria} className="adm-caption flex flex-wrap gap-x-5 gap-y-2">
          {(["selected", "complete", "partial", "empty"] as const).map((key) => (
            <li key={key} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`relative flex size-4 shrink-0 items-end justify-center rounded border pb-0.5 ${STATE_SWATCH[key]}`}
              >
                {key === "partial" && <span className="size-1 rounded-full bg-current" />}
              </span>
              {m.legend[key]}
            </li>
          ))}
        </ul>

        <CycleLength cycle={cycle} day={day} locale={locale} />
      </div>
    </section>
  );
}
