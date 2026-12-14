import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";

/**
 * Kitchen → Menu's two views as underlined tabs in the top bar (docs/plans/menu-board-ux.md, item 9): the day board
 * (`/menu?day=N`) and a program's 30 days (`/menu/cycle?program=…`). Both edit the menu. Each link carries the program
 * on screen, so switching keeps it. Plain module: the board's workspace and the 30 days' server page both render it.
 */
export function MenuTabs({
  locale,
  current,
  dayHref,
  cycleHref,
}: {
  locale: Locale;
  current: "day" | "cycle";
  dayHref: string;
  cycleHref: string;
}) {
  const m = getAdminDictionary(locale).menu;
  return (
    <nav aria-label={m.tabsAria} className="adm-tabs">
      <Link href={dayHref} aria-current={current === "day" ? "page" : undefined}>
        {m.tabs.day}
      </Link>
      <Link href={cycleHref} aria-current={current === "cycle" ? "page" : undefined}>
        {m.tabs.cycle}
      </Link>
    </nav>
  );
}
