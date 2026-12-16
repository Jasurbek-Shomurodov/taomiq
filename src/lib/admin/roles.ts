/**
 * Back-office roles, highest first, and what each may do. Not server-only: the sidebar list (shell/nav.ts) and the
 * Team screen's role chooser (a client component) use it too. The database holds the same rules: the role list in
 * staff_role_check (migration 0011), the orders roles in private.can_handle_orders() (0011, used by the orders
 * policies and public.delivery_orders). A new role goes into those, here, and into the dictionaries' `roles` and
 * `team.roleInfo`.
 *
 *   owner   — everything
 *   manager — dishes, the 30-day menu, production, orders and deliveries
 *   admin   — dishes, the 30-day menu and production
 */
export const STAFF_ROLES = ["owner", "manager", "admin"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

/** The roles the owner can give on the Team screen (set_staff_role, 0011). Never owner. The first is the default. */
export const GRANTABLE_ROLES = ["admin", "manager"] as const satisfies readonly StaffRole[];
export type GrantableRole = (typeof GRANTABLE_ROLES)[number];

export function isGrantableRole(value: unknown): value is GrantableRole {
  return typeof value === "string" && (GRANTABLE_ROLES as readonly string[]).includes(value);
}

/** Who works with orders (customers' names, phones and addresses). Same list as private.can_handle_orders(). */
export const ORDERS_ROLES = ["owner", "manager"] as const satisfies readonly StaffRole[];

export function canHandleOrders(role: unknown): boolean {
  return typeof role === "string" && (ORDERS_ROLES as readonly string[]).includes(role);
}

/**
 * Who works with ingredients, market purchases (the manager buys) and the equipment register. Same list as
 * private.can_handle_stock() (migrations 0022, 0025). Admins (kitchen staff) do not: the stock screens show money.
 */
export const STOCK_ROLES = ["owner", "manager"] as const satisfies readonly StaffRole[];

export function canHandleStock(role: unknown): boolean {
  return typeof role === "string" && (STOCK_ROLES as readonly string[]).includes(role);
}

/**
 * The settings key of the owner's switch that lets managers work on calorie levels (docs/plans/calorie-levels.md,
 * slice 2; migration 0046): a JSON boolean, false when missing.
 */
export const LEVELS_MANAGERS_KEY = "levels_managers";

/**
 * Who may add, change, archive, restore and delete calorie levels: the owner, and a manager while the owner's switch is
 * on (never an admin, never prices). Same rule as private.can_edit_levels() (migration 0046).
 */
export function canEditLevels(role: unknown, managersOn: boolean): boolean {
  return role === "owner" || (role === "manager" && managersOn);
}

/**
 * Who edits the length discounts (docs/plans/any-length-orders.md, slice 3): owners and managers ("editable by the
 * manager", the owner, 16 Dec 2026). Same rule as public.save_length_discounts (private.can_handle_orders(), migration
 * 0054), the only way a manager changes them: the durations table itself stays the owner's. Managers see only that card
 * of the owner's prices.
 */
export const LENGTH_DISCOUNT_ROLES = ["owner", "manager"] as const satisfies readonly StaffRole[];

export function canEditLengthDiscounts(role: unknown): boolean {
  return typeof role === "string" && (LENGTH_DISCOUNT_ROLES as readonly string[]).includes(role);
}
