import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import ru from "../src/i18n/ru";
import { nearDays, repeatWindow, servedNear } from "../src/lib/admin/menu-board";
import { cycleChange, cycleDayOn, menuCycleOf, readCycleLength } from "../src/lib/admin/menu-cycle";
import { withCycleDays } from "../src/lib/data/cycle-copy";
import { isCycleDay, MAX_CYCLE_DAYS, nextCycleDay, prevCycleDay, readCycleDays } from "../src/lib/data/types";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * The menu cycle's length (docs/plans/menu-cycle-length.md, migrations 0049 and 0052): settings.cycle_days, 1 to
 * MAX_CYCLE_DAYS days (30; 60 after 0052), 30 by default, set by the owner on Kitchen → Menu. First the rules as plain checks (no page), then the control on
 * admin.localhost against the local Supabase mock (scripts/e2e-mock-supabase.mjs: set_menu_cycle per session; the
 * public site reads a shared cycle that only a session with "-cycle-" in its id changes, so only the desktop project's
 * owner test touches it, and puts it back).
 * Runs only in the `account` projects (Desktop Chrome and Pixel 7).
 */
const m = getAdminDictionary("ru").menu;
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const c = m.cycleLength;

// ---------- the rules ----------

test("a cycle of any length: the day on a date, the days around it and the stored value", () => {
  // 2026-12-01 is day 1; 30 days later the cycle starts again; a 10-day cycle turns over three times as fast.
  expect(cycleDayOn("2026-12-01", "2026-12-01", 30)).toBe(1);
  expect(cycleDayOn("2026-12-30", "2026-12-01", 30)).toBe(30);
  expect(cycleDayOn("2026-12-31", "2026-12-01", 30)).toBe(1);
  expect(cycleDayOn("2026-12-14", "2026-12-01", 10)).toBe(4);
  expect(cycleDayOn("2026-11-30", "2026-12-01", 10)).toBe(10);
  expect(cycleDayOn("2027-01-29", "2026-12-01", 60)).toBe(60);
  expect(cycleDayOn("2026-12-20", "2026-12-01", 1)).toBe(1);

  expect(isCycleDay(10, 10)).toBe(true);
  expect(isCycleDay(11, 10)).toBe(false);
  expect(isCycleDay(0, 10)).toBe(false);
  expect(prevCycleDay(1, 10)).toBe(10);
  expect(nextCycleDay(10, 10)).toBe(1);
  expect(nextCycleDay(1, 1)).toBe(1);

  // What the database may hold: a whole number 1..MAX_CYCLE_DAYS, else the default 30 (private.cycle_days()).
  expect(readCycleDays(10)).toBe(10);
  expect(readCycleDays(MAX_CYCLE_DAYS)).toBe(MAX_CYCLE_DAYS);
  for (const bad of [0, MAX_CYCLE_DAYS + 1, 61, 10.5, "10", null, undefined]) expect(readCycleDays(bad)).toBe(30);
  expect(menuCycleOf([], "2026-12-01")).toEqual({ anchor: "2026-12-01", days: 30 });
  expect(menuCycleOf([{ key: "cycle_days", value: 21 }, { key: "cycle_anchor", value: "2026-12-10" }], "2026-12-01")).toEqual({
    anchor: "2026-12-10",
    days: 21,
  });

  // What the owner may type.
  expect(readCycleLength(" 10 ")).toBe(10);
  expect(readCycleLength(String(MAX_CYCLE_DAYS))).toBe(MAX_CYCLE_DAYS);
  for (const bad of ["0", String(MAX_CYCLE_DAYS + 1), "61", "10.5", "-3", "", "ten", "100"]) expect(readCycleLength(bad)).toBeNull();
});

test("a new length keeps today's day when it fits, else the cycle starts again today (public.set_menu_cycle's rule)", () => {
  const cycle = { anchor: "2026-12-01", days: 30 };
  // 2026-12-07 is day 7 of 30: a 10-day cycle keeps day 7, the anchor stays where day 7 falls today.
  expect(cycleChange("2026-12-07", cycle, 10)).toEqual({
    from: 30,
    to: 10,
    todayBefore: 7,
    todayAfter: 7,
    anchor: "2026-12-01",
    leaving: { first: 11, last: 30 },
    joining: null,
  });
  // 2026-12-14 is day 14: not in a 10-day cycle, so today is day 1 and the cycle starts today.
  expect(cycleChange("2026-12-14", cycle, 10)).toMatchObject({ todayBefore: 14, todayAfter: 1, anchor: "2026-12-14" });
  // Lengthening: days 31..45 join, today keeps day 14.
  expect(cycleChange("2026-12-14", cycle, 45)).toMatchObject({
    todayAfter: 14,
    anchor: "2026-12-01",
    leaving: null,
    joining: { first: 31, last: 45 },
  });
  // The same length changes nothing.
  expect(cycleChange("2026-12-14", cycle, 30)).toMatchObject({ todayAfter: 14, anchor: "2026-12-01", leaving: null, joining: null });
  // From a 10-day cycle started 2026-12-14: on 2026-12-20 it is day 7; 5 days does not hold it, so day 1 again.
  expect(cycleChange("2026-12-20", { anchor: "2026-12-14", days: 10 }, 5)).toMatchObject({
    todayBefore: 7,
    todayAfter: 1,
    anchor: "2026-12-20",
    leaving: { first: 6, last: 10 },
  });
});

test("repeats follow the cycle: 10 days apart, or half a shorter cycle; none counted in 3 days or fewer", () => {
  expect(repeatWindow(30)).toBe(10);
  expect(repeatWindow(60)).toBe(10);
  expect(repeatWindow(20)).toBe(10);
  expect(repeatWindow(10)).toBe(5);
  expect(repeatWindow(7)).toBe(3);
  expect(repeatWindow(4)).toBe(2);
  expect(repeatWindow(3)).toBe(0);
  expect(repeatWindow(1)).toBe(0);

  // In a 10-day cycle, days 1 and 9 are two days apart around the end; 1 and 6 are five apart (allowed).
  expect(servedNear([9], 1, 10)).toBe(true);
  expect(servedNear([6], 1, 10)).toBe(false);
  expect(servedNear([5], 1, 10)).toBe(true);
  expect(nearDays([2, 5, 6, 9, 10], 1, 10)).toEqual([2, 10, 9, 5]);
  // Three days: nothing is ever a repeat.
  expect(servedNear([2], 1, 3)).toBe(false);
  // The default is the 30-day cycle's rule, as before.
  expect(servedNear([28], 5)).toBe(true);
  expect(servedNear([15], 5)).toBe(false);
});

// ---------- the control ----------

async function openMenu(page: Page, adminURL: (path?: string) => string, session: string, path = "/menu?day=3") {
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
  const response = await page.goto(adminURL(path));
  expect(response?.status()).toBe(200);
  // Hydrated (the top bar's Save fills in then), and the streamed board swapped in: one control on the page.
  await expect(page.locator(".adm-topbar").getByRole("button", { name: m.saveDay })).toBeVisible();
}

const dayGrid = (page: Page) => page.getByRole("navigation", { name: m.daysAria }).getByRole("link");
// Visible only: while the page streams, a hidden copy of the segment may still be in the document.
const control = (page: Page) => page.getByTestId("menu-cycle-length").filter({ visible: true });

/** Types a length and confirms the dialog; returns once the grid has that many days. */
async function setLength(page: Page, days: number) {
  const input = control(page).getByRole("spinbutton", { name: c.label });
  await input.fill(String(days));
  await control(page).getByRole("button", { name: c.change }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("heading", { name: c.confirmTitle(days) })).toBeVisible();
  await dialog.getByRole("button", { name: c.confirm }).click();
  await expect(control(page)).toContainText(c.saved(days));
  await expect(dayGrid(page)).toHaveCount(days);
}

test("the owner makes the cycle 10 days: the dialog explains, the grid has 10 days, the site says 'of 10'", async ({ page, adminURL }, info) => {
  // Only the desktop project changes the public site's cycle (the mock keeps one for both projects).
  const site = info.project.name === "account";
  const session = `staff-${info.project.name}-board-${site ? "cycle" : "cyc"}-owner-${Date.now()}`;
  await openMenu(page, adminURL, session);
  await expect(dayGrid(page)).toHaveCount(30);
  await expect(control(page).getByRole("spinbutton", { name: c.label })).toHaveValue("30");

  // A length out of range cannot be sent.
  const input = control(page).getByRole("spinbutton", { name: c.label });
  await input.fill(String(MAX_CYCLE_DAYS + 1));
  await expect(control(page)).toContainText(c.invalid(MAX_CYCLE_DAYS));
  await expect(control(page).getByRole("button", { name: c.change })).toBeDisabled();

  // The dialog names the days that leave the cycle and today's day; Cancel changes nothing.
  await input.fill("10");
  await control(page).getByRole("button", { name: c.change }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(c.shorter(11, 30));
  await expect(dialog).toContainText(c.everywhere);
  // When today leaves the cycle, the dialog says today's kitchen and costs move to day 1; when it stays, it does not.
  const said = await dialog.innerText();
  const keeps = c.todayKeeps(0).split("0")[0];
  expect(said.includes(c.todayCosts)).toBe(!said.includes(keeps));
  await dialog.getByRole("button", { name: c.cancel }).click();
  await expect(dialog).toBeHidden();
  await expect(dayGrid(page)).toHaveCount(30);

  try {
    await setLength(page, 10);
    await expect(page.getByText(m.lead(10))).toBeVisible();

    // A day past the cycle opens day 1; its last day's "next" is day 1.
    await page.goto(adminURL("/menu?day=25"));
    await expect(dayGrid(page).nth(0)).toHaveAttribute("aria-current", "true");
    await page.goto(adminURL("/menu?day=10"));
    await expect(page.getByRole("link", { name: m.nextDay(1), exact: true }).first()).toBeVisible();

    // The program's days: ten rows.
    await page.goto(adminURL("/menu/cycle"));
    await expect(page.locator("[data-testid^=cycle-day-]")).toHaveCount(10);

    if (site) {
      await page.goto("/ru/menu");
      // "День меню N из 10" under the day picker, and the hint that the menu repeats every 10 days.
      const [before, after] = withCycleDays(ru.menu.dayOf, 10, ru.menu.dayForms, "ru").split("{n}");
      await expect(page.getByText(new RegExp(`${escapeRegExp(before)}\\d+${escapeRegExp(after)}`)).first()).toBeVisible();
      await expect(page.getByText(withCycleDays(ru.menu.cycleHint, 10, ru.menu.dayForms, "ru")).first()).toBeVisible();
    }
  } finally {
    // Back to 30 days, so the shared public cycle is as the other tests expect.
    await page.goto(adminURL("/menu?day=1"));
    await expect(page.locator(".adm-topbar").getByRole("button", { name: m.saveDay })).toBeVisible();
    if ((await dayGrid(page).count()) !== 30) await setLength(page, 30);
  }
});

test("a manager sees the cycle's length but cannot change it", async ({ page, adminURL }, info) => {
  await openMenu(page, adminURL, `staff-manager-${info.project.name}-board-cyc-manager-${Date.now()}`);
  await expect(dayGrid(page)).toHaveCount(30);
  await expect(control(page)).toContainText(`${c.label}: ${c.value(30)}`);
  await expect(control(page)).toContainText(c.ownerOnly);
  await expect(control(page).getByRole("spinbutton")).toHaveCount(0);
  await expect(control(page).getByRole("button")).toHaveCount(0);
});
