"use client";

import { ChevronRight, LogOut, PanelLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode, Ref } from "react";
import { Lockup } from "@/components/Logo";
import type { Locale } from "@/i18n/config";
import { signOut } from "@/lib/admin/actions";
import { LanguageSegmented } from "../LanguageSwitch";
import {
  NAV,
  NAV_GROUPS,
  activeNavKey,
  navSectionOf,
  type NavGroup,
  type NavItemView,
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

type NavRow = (typeof NAV)[number];

/** What a group shows, in order: plain rows, and sections with the children this role may open (two or more). */
type GroupEntry = { kind: "row"; row: NavRow } | { kind: "section"; section: NavSection; children: NavRow[] };

function groupEntries(rows: NavRow[]): GroupEntry[] {
  const entries: GroupEntry[] = [];
  const done = new Set<NavSection["key"]>();
  for (const row of rows) {
    const section = navSectionOf(row.key);
    if (!section) {
      entries.push({ kind: "row", row });
      continue;
    }
    if (done.has(section.key)) continue;
    done.add(section.key);
    const children = rows.filter((entry) => (section.children as readonly string[]).includes(entry.key));
    // A section with one allowed child is just that child's row: no chevron, no nesting.
    if (children.length === 1) entries.push({ kind: "row", row: children[0] });
    else entries.push({ kind: "section", section, children });
  }
  return entries;
}

/**
 * The sidebar: TAOMIQ lockup with the role, grouped rows (some folded into sections, nav.ts NAV_SECTIONS) and, at the
 * foot, the language switch and the account
 * with sign-out. Rendered twice by the shell: in the desktop rail (its button folds the rail) and in the phone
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
  /** A count pill after a row's label (the new orders), rendered by the server. */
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
          that does not fit beside the lockup (most do not in the 16 rem rail) sits on its own line under it. */}
      <div className="flex shrink-0 items-center justify-between gap-2 pb-1.5 pl-4 pr-2.5 pt-2">
        <Link
          href="/"
          onNavigate={onNavigate}
          aria-label={`${labels.home} (${account.role})`}
          className="flex min-h-11 min-w-0 flex-wrap content-center items-center gap-x-2.5 gap-y-0.5 rounded-adm-control"
        >
          <Lockup layout="inline" onDark={false} markSize={28} className="adm-logo text-[17px]" />
          <span className="adm-badge adm-role adm-tone-accent">{account.role}</span>
        </Link>
        <button ref={hideButtonRef} type="button" onClick={onHide} aria-label={hideLabel} title={hideLabel} className="adm-btn adm-btn-ghost adm-btn-sm adm-btn-icon">
          <PanelLeft aria-hidden="true" />
        </button>
      </div>

      {/* Rows scroll inside the sidebar when the window is short. A section shows its children only while the
          current page is one of them; closed, they are not rendered at all, so Tab and screen readers skip them. */}
      <nav aria-label={labels.mainNav} className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2">
        {NAV_GROUPS.map((group) => {
          const rows = NAV.filter((entry) => entry.group === group && allowed.has(entry.key));
          if (rows.length === 0) return null;
          const heading = group === "overview" ? null : labels.groups[group];
          return (
            <div key={group} role="group" aria-label={heading ?? undefined} className="adm-nav-group">
              {heading && <p className="adm-micro adm-nav-heading">{heading}</p>}
              <ul className="flex flex-col gap-0.5">
                {groupEntries(rows).map((entry) => {
                  if (entry.kind === "row") {
                    const { row } = entry;
                    const Icon = row.icon;
                    return (
                      <li key={row.key}>
                        <Link
                          href={row.href}
                          onNavigate={onNavigate}
                          aria-current={row.key === current ? "page" : undefined}
                          className="adm-nav-row"
                        >
                          <Icon aria-hidden="true" strokeWidth={2} />
                          <span className="truncate">{allowed.get(row.key)}</span>
                          {badges[row.key] && <span className="ml-auto flex">{badges[row.key]}</span>}
                        </Link>
                      </li>
                    );
                  }
                  const { section, children } = entry;
                  const Icon = section.icon;
                  const open = children.some((child) => child.key === current);
                  // Closed, the children's counts (the team requests) show on the parent instead.
                  const childBadges = open ? [] : children.filter((child) => badges[child.key]);
                  return (
                    <li key={`section-${section.key}`}>
                      {/* The parent is never the current page: open, the child is (and the parent is only bold). */}
                      <Link
                        href={children[0].href}
                        onNavigate={onNavigate}
                        aria-expanded={open}
                        className="adm-nav-row adm-nav-parent"
                      >
                        <Icon aria-hidden="true" strokeWidth={2} />
                        <span className="truncate">{labels.sections[section.key]}</span>
                        <span className="ml-auto flex items-center gap-1.5">
                          {childBadges.map((child) => (
                            <span key={child.key} className="flex">
                              {badges[child.key]}
                            </span>
                          ))}
                          <ChevronRight aria-hidden="true" strokeWidth={2} className="adm-nav-chevron" />
                        </span>
                      </Link>
                      {open && (
                        <ul className="adm-nav-children">
                          {children.map((child) => (
                            <li key={child.key}>
                              <Link
                                href={child.href}
                                onNavigate={onNavigate}
                                aria-current={child.key === current ? "page" : undefined}
                                className="adm-nav-row adm-nav-child"
                              >
                                <span className="truncate">{allowed.get(child.key)}</span>
                                {badges[child.key] && <span className="ml-auto flex">{badges[child.key]}</span>}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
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
              <span className="block text-[15px] text-adm-muted [overflow-wrap:anywhere]">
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
