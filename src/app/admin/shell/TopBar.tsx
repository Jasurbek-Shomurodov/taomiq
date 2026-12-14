"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode, type Ref } from "react";
import { ScrollFade } from "../kit/ScrollFade";
import { activeNavKey, isNavListPath, sectionViewOf, type NavKey, type NavSectionKey } from "./nav";
import { ADMIN_TAB_TRANSITION } from "./page-transition";
import { ThemeToggle, type ThemeLabels } from "./ThemeToggle";
import { attachActionsSlot, attachBackSlot, attachTabsSlot, attachTitleSlot, useSlotFilled } from "./TopBarSlot";

/** A section tab crossfades its page (./page-transition.ts): the same place, other content. */
const TAB_TYPES = [ADMIN_TAB_TRANSITION];

/** Two staggered bars, the long one over the short: the drawer's menu mark. */
function DrawerIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
      <path d="M4 8h16" />
      <path d="M4 16h10" />
    </svg>
  );
}

/**
 * Marks a title that does not fit on one line (data-long on the <h1>), for the phone rule in admin.css: it then wraps
 * onto a second line at a smaller size instead of ending in "…" (docs/plans/admin-ux-pass.md, A3). The title is
 * measured as the bar first draws it (one line, full size), so the mark is taken off before each measurement; it is
 * written straight to the element, on a new title and on a new width, so the bar never re-renders for it.
 */
function useLongTitleMark() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const element = heading.current;
    if (!element) return;
    const measure = () => {
      element.removeAttribute("data-long");
      const cut = Array.from(element.querySelectorAll<HTMLElement>(".adm-truncate")).some((text) => text.scrollWidth > text.clientWidth + 1);
      element.toggleAttribute("data-long", cut);
    };
    const sizes = new ResizeObserver(measure);
    sizes.observe(element);
    // The page's title arrives through a portal (TopBarSlot.tsx) and changes with the page.
    const changes = new MutationObserver(measure);
    changes.observe(element, { childList: true, subtree: true, characterData: true });
    // The width of the title's letters changes when the panel's font arrives.
    let alive = true;
    void document.fonts?.ready.then(() => {
      if (alive) measure();
    });
    measure();
    return () => {
      alive = false;
      sizes.disconnect();
      changes.disconnect();
    };
  }, []);
  return heading;
}

/**
 * The one top bar (60 px): the drawer button (phones and tablets, or desktop while the rail is folded), the page's
 * back arrow, its title, its tabs, and its actions on the right, then the theme toggle. The title is the nav label of
 * the current row unless the page sets its own (<TopBarTitle>); the page fills the other slots through
 * TopBarSlot.tsx. On a phone a title too long for one line wraps onto a second (useLongTitleMark), and the bar's
 * first row grows with it.
 *
 * Sections (nav.ts NAV_SECTIONS; docs/plans/admin-ux-pass.md, slice 6): on the list page of a row that belongs to a
 * section (/ingredients, /purchases, /equipment) the title is the section's label and the section's pages are tabs
 * beside it, drawn here and not by the page, so they are in the server HTML and no page repeats them. Only the pages
 * this person may open are tabs; with one such page there are none and the title is that page's own. While the bar is
 * too narrow for title, tabs and the page's buttons on one row (a phone, a tablet, a small laptop with the rail
 * open), the section's tabs are the strip under it (data-section; admin.css). A page under a
 * row (/ingredients/123, with its back arrow and its own title) has no section tabs. A page of a section must not
 * fill the tab slot itself (<TopBarTabs>): two rows of tabs cannot share the bar, so its own tabs go at the top of
 * its content (purchases).
 */
export function TopBar({
  titles,
  sections,
  badges,
  openMenuLabel,
  themeLabels,
  onOpenDrawer,
  drawerButtonRef,
  status,
}: {
  /** Nav labels in the panel's language, for the rows this person may open: the default titles and the tab labels. */
  titles: Partial<Record<NavKey, string>>;
  /** The sections' labels. */
  sections: Record<NavSectionKey, string>;
  /** The rows' count pills (the team requests): shown on a row's tab as well as in the sidebar. */
  badges: Partial<Record<NavKey, ReactNode>>;
  openMenuLabel: string;
  themeLabels: ThemeLabels;
  onOpenDrawer: () => void;
  drawerButtonRef?: Ref<HTMLButtonElement>;
  /** The shell's own state before the page's actions: the connection notice (live.tsx). */
  status?: ReactNode;
}) {
  const pathname = usePathname();
  const current = activeNavKey(pathname);
  const hasTitle = useSlotFilled("title");
  const hasTabs = useSlotFilled("tabs");
  const titleRef = useLongTitleMark();
  // Decided by the address first (a list page), so the tabs neither flash on a page that is about to set its own
  // title nor wait for scripts on one that does not.
  const view = current && !hasTitle && isNavListPath(pathname) ? sectionViewOf(current, (key) => titles[key] !== undefined) : null;

  return (
    <header className="adm-topbar" data-tabs={hasTabs || view !== null || undefined} data-section={view !== null || undefined}>
      <div className="adm-topbar-lead">
        <button
          ref={drawerButtonRef}
          type="button"
          onClick={onOpenDrawer}
          aria-label={openMenuLabel}
          title={openMenuLabel}
          className="adm-drawer-btn adm-btn adm-btn-outline adm-btn-icon"
        >
          <DrawerIcon />
        </button>
        <div ref={attachBackSlot} className="contents" />
        <h1 ref={titleRef} className="adm-topbar-title">
          <span ref={attachTitleSlot} className="contents" />
          {!hasTitle && current && <span className="adm-truncate">{view ? sections[view.section.key] : titles[current]}</span>}
        </h1>
      </div>
      <div className="adm-topbar-tabs">
        {view && (
          // A new frame and row per section, so one section's tabs never slide into another's.
          <ScrollFade key={view.section.key}>
            <nav aria-label={sections[view.section.key]} className="adm-tabs">
              {view.children.map((child) => (
                <Link
                  key={child.key}
                  href={child.href}
                  transitionTypes={TAB_TYPES}
                  aria-current={child.key === current ? "page" : undefined}
                >
                  {titles[child.key]}
                  {badges[child.key]}
                </Link>
              ))}
            </nav>
          </ScrollFade>
        )}
        {/* The page's own tabs (<TopBarTabs>). */}
        <div ref={attachTabsSlot} className="contents" />
      </div>
      <div className="adm-topbar-trail">
        {status}
        <div ref={attachActionsSlot} className="flex items-center gap-2" />
        <ThemeToggle labels={themeLabels} />
      </div>
    </header>
  );
}
