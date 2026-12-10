import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { formatSum, htmlLang } from "../src/i18n/config";
import { formatEntryDay } from "../src/lib/admin/finance/month";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * Food cost in Finance (docs/plans/cost-history.md, slice 3): the month's food cost from the daily record, with partial,
 * unknown and unrecorded days named; re-recording the latest day; the state before the record began; the month's price
 * changes; the Year statement's food cost columns; the live ration cost panel labelled as today's prices. Runs only in
 * the `account` projects, on admin.localhost against the local Supabase mock, whose "staff-" sessions are the owner
 * with a cost record relative to today (scripts/e2e-mock-supabase.mjs, costRecord): it began on the 20th of three
 * months ago; the month before last is complete; last month is partial from the 16th (a level without a cost), its
 * 12th was recorded late and its last day is not recorded yet; this month has nothing recorded.
 */
const t = getAdminDictionary("ru");
const c = t.finance.costRecord;
const n = c.notes;
const r = c.redo;
const sum = (value: number) => `${formatSum(value)} ${t.common.currency}`;
const day = (d: string) => formatEntryDay(d, "ru");
/** A share as the screens print it (figures.tsx pct). */
const percent = (value: number) =>
  new Intl.NumberFormat(htmlLang.ru, { style: "percent", maximumFractionDigits: Math.abs(value) < 10 ? 1 : 0 }).format(
    value / 100,
  );
/** The functions' rounding of a share: one decimal. */
const shareOf = (cost: number, revenue: number) => Math.round((cost * 1000) / revenue) / 10;

/** The months the mock's record is built around, worked out the same way (Tashkent today). */
function months() {
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  const [y, m] = today.split("-").map(Number);
  const start = (offset: number) => new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 10);
  const days = (offset: number) => new Date(Date.UTC(y, m + offset, 0)).getUTCDate();
  return {
    last: { key: start(-1).slice(0, 7), days: days(-1) },
    beforeLast: { key: start(-2).slice(0, 7), days: days(-2) },
    threeAgo: { key: start(-3).slice(0, 7), days: days(-3) },
    beforeRecord: { key: start(-4).slice(0, 7) },
    current: { key: start(0).slice(0, 7), dayOfMonth: Number(today.slice(8, 10)) },
    recordStart: `${start(-3).slice(0, 8)}20`,
  };
}

async function signIn(page: Page, adminURL: (path?: string) => string, prefix = "staff-") {
  const session = `${prefix}${randomUUID()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

/** Only what a person sees: while a page streams in, it can briefly be in the document twice. */
const seen = (page: Page, testId: string) => page.getByTestId(testId).filter({ visible: true });

test("Month shows the record's food cost, says what is partial or unknown, and names the unrecorded days", async ({
  page,
  adminURL,
}) => {
  const { last } = months();
  const L = last.days;
  await signIn(page, adminURL);
  await page.goto(adminURL(`/finance?m=${last.key}`));

  const panel = seen(page, "food-cost");
  await expect(panel.getByRole("heading", { name: c.title })).toBeVisible();
  await expect(panel).toContainText(c.badge);

  // Days 1 … L−1 recorded: 8 rations a day, and 2 more from the 16th whose level has no cost.
  const rations = 8 * (L - 1) + 2 * (L - 16);
  const costed = 8 * (L - 1);
  await expect(seen(page, "food-cost-rations")).toContainText(formatSum(rations));
  await expect(seen(page, "food-cost-rations")).toContainText(c.rationsHint(L - 1, L));
  const total = seen(page, "food-cost-total");
  await expect(total).toContainText(sum(92000 * costed));
  await expect(total).toContainText(c.partialBadge);
  await expect(total).toContainText(c.partialHint(costed, rations));
  // Partial: the share and the difference are not counted, and say why.
  await expect(seen(page, "food-cost-share")).toContainText("—");
  await expect(seen(page, "food-cost-share")).toContainText(c.sharePartial);
  await expect(seen(page, "food-cost-diff")).toContainText("—");
  await expect(seen(page, "food-cost-diff")).toContainText(c.diffPartial(sum(21_000_000)));

  // Per level: the costed one with its margin, the one without a cost as "—" with the reason.
  const levels = seen(page, "food-cost-level");
  await expect(levels).toHaveCount(2);
  await expect(levels.filter({ hasText: "BALANCE 1500" })).toContainText(c.levelUnknown);
  const full = levels.filter({ hasText: "BALANCE 1800" });
  await expect(full).toContainText(sum(92000 * costed));
  await expect(full).toContainText(sum(255000));
  await expect(full).toContainText(sum((255000 - 92000) * costed));

  // Every day without a record and every marked day is named and counted.
  const note = (kind: string) => page.locator(`[data-testid="cost-days-note"][data-kind="${kind}"]`).filter({ visible: true });
  const lastDay = `${last.key}-${String(L).padStart(2, "0")}`;
  await expect(note("not_recorded")).toContainText(n.not_recorded(1, day(lastDay)));
  await expect(note("late")).toContainText(n.late(1, day(`${last.key}-12`)));
  await expect(note("incomplete")).toContainText(n.incomplete(L - 16, t.usage.dayRange(day(`${last.key}-16`), day(`${last.key}-${String(L - 1).padStart(2, "0")}`))));
  await expect(note("before_history")).toHaveCount(0);

  // The live panel says it is today's prices, so it is not read as the month's figure.
  const live = seen(page, "ration-cost-live");
  await expect(live).toContainText(t.rationCost.title);
  await expect(live).toContainText(t.rationCost.liveBadge);
});

test("a whole month before the record began says when the record starts", async ({ page, adminURL }) => {
  const { beforeRecord, threeAgo, recordStart } = months();
  await signIn(page, adminURL);
  await page.goto(adminURL(`/finance?m=${beforeRecord.key}`));
  await expect(seen(page, "food-cost").getByRole("heading", { name: c.startsOn(day(recordStart)) })).toBeVisible();
  await expect(seen(page, "food-cost")).toContainText(c.beforeHistory);

  // The month the record began in: its food cost covers only the recorded days, so the share of revenue and bought
  // minus used (whose revenue and purchases cover every day) are not counted, and say why.
  await page.goto(adminURL(`/finance?m=${threeAgo.key}`));
  const recorded = threeAgo.days - 19;
  await expect(seen(page, "food-cost-total")).toContainText(sum(92000 * 8 * recorded));
  await expect(seen(page, "food-cost-total")).toContainText(c.daysHint(recorded, threeAgo.days));
  await expect(seen(page, "food-cost-total")).not.toContainText(c.fullHint);
  await expect(seen(page, "food-cost-share")).toContainText("—");
  await expect(seen(page, "food-cost-share")).toContainText(c.shareDays(recorded, threeAgo.days));
  await expect(seen(page, "food-cost-diff")).toContainText("—");
  await expect(seen(page, "food-cost-diff")).toContainText(c.diffDays(sum(3_000_000), recorded, threeAgo.days));
  await expect(page.locator('[data-testid="cost-days-note"][data-kind="before_history"]').filter({ visible: true })).toContainText(
    n.before_history(19, t.usage.dayRange(day(`${threeAgo.key}-01`), day(`${threeAgo.key}-19`)), day(recordStart)),
  );
});

test("a fully recorded month shows its share of revenue and bought minus used", async ({ page, adminURL }) => {
  const { beforeLast } = months();
  await signIn(page, adminURL);
  await page.goto(adminURL(`/finance?m=${beforeLast.key}`));
  const cost = 92000 * 8 * beforeLast.days;
  await expect(seen(page, "food-cost-total")).toContainText(sum(cost));
  await expect(seen(page, "food-cost-total")).toContainText(c.fullHint);
  await expect(seen(page, "food-cost-share")).toContainText(percent(shareOf(cost, 30_000_000)));
  await expect(seen(page, "food-cost-share")).toContainText(c.shareHint(sum(30_000_000)));
  await expect(seen(page, "food-cost-diff")).toContainText(c.diffHint(sum(9_500_000), sum(cost)));
  await expect(seen(page, "food-cost-diff")).not.toContainText("—");
  await expect(page.locator('[data-testid="cost-days-note"][data-kind="all"]').filter({ visible: true })).toContainText(
    n.allRecorded(beforeLast.days),
  );
});

test("the running month names today apart from the finished days", async ({ page, adminURL }) => {
  const { current } = months();
  await signIn(page, adminURL);
  await page.goto(adminURL("/finance"));
  await expect(page.locator('[data-testid="cost-days-note"][data-kind="today"]').filter({ visible: true })).toContainText(n.today);
  if (current.dayOfMonth > 1) {
    // Nothing of this month is recorded: the finished days are counted, today is not among them.
    await expect(page.locator('[data-testid="cost-days-note"][data-kind="not_recorded"]').filter({ visible: true })).toContainText(
      n.not_recorded(
        current.dayOfMonth - 1,
        current.dayOfMonth === 2
          ? t.usage.dayRange(day(`${current.key}-01`), day(`${current.key}-01`))
          : t.usage.dayRange(day(`${current.key}-01`), day(`${current.key}-${String(current.dayOfMonth - 1).padStart(2, "0")}`)),
      ),
    );
  }
});

test("re-recording the latest day asks first, names the day and shows the cost before and after", async ({ page, adminURL }) => {
  const { last } = months();
  const latest = `${last.key}-${String(last.days - 1).padStart(2, "0")}`;
  await signIn(page, adminURL);
  await page.goto(adminURL(`/finance?m=${last.key}`));

  const redo = seen(page, "cost-day-redo");
  await expect(redo).toContainText(r.latest(day(latest), sum(736000)));
  await redo.getByRole("button", { name: r.button }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText(r.confirmTitle(day(latest)))).toBeVisible();
  await expect(dialog).toContainText(r.confirmText(sum(736000)));
  await dialog.getByRole("button", { name: r.confirm }).click();

  await expect(seen(page, "cost-day-redo")).toContainText(r.done(day(latest), sum(736000), sum(752000)));
  await expect(page.locator('[data-testid="cost-days-note"][data-kind="redone"]').filter({ visible: true })).toContainText(
    n.redone(1, day(latest)),
  );
});

test("a re-record refused for a closed month says so", async ({ page, adminURL }) => {
  const { last } = months();
  const latest = `${last.key}-${String(last.days - 1).padStart(2, "0")}`;
  await signIn(page, adminURL, "staff-closed-");
  await page.goto(adminURL(`/finance?m=${last.key}`));

  const redo = seen(page, "cost-day-redo");
  await redo.getByRole("button", { name: r.button }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: r.confirm }).click();
  await expect(seen(page, "cost-day-redo")).toContainText(r.errors.monthClosed(day(`${last.key}-${String(last.days).padStart(2, "0")}`)));
  // Nothing was re-recorded.
  await expect(seen(page, "cost-day-redo")).toContainText(r.latest(day(latest), sum(736000)));
});

test("the month's price changes come largest rise first, with the effect on a ration, and link to the ingredient", async ({
  page,
  adminURL,
}) => {
  await signIn(page, adminURL);
  // The mock's price history is dated: November 2026 holds a change of the eggs (+7,1 %) and of the chicken (+4,2 %).
  await page.goto(adminURL("/finance?m=2026-11"));
  const moves = seen(page, "price-move");
  await expect(moves).toHaveCount(2);
  await expect(moves.nth(0)).toContainText("Яйца");
  await expect(moves.nth(0)).toContainText(`${formatSum(1400)} → ${formatSum(1500)}`);
  await expect(moves.nth(0)).toContainText(t.finance.priceMoves.effect(`+${sum(180)}`));
  await expect(moves.nth(1)).toContainText("Куриное филе");
  await expect(moves.nth(1)).toContainText(`${formatSum(48000)} → ${formatSum(50000)}`);
  await expect(moves.nth(1)).toContainText("E2E Manager");
  await expect(moves.nth(1)).toContainText(t.finance.priceMoves.effect(`+${sum(720)}`));

  await moves.nth(1).getByRole("link", { name: "Куриное филе" }).click();
  await expect(page).toHaveURL(/\/ingredients\/e2e00000-0000-4000-8000-000000000001$/);
});

test("a price change across a unit change has no percentage, and an effect that cannot be worked out says so", async ({
  page,
  adminURL,
}) => {
  const pm = t.finance.priceMoves;
  const per = t.ingredients.prices.perUnit;
  const units = t.ingredients.units;
  await signIn(page, adminURL);

  // October 2026: the rice went from 13 100 per kg to 500 per piece (migration 0039). Each price says its unit; no −96 %.
  await page.goto(adminURL("/finance?m=2026-10"));
  const october = seen(page, "price-move");
  await expect(october).toHaveCount(1);
  await expect(october.first()).toContainText(`${formatSum(13100)} ${per(units.kg)} → ${formatSum(500)} ${per(units.pcs)}`);
  await expect(october.first()).toContainText(pm.unitChanged);
  await expect(october.first()).toContainText(pm.effectUnitChanged);
  await expect(october.first()).not.toContainText("%");

  // September 2026: 31 changes per kg, +31 %. The rice is on the menu, but its tech cards are in a unit that does not
  // convert: the effect is unknown, never "not on the menu".
  await page.goto(adminURL("/finance?m=2026-09"));
  const september = seen(page, "price-move");
  await expect(september).toHaveCount(1);
  await expect(september.first()).toContainText(`${formatSum(10000)} → ${formatSum(13100)} ${per(units.kg)}`);
  await expect(september.first()).toContainText(pm.changes(31));
  await expect(september.first()).toContainText(pm.effectUnknown);
  await expect(september.first()).not.toContainText(pm.notOnMenu);
});

test("Year's statement shows each month's food cost and share, with the reason where there is none", async ({
  page,
  adminURL,
}) => {
  const { threeAgo, beforeLast, last, current } = months();
  const y = t.finance.year.food;
  await signIn(page, adminURL);
  await page.goto(adminURL("/finance/year"));

  const row = (key: string) => page.locator(`[data-testid="statement-month"][data-month="${key}"]`).filter({ visible: true });
  const shareCell = (key: string) => row(key).getByTestId("statement-food-share");

  // The month the record began in: its cost covers some days, so no share.
  const recorded = threeAgo.days - 19;
  await expect(row(threeAgo.key)).toContainText(sum(92000 * 8 * recorded));
  await expect(row(threeAgo.key)).toContainText(y.someDays(recorded, threeAgo.days));
  await expect(shareCell(threeAgo.key)).toContainText("—");
  await expect(shareCell(threeAgo.key)).toContainText(y.shareDays);

  // The complete month: its own share.
  const full = 92000 * 8 * beforeLast.days;
  await expect(shareCell(beforeLast.key)).toContainText(percent(shareOf(full, 30_000_000)));
  await expect(shareCell(beforeLast.key)).not.toContainText("—");

  // The partial month.
  const rations = 8 * (last.days - 1) + 2 * (last.days - 16);
  await expect(row(last.key)).toContainText(y.partial(8 * (last.days - 1), rations));
  await expect(shareCell(last.key)).toContainText("—");
  await expect(shareCell(last.key)).toContainText(y.sharePartial);

  // This month: today does not count; the finished days are not recorded (or there are none yet).
  await expect(row(current.key)).toContainText(current.dayOfMonth > 1 ? y.notRecorded : y.notFinished);

  // The window total (the last share cell): over the one fully recorded month only, and it says so.
  const total = page.getByTestId("statement-food-share").filter({ visible: true }).last();
  await expect(total).toContainText(percent(shareOf(full, 30_000_000)));
  await expect(total).toContainText(y.shareMonths(1, 4));
});
