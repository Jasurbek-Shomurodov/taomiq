import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { formatSum, groupDigits } from "../src/i18n/config";
import { formatDateTime as orderMoment, formatDay as orderDay } from "../src/lib/admin/orders";
import { moneyDigits } from "../src/app/admin/kit/MoneyInput";
import { formatDate, formatDateTime, formatDay, formatDayNumeric, formatDayRange, formatMonth, parseDayInput } from "../src/lib/dates";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * The back office's forms: one way to write a date, text areas that show their whole text, fields that line up, and
 * what a day of a program really costs beside its price. Runs only in the `account` projects, on admin.localhost
 * against the local Supabase mock, whose "staff-" sessions are the owner (scripts/e2e-mock-supabase.mjs).
 */
const ru = getAdminDictionary("ru");
/** A date field reads like every date: "13 дек. 2026" (the suite signs in with Russian). */
const WRITTEN_DAY = /^\d{1,2} [а-яё]+\.? \d{4}$/;

async function signIn(page: Page, adminURL: (path?: string) => string, title: string, project: string) {
  const session = `staff-${project}-forms-${title.length}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

test("the one date formatter writes a day with dots in every language and reads it back", () => {
  expect(formatDayNumeric("2026-12-13")).toBe("13.12.2026");
  for (const typed of ["13.12.2026", "13/12/2026", "13-12-2026", "13 12 2026", "13.12.26", "13122026"]) {
    expect(parseDayInput(typed), typed).toBe("2026-12-13");
  }
  for (const typed of ["13 dek. 2026", "13 дек. 2026", "13 Dec 2026", "13 December 26", "13 декабря 2026"]) {
    expect(parseDayInput(typed), typed).toBe("2026-12-13");
  }
  expect(parseDayInput("13 iyun 2026")).toBe("2026-06-13");
  for (const typed of ["31.02.2026", "13.13.2026", "tomorrow", "", "13 iyu 2026", "31 fev. 2026"]) {
    expect(parseDayInput(typed), typed).toBeNull();
  }
});

test("every date is written by lib/dates.ts: day, short month, year", () => {
  const written = { uz: "15 dek. 2026", ru: "15 дек. 2026", en: "15 Dec 2026" } as const;
  const weekday = { uz: "Sesh", ru: "вт", en: "Tue" } as const;
  for (const locale of ["ru", "uz", "en"] as const) {
    expect(formatDate("2026-12-15", locale), locale).toBe(written[locale]);
    expect(formatDay("2026-12-15", locale), locale).toBe(`${weekday[locale]}, ${written[locale]}`);
    expect(orderDay("2026-12-15", locale), locale).toBe(formatDay("2026-12-15", locale));
    // 09:05 UTC is 14:05 in Tashkent.
    expect(orderMoment("2026-12-15T09:05:00Z", locale), locale).toBe(`${written[locale]}, 14:05`);
  }
  expect(formatDateTime("2026-12-15T09:05:00Z", "uz")).toBe("15 dek. 2026, 14:05");
  // Late evening UTC is already the next day in Tashkent.
  expect(formatDate("2026-12-13T20:30:00Z", "ru")).toBe("14 дек. 2026");
  expect(formatDate("2026-12-15", "uz", { year: false })).toBe("15 dek.");
  expect(formatDayRange("2026-12-28", "2027-01-03", "uz")).toBe("28 dek. 2026 – 3 yan. 2027");
  expect(formatMonth("2026-12", "ru")).toBe("Декабрь 2026");
});

test("a date field reads like every date, never the browser's own form", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/purchases"));
  const field = page.locator(".adm-date > input[type=text]").first();
  await expect(field).toHaveValue(WRITTEN_DAY);
  // The browser's own date field is there only to open the calendar: nobody sees or tabs to its text.
  const native = page.locator(".adm-date > input[type=date]").first();
  await expect(native).toHaveAttribute("aria-hidden", "true");
  expect(await native.evaluate((node) => getComputedStyle(node).opacity)).toBe("0");
  // No date field on the page is the browser's own, and no date is written with slashes.
  await expect(page.locator("main input[type=date]:not(.adm-date-native)")).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toMatch(/\d{1,2}\/\d{1,2}\/\d{4}/);
});

test("a typed day is read on leaving the field; nonsense goes back to the day it held", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/purchases"));
  const field = page.locator(".adm-date > input[type=text]").first();
  const iso = parseDayInput(await field.inputValue())!;
  const [y, m, d] = iso.split("-");
  const yesterday = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) - 1)).toISOString().slice(0, 10);

  await field.fill(formatDayNumeric(yesterday).replaceAll(".", "/"));
  await field.blur();
  await expect(field).toHaveValue(formatDate(yesterday, "ru"));

  await field.fill("not a day");
  await field.blur();
  await expect(field).toHaveValue(formatDate(yesterday, "ru"));

  // Its own written form is read back too, in any of the languages.
  await field.fill(formatDate(yesterday, "uz"));
  await field.blur();
  await expect(field).toHaveValue(formatDate(yesterday, "ru"));

  // A day the form does not take (a year ahead) moves to the latest allowed one: today.
  await field.fill(`${d}.${m}.${Number(y) + 1}`);
  await field.blur();
  await expect(field).toHaveValue(formatDate(iso, "ru"));
});

test("the new receipt's three top fields start on one line and are equally tall", async ({ page, adminURL, isMobile }, info) => {
  test.skip(isMobile, "on a phone the fields are stacked");
  await signIn(page, adminURL, info.title, info.project.name);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(adminURL("/purchases"));
  const boxes = await Promise.all(
    [
      page.locator(".adm-date > input[type=text]").first(),
      page.locator("select.adm-input").first(),
      page.getByRole("radiogroup", { name: ru.purchases.method }).locator("label").first(),
    ].map(async (control) => {
      // The form streams in: until it is swapped into the page its fields are in the document but not drawn.
      await expect(control).toBeVisible();
      return (await control.boundingBox())!;
    }),
  );
  for (const box of boxes) {
    expect(Math.abs(box.y - boxes[0].y), "same top").toBeLessThanOrEqual(1);
    expect(Math.abs(box.height - boxes[0].height), "same height").toBeLessThanOrEqual(2);
  }
  // The list box is drawn by the page (Safari keeps its own small one otherwise).
  expect(await page.locator("select.adm-input").first().evaluate((node) => getComputedStyle(node).appearance)).toBe("none");
});

test("programs: descriptions show whole, language fields line up, and each level shows its cost and margin", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/programs"));

  // Nothing is cut off inside a text area, and it grows with what is typed.
  const areas = page.locator("textarea.adm-input");
  await expect(areas.first()).toBeVisible();
  const clipped = () => areas.evaluateAll((nodes) => nodes.filter((node) => node.scrollHeight > node.clientHeight + 1).length);
  expect(await clipped()).toBe(0);
  const first = areas.first();
  const before = (await first.boundingBox())!.height;
  await first.fill(Array.from({ length: 12 }, (_, i) => `Строка ${i + 1}`).join("\n"));
  expect((await first.boundingBox())!.height).toBeGreaterThan(before + 100);
  expect(await clipped()).toBe(0);

  // The three language fields of a text share their left edge and width.
  const names = ["tagline_ru", "tagline_uz", "tagline_en"];
  const boxes = await Promise.all(names.map(async (name) => (await page.locator(`[name=${name}]`).first().boundingBox())!));
  for (const box of boxes) {
    expect(Math.abs(box.x - boxes[0].x)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.width - boxes[0].width)).toBeLessThanOrEqual(1);
  }

  // The level's real cost of a day and what is left of its price (the mock: 96 400 of 255 000).
  const cost = page.getByTestId("level-cost").first();
  await expect(cost).toContainText(ru.programs.cost.title);
  await expect(cost).toContainText(`${formatSum(96400)} ${ru.common.currency}`);
  await expect(cost).toContainText(ru.programs.cost.margin);
  await expect(cost).toContainText(`${formatSum(158600)} ${ru.common.currency}`);
  await expect(cost).toContainText(ru.programs.cost.days(28, 30));
});

test("orders: what comes from the site is a request, on its own page, until it is contacted and paid", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/orders"));
  const tabs = page.getByRole("navigation", { name: ru.orders.statusesAria });
  await expect(tabs.getByRole("link", { name: ru.orders.tabs.confirmed })).toBeVisible();
  // Requests are not orders (docs/plans/requests-and-save-state.md, slice 2): no tab of their own here.
  await expect(tabs.getByRole("link", { name: ru.orders.tabs.new })).toHaveCount(0);
  expect(ru.nav.requests).toBe("Заявки");
  expect(ru.orders.statuses.new).toBe("Заявка");
  await expect(page.locator("main")).toContainText(ru.requests.ordersLead);
  await page.goto(adminURL("/requests"));
  await expect(page.locator("main")).toContainText(ru.requests.lead);
});

test("a money field groups its digits as they are typed and keeps the caret after the same digit", async ({ page, adminURL }, info) => {
  expect(groupDigits("23423423423")).toBe("23 423 423 423");
  expect(moneyDigits("23 423,5 сум")).toBe("234235");
  expect(moneyDigits("007")).toBe("7");
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/purchases"));
  const field = page.getByPlaceholder(ru.purchases.amount).first();
  await field.pressSequentially("23423423423");
  await expect(field).toHaveValue(groupDigits("23423423423"));
  // A digit typed in the middle stays where it was typed.
  await field.evaluate((node: HTMLInputElement) => node.setSelectionRange(2, 2));
  await field.press("Backspace");
  await expect(field).toHaveValue(groupDigits("2423423423"));
  expect(await field.evaluate((node: HTMLInputElement) => node.selectionStart)).toBe(1);
  // Letters do not get in.
  await field.pressSequentially("abc");
  await expect(field).toHaveValue(groupDigits("2423423423"));
});
