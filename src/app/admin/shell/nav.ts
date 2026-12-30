import {
  BadgePercent,
  CalendarDays,
  Carrot,
  ChartNoAxesCombined,
  ChefHat,
  ClipboardList,
  Contact,
  CookingPot,
  History,
  Inbox,
  LayoutDashboard,
  Scale,
  Settings,
  ShoppingBag,
  ShoppingBasket,
  Tags,
  Truck,
  Users,
  UtensilsCrossed,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import { ORDERS_ROLES, STAFF_ROLES, STOCK_ROLES, type StaffRole } from "@/lib/admin/roles";

/** Sidebar groups, in display order. The overview group has no heading. */
export const NAV_GROUPS = ["overview", "sales", "kitchen", "business"] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

const OWNER = ["owner"] as const;

/**
 * Sidebar rows. `key` is also the label key in the admin dictionary's `nav`; `roles` are the roles that see the row.
 * Hiding a row is only the menu: each page checks the role itself (requireOwner / requireOrdersAccess) and RLS too.
 */
export const NAV = [
  { key: "overview", href: "/", icon: LayoutDashboard, group: "overview", roles: STAFF_ROLES },
  // Requests left on the site (orders in status "new"), apart from the orders: the call centre calls and accepts them
  // once paid (docs/plans/requests-and-save-state.md, slice 2). Same people as the orders: the rows hold personal data.
  { key: "requests", href: "/requests", icon: Inbox, group: "sales", roles: ORDERS_ROLES },
  { key: "orders", href: "/orders", icon: ShoppingBag, group: "sales", roles: ORDERS_ROLES },
  { key: "deliveries", href: "/deliveries", icon: Truck, group: "sales", roles: ORDERS_ROLES },
  { key: "customers", href: "/customers", icon: Contact, group: "sales", roles: ORDERS_ROLES },
  { key: "production", href: "/kitchen", icon: ChefHat, group: "kitchen", roles: STAFF_ROLES },
  { key: "menu", href: "/menu", icon: CalendarDays, group: "kitchen", roles: STAFF_ROLES },
  { key: "dishes", href: "/dishes", icon: UtensilsCrossed, group: "kitchen", roles: STAFF_ROLES },
  // Cooks read the recipes (no money); owners and managers edit them and see the cost.
  { key: "techCards", href: "/tech-cards", icon: ClipboardList, group: "kitchen", roles: STAFF_ROLES },
  // Dishes whose typed nutrition is not their tech card's (docs/plans/review-high-fixes.md, slice 8): the owner only.
  { key: "nutritionCheck", href: "/nutrition-check", icon: Scale, group: "kitchen", roles: OWNER },
  { key: "ingredients", href: "/ingredients", icon: Carrot, group: "kitchen", roles: STOCK_ROLES },
  { key: "purchases", href: "/purchases", icon: ShoppingBasket, group: "kitchen", roles: STOCK_ROLES },
  { key: "equipment", href: "/equipment", icon: CookingPot, group: "kitchen", roles: STOCK_ROLES },
  { key: "programs", href: "/programs", icon: Tags, group: "business", roles: OWNER },
  // docs/plans/promotions.md: percent-off promotions, a tab beside the programs.
  { key: "promotions", href: "/promotions", icon: BadgePercent, group: "business", roles: OWNER },
  { key: "finance", href: "/finance", icon: Wallet, group: "business", roles: OWNER },
  { key: "reports", href: "/reports", icon: ChartNoAxesCombined, group: "business", roles: OWNER },
  { key: "settings", href: "/settings", icon: Settings, group: "business", roles: OWNER },
  { key: "team", href: "/team", icon: Users, group: "business", roles: OWNER },
  { key: "audit", href: "/audit", icon: History, group: "business", roles: OWNER },
] as const satisfies readonly {
  key: string;
  href: string;
  icon: LucideIcon;
  group: NavGroup;
  roles: readonly StaffRole[];
}[];

export type NavKey = (typeof NAV)[number]["key"];

/**
 * Sections: a few neighbouring rows (the children, in NAV order and next to each other in NAV) that the sidebar shows
 * as one row and the top bar as tabs (docs/plans/admin-ux-pass.md, slice 6). The sidebar row carries the section's
 * icon and label, links to the first child the role may open and is the current row while any child is the current
 * page; on a child's list page the bar's title is the section label and the children the role may open are tabs
 * beside it. `key` is also the section's label key in the admin dictionary's `nav`. Only the menu reads this: role
 * checks and count pills keep using the rows in NAV. Flat rows again = delete the section here.
 */
export const NAV_SECTIONS = [
  { key: "dishes", icon: UtensilsCrossed, children: ["dishes", "techCards", "nutritionCheck"] },
  { key: "programs", icon: Tags, children: ["programs", "promotions"] },
  { key: "stock", icon: Warehouse, children: ["ingredients", "purchases", "equipment"] },
  { key: "settings", icon: Settings, children: ["settings", "team", "audit"] },
] as const satisfies readonly { key: string; icon: LucideIcon; children: readonly NavKey[] }[];

export type NavRow = (typeof NAV)[number];
export type NavSection = (typeof NAV_SECTIONS)[number];
export type NavSectionKey = NavSection["key"];

/** The section a row belongs to, if any. */
export function navSectionOf(key: NavKey): NavSection | null {
  return NAV_SECTIONS.find((section) => (section.children as readonly NavKey[]).includes(key)) ?? null;
}

/**
 * A row's section as this person sees it: the section and those of its children they may open, in NAV order. Null
 * for a row outside any section, and for a section with one allowed child, which is just that child's own row and
 * title (no tabs).
 */
export function sectionViewOf(key: NavKey, allowed: (key: NavKey) => boolean): { section: NavSection; children: NavRow[] } | null {
  const section = navSectionOf(key);
  if (!section) return null;
  const children = NAV.filter((row) => (section.children as readonly NavKey[]).includes(row.key) && allowed(row.key));
  return children.length > 1 ? { section, children } : null;
}

/**
 * The rows this role sees, in sidebar order. `extra`: rows this person sees beyond their role, by an owner's switch
 * (Programs for a manager while managers may work on calorie levels; docs/plans/calorie-levels.md, slice 2).
 */
export function navFor(role: StaffRole, extra: readonly NavKey[] = []) {
  return NAV.filter((item) => (item.roles as readonly StaffRole[]).includes(role) || extra.includes(item.key));
}

/** A sidebar row as the server layout hands it to the shell: allowed for this role, labelled in their language. */
export type NavItemView = { key: NavKey; label: string };

/**
 * The panel path without the /admin prefix. On the admin host the proxy rewrites /x to /admin/x, so the server
 * render may see either form; the browser always shows /x.
 */
export function panelPath(pathname: string | null): string {
  const path = (pathname ?? "/").replace(/^\/admin(?=\/|$)/, "");
  return path === "" ? "/" : path;
}

/** The nav row a path belongs to: `/` only exactly, every other row by prefix (/dishes/123 → dishes). */
export function activeNavKey(pathname: string | null): NavKey | null {
  const path = panelPath(pathname);
  if (path === "/") return "overview";
  const item = NAV.find((entry) => entry.href !== "/" && (path === entry.href || path.startsWith(`${entry.href}/`)));
  return item?.key ?? null;
}

/** Whether the path is a nav row's own list page (/ingredients), not a page under it (/ingredients/123). */
export function isNavListPath(pathname: string | null): boolean {
  const path = panelPath(pathname);
  return NAV.some((entry) => entry.href === path);
}
