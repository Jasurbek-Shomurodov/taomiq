"use client";

import { LogOut, PanelLeft, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode, Ref } from "react";
import { Lockup } from "@/components/Logo";
import type { Locale } from "@/i18n/config";
import { signOut } from "@/lib/admin/actions";
import { LanguageSegmented } from "../LanguageSwitch";
import { ADMIN_PAGE_TRANSITION } from "./page-transition";
import {
  NAV,
  NAV_GROUPS,
  activeNavKey,
  sectionViewOf,
  type NavGroup,
  type NavItemView,
  type NavKey,
  type NavRow,
  type NavSection,
  type NavSectionKey,
} from "./nav";
import type { ThemeLabels } from "./ThemeToggle";

export type ShellLabels = {
  mainNav: string;
  openMenu: string;
  closeMenu: string;
  collapse: string;
  home: string;
  signOut: string;
  switcher: string;
  groups: Record<Exclude<NavGroup, "overview">, string>;
  /** The section parents' labels (nav.ts NAV_SECTIONS). */
  sections: Record<NavSectionKey, string>;
  /** The top bar's theme toggle (ThemeToggle.tsx). */
  theme: ThemeLabels;
};

export type ShellAccount = { name: string; email: string; role: string };

/** A row or the logo opens its page with the page entry (./page-transition.ts). */
const PAGE_TYPES = [ADMIN_PAGE_TRANSITION];

/** What a group shows, in order: plain rows, and one row per section with the children this role may open (two or more). */
type GroupEntry = { kind: "row"; row: NavRow } | { kind: "section"; section: NavSection; children: NavRow[] };

function groupEntries(rows: NavRow[], allowed: (key: NavKey) => boolean): GroupEntry[] {
  const entries: GroupEntry[] = [];
  const done = new Set<NavSectionKey>();
  for (const row of rows) {
    const view = sectionViewOf(row.key, allowed);
    // Outside a section, or the only child this role may open: the row itself.
    if (!view) entries.push({ kind: "row", row });
    else if (!done.has(view.section.key)) {
      done.add(view.section.key);
      entries.push({ kind: "section", ...view });
    }
  }
  return entries;
}

/**
 * The sidebar: TAOMIQ lockup with the role, grouped rows (44 px, a 20 px icon and the label at the body size, the
 * current one on the warm tint; docs/plans/warm-wide-motion.md, slice 2) under small sentence-case group headings and,
 * at the foot, the language switch and the account with sign-out. The rows are flat: a section (nav.ts NAV_SECTIONS) is one row, and its pages are tabs in the top bar
 * (TopBar.tsx). Rendered twice by the shell: in the desktop rail (its button folds the rail) and in the phone
 * drawer (its button closes the drawer, and so does following a link).
 */
export function Sidebar({
  placement,
  onHide,
  onNavigate,
  hideButtonRef,
  items,
  badges,
  account,
  locale,
  labels,
}: {
  placement: "rail" | "drawer";
  onHide: () => void;
  onNavigate?: () => void;
  /** The fold/close button, for the shell to move focus to. */
  hideButtonRef?: Ref<HTMLButtonElement>;
  items: NavItemView[];
  /** A count pill after a row's label (the new requests), rendered by the server. */
  badges: Partial<Record<NavItemView["key"], ReactNode>>;
  account: ShellAccount;
  locale: Locale;
  labels: ShellLabels;
}) {
  const current = activeNavKey(usePathname());
  const hideLabel = placement === "drawer" ? labels.closeMenu : labels.collapse;
  const displayName = account.name || account.email;
  const initial = (displayName.trim()[0] ?? "?").toUpperCase();
  const allowed = new Map(items.map((item) => [item.key, item.label]));

  return (
    <aside className="adm-sidebar">
      {/* Lockup and role on one side, the sidebar's own fold/close button on the other. The role is never cut: a word
          that does not fit beside the lockup (most do not in the 17 rem rail) sits on its own line under it. */}
      <div className="flex shrink-0 items-center justify-between gap-2 pb-1.5 pl-4 pr-2.5 pt-2">
        <Link
          href="/"
          onNavigate={onNavigate}
          transitionTypes={PAGE_TYPES}
          aria-label={`${labels.home} (${account.role})`}
          className="flex min-h-11 min-w-0 flex-wrap content-center items-center gap-x-2.5 gap-y-0.5 rounded-adm-control"
        >
          <Lockup layout="inline" onDark={false} markSize={28} className="adm-logo text-[18px]" />
          <span className="adm-badge adm-role adm-tone-accent">{account.role}</span>
        </Link>
        <button ref={hideButtonRef} type="button" onClick={onHide} aria-label={hideLabel} title={hideLabel} className="adm-btn adm-btn-ghost adm-btn-sm adm-btn-icon">
          <PanelLeft aria-hidden="true" />
        </button>
      </div>

      {/* Rows scroll inside the sidebar when the window is short. */}
      <nav aria-label={labels.mainNav} className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
        {NAV_GROUPS.map((group) => {
          const rows = NAV.filter((entry) => entry.group === group && allowed.has(entry.key));
          if (rows.length === 0) return null;
          const heading = group === "overview" ? null : labels.groups[group];
          return (
            <div key={group} role="group" aria-label={heading ?? undefined} className="adm-nav-group">
              {heading && <p className="adm-nav-heading">{heading}</p>}
              <ul className="flex flex-col gap-0.5">
                {groupEntries(rows, (key) => allowed.has(key)).map((entry) => {
                  // A section's row opens its first page, is the current row on any of its pages and carries their
                  // counts (the team requests).
                  const view: { key: string; href: string; icon: LucideIcon; label: string | undefined; keys: NavKey[] } =
                    entry.kind === "row"
                      ? { key: entry.row.key, href: entry.row.href, icon: entry.row.icon, label: allowed.get(entry.row.key), keys: [entry.row.key] }
                      : {
                          key: `section-${entry.section.key}`,
                          href: entry.children[0].href,
                          icon: entry.section.icon,
                          label: labels.sections[entry.section.key],
                          keys: entry.children.map((child) => child.key),
                        };
                  const Icon = view.icon;
                  const counts = view.keys.filter((key) => badges[key]);
                  return (
                    <li key={view.key}>
                      <Link
                        href={view.href}
                        onNavigate={onNavigate}
                        transitionTypes={PAGE_TYPES}
                        aria-current={current !== null && view.keys.includes(current) ? "page" : undefined}
                        className="adm-nav-row"
                      >
                        <Icon aria-hidden="true" strokeWidth={2} />
                        <span className="adm-nav-label">{view.label}</span>
                        {counts.length > 0 && (
                          <span className="ml-auto flex shrink-0 items-center gap-1.5">
                            {counts.map((key) => (
                              <span key={key} className="flex">
                                {badges[key]}
                              </span>
                            ))}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Foot: language, then the signed-in account and sign-out. */}
      <div className="flex shrink-0 flex-col gap-1 px-3 pb-2 pt-1.5">
        <LanguageSegmented locale={locale} label={labels.switcher} />
        {/* Sign-out stays clear of the account line: a session-ending tap is never beside a routine one. */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 p-1.5">
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-full bg-adm-accent text-sm font-bold text-adm-on-accent"
            >
              {initial}
            </span>
            <span className="min-w-0 flex-1 leading-[1.35]">
              <strong className="block text-sm font-semibold [overflow-wrap:anywhere]">{displayName}</strong>
              <span className="block text-[16px] text-adm-muted [overflow-wrap:anywhere]">
                {account.name && account.email ? account.email : account.role}
              </span>
            </span>
          </div>
          <form action={signOut}>
            <button
              type="submit"
              aria-label={labels.signOut}
              title={labels.signOut}
              className="adm-btn adm-btn-ghost adm-btn-sm adm-btn-icon hover:text-adm-negative"
            >
              <LogOut aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}
