import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { formatSum } from "../src/i18n/config";
import { PRICE_HISTORY_SHOWN, formatChangeDay } from "../src/lib/admin/ingredients";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * Cost history in the back office (docs/plans/cost-history.md, slices 1 and 2): the ingredient form lists the usual
 * price's changes, the price sheet says when each price last changed and a save there adds a change, and Purchases →
 * Usage marks the part of the period that is still calculated live. Runs only in the `account` projects, on
 * admin.localhost against the local Supabase mock, whose "staff-" sessions are the owner with a small catalogue and
 * price history of their own (scripts/e2e-mock-supabase.mjs).
 */
const t = getAdminDictionary("ru");
const ti = t.ingredients;
const th = ti.history;
const tp = ti.prices;
const kg = ti.units.kg;
const CHICKEN = "e2e00000-0000-4000-8000-000000000001";
const BEEF = "e2e00000-0000-4000-8000-000000000002";
const RICE = "e2e00000-0000-4000-8000-000000000008";

/**
 * A session of its own for each test: the mock keeps the catalogue and the price history per session id, and a random
 * id never meets another test's (a title length and a millisecond could, across specs and workers).
 */
async function signIn(page: Page, adminURL: (path?: string) => string, title: string, project: string) {
  const session = `staff-${project}-${title.length}-${randomUUID()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

/**
 * The price history panel as a person sees it. Right after a load the page can briefly be in the document twice (a
 * hidden copy beside the shown one: the streamed page and the router's copy), so an unscoped test id can match two
 * panels and fail strict mode; only the visible one counts.
 */
const priceHistory = (page: Page) => page.getByTestId("price-history").filter({ visible: true });

test("the ingredient form lists the price's changes, newest first", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/ingredients/${CHICKEN}`));

  const history = priceHistory(page);
  await expect(history.getByRole("heading", { name: th.title })).toBeVisible();
  const rows = history.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  // Newest first: 50 000 → 52 000 by the owner, then 48 000 → 50 000 by the manager, then the opening price.
  await expect(rows.nth(0)).toContainText(`${formatSum(50000)} → ${formatSum(52000)} ${tp.perUnit(kg)}`);
  await expect(rows.nth(0)).toContainText("E2E Owner");
  await expect(rows.nth(0)).toContainText("+4");
  await expect(rows.nth(1)).toContainText(`${formatSum(48000)} → ${formatSum(50000)}`);
  await expect(rows.nth(1)).toContainText("E2E Manager");
  await expect(rows.nth(2)).toContainText(th.opening);
  await expect(rows.nth(2)).toContainText(formatSum(48000));

  // A change by someone without a display name names nobody: "—", never an email.
  await page.goto(adminURL("/ingredients/e2e00000-0000-4000-8000-000000000006"));
  const eggs = priceHistory(page).getByRole("listitem").first();
  await expect(eggs).toContainText(`${formatSum(1400)} → ${formatSum(1500)}`);
  await expect(eggs).toContainText("—");
  await expect(eggs).not.toContainText("@");

  // An ingredient whose price never changed says so.
  await page.goto(adminURL(`/ingredients/${BEEF}`));
  await expect(priceHistory(page)).toContainText(th.empty);
});

test("a long history lists the newest changes, counts the earlier ones without the opening price, and shows a unit change per unit", async ({
  page,
  adminURL,
}, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/ingredients/${RICE}`));

  const history = priceHistory(page);
  const rows = history.getByRole("listitem");
  await expect(rows).toHaveCount(PRICE_HISTORY_SHOWN);
  // The newest row: 13 100 per kg → 500 per piece (migration 0039). Each price has its own unit, and no −96 %.
  await expect(rows.nth(0)).toContainText(`${formatSum(13100)} ${tp.perUnit(kg)} → ${formatSum(500)} ${tp.perUnit(ti.units.pcs)}`);
  await expect(rows.nth(0)).toContainText(th.unitChanged);
  await expect(rows.nth(0)).not.toContainText("%");
  // The row before it is per kg on both sides.
  await expect(rows.nth(1)).toContainText(`${formatSum(13000)} → ${formatSum(13100)} ${tp.perUnit(kg)}`);
  // 33 rows in all: the 30 listed, two earlier changes and the opening price, which is not a change.
  await expect(history.getByTestId("price-history-more")).toHaveText(th.more(2));
});

test("the price sheet says when a price last changed, and a save there is the newest change", async ({
  page,
  adminURL,
}, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/ingredients/prices"));

  const row = (name: string) => page.locator("li").filter({ has: page.getByRole("textbox", { name: tp.fieldLabel(name, kg) }) });
  await expect(row("Куриное филе")).toContainText(tp.lastChanged(formatChangeDay("2026-12-03T07:15:00Z", "ru")));
  // An opening price alone is not a change: no date.
  await expect(row("Морковь").getByTestId("price-changed-at")).toHaveCount(0);

  await page.getByRole("textbox", { name: tp.fieldLabel("Морковь", kg) }).fill("9000");
  const save = page.getByRole("button", { name: new RegExp(`^${tp.save}`) }).filter({ visible: true }).last();
  await save.click();
  await expect(page.getByText(tp.saved(1))).toBeVisible();
  await expect(row("Морковь").getByTestId("price-changed-at")).toBeVisible();

  await page.goto(adminURL("/ingredients/e2e00000-0000-4000-8000-000000000003"));
  const first = priceHistory(page).getByRole("listitem").first();
  await expect(first).toContainText(`${formatSum(8000)} → ${formatSum(9000)}`);
  await expect(first).toContainText("E2E Owner");
});

test("Usage says which days come from the record and which are still calculated live", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/purchases?tab=usage&period=7d"));

  // .filter(visible): while the tab streams in, its content can briefly be in the document twice.
  const recorded = page.getByTestId("usage-recorded").filter({ visible: true }).first();
  await expect(recorded).toBeVisible();
  await expect(recorded).toContainText(t.usage.recordedBadge);
  const live = page.locator('[data-testid="usage-live"][data-reason="not_recorded"]').filter({ visible: true }).first();
  await expect(live).toBeVisible();
  await expect(live).toContainText(t.usage.liveBadge);
  await expect(live).toContainText("день записывается ночью");
  await expect(page.locator('[data-testid="usage-live"][data-reason="before_history"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Куриное филе" }).filter({ visible: true }).first()).toBeVisible();
});
