import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { formatSum } from "../src/i18n/config";
import { pricePerDay } from "../src/lib/data/types";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * The back office's Promotions tab (docs/plans/promotions.md, slice 1): a tab beside Programs, the list with each
 * promotion's state, percent and terms and its switch, the form (names in three languages, percent, days, lengths,
 * programs) that refuses a bad promotion before sending, and the new-order form pricing with the promotion that applies
 * today. Runs only in the `account` projects, on admin.localhost against the local Supabase mock, whose "staff-"
 * sessions are the owner and read its seven promotions (scripts/e2e-mock-supabase.mjs).
 */
const ru = getAdminDictionary("ru");
const tp = ru.promotions;
const TWO_WEEKS = "e2e00000-0000-4000-8000-0000000000a2";

async function signIn(page: Page, adminURL: (path?: string) => string, title: string, project: string) {
  const session = `staff-${project}-promotions-${title.length}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

test("Promotions is a tab beside Programs and lists every promotion with its state and switch", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/promotions"));
  const bar = page.locator(".adm-topbar");
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText(ru.nav.programs);
  const tabs = bar.getByRole("navigation", { name: ru.nav.programs });
  await expect(tabs.getByRole("link")).toHaveText([ru.nav.programs, ru.nav.promotions]);
  await expect(tabs.getByRole("link", { name: ru.nav.promotions })).toHaveAttribute("aria-current", "page");

  const list = page.getByRole("list", { name: tp.listAria });
  const rows = list.locator("[data-promotion-row]");
  await expect(rows).toHaveCount(7);
  // Running first, then the scheduled, then the switched off, then the ended.
  const states = await rows.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-promotion-row")));
  expect(states.slice(0, 4)).toEqual(["running", "running", "running", "running"]);
  expect(states.slice(4)).toEqual(["scheduled", "off", "ended"]);

  const twoWeeks = rows.filter({ hasText: "Две недели" });
  await expect(twoWeeks).toContainText("−15%");
  await expect(twoWeeks).toContainText(tp.states.running);
  await expect(twoWeeks).toContainText(tp.durationsLine(tp.days(14)));
  await expect(twoWeeks).toContainText(tp.programsLine("BALANCE"));
  await expect(rows.filter({ hasText: "Скидка на пробные дни" })).toContainText(tp.programsLine(tp.allPrograms));
  await expect(rows.filter({ hasText: "Скоро" })).toContainText(tp.states.scheduled);
  await expect(rows.filter({ hasText: "Закончилась" }).first()).toContainText(tp.states.ended);

  // The terms and their markups live here, under the promotions (moved from Programs and prices).
  await expect(page.getByRole("heading", { name: ru.programs.durations, exact: true }).first()).toBeVisible();

  // Each row's switch is named after it and shows whether it is on.
  await expect(page.getByRole("switch", { name: tp.switchAria("Две недели") })).toBeChecked();
  await expect(page.getByRole("switch", { name: tp.switchAria("Выключена") })).not.toBeChecked();

  await twoWeeks.getByRole("link", { name: "Две недели" }).click();
  await expect(page).toHaveURL(new RegExp(`/promotions/${TWO_WEEKS}$`));
});

test("a promotion opens in its form with what it covers", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL(`/promotions/${TWO_WEEKS}`));
  // While the page streams in, the form can briefly be in the document twice: wait for the one.
  await expect(page.locator("[data-promotion-form]")).toHaveCount(1);
  await expect(page.locator(".adm-topbar").getByRole("heading", { level: 1 })).toHaveText("Две недели");
  await expect(page.locator("[data-promotion-form] input[name=name]")).toHaveValue("Ikki hafta");
  await expect(page.locator("[data-promotion-form] input[name=name_ru]")).toHaveValue("Две недели");
  await expect(page.locator("[data-promotion-form] input[name=name_en]")).toHaveValue("Two weeks");
  await expect(page.locator("[data-promotion-form] input[name=percent]")).toHaveValue("15");
  await expect(page.getByRole("checkbox", { name: tp.days(14) })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: tp.days(7) })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "BALANCE" })).toBeChecked();
  await expect(page.getByRole("switch", { name: tp.active })).toBeChecked();
  // Nothing changed yet: nothing to save.
  await expect(page.locator(".adm-topbar").getByRole("button", { name: ru.common.save })).toBeDisabled();
});

test("a new promotion is checked before it is sent", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/promotions/new"));
  await expect(page.locator("[data-promotion-form]")).toHaveCount(1);
  await expect(page.locator(".adm-topbar").getByRole("heading", { level: 1 })).toHaveText(tp.newTitle);
  let posted = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/promotions")) posted += 1;
  });

  await page.locator("[data-promotion-form] input[name=name]").fill("Y");
  await page.locator("[data-promotion-form] input[name=percent]").fill("95");
  await page.locator(".adm-topbar").getByRole("button", { name: ru.common.save }).click();
  const form = page.locator("[data-promotion-form]");
  await expect(form.getByText(tp.problems)).toBeVisible();
  await expect(form.getByText(tp.fieldErrors.tooShort(2))).toBeVisible();
  await expect(form.getByText(tp.fieldErrors.required).first()).toBeVisible();
  await expect(form.getByText(tp.fieldErrors.percent, { exact: true })).toBeVisible();
  expect(posted, "nothing is sent").toBe(0);

  // Fixing a field takes its problem away.
  await page.locator("[data-promotion-form] input[name=percent]").fill("15");
  await expect(form.getByText(tp.fieldErrors.percent, { exact: true })).toHaveCount(0);
});

test("a new order by hand is priced with the promotion that applies today", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/orders/new"));
  const f = ru.orderForm;
  const line = page.locator("[data-order-promotion]");
  const days = page.locator("select[name=days]");
  // While the page streams in, the form can briefly be in the document twice: wait for the one.
  await expect(days).toHaveCount(1);

  // The first length is the trial: its 10 %, never the 20 % of the old setting, the 60 % switched off or the 70 % code.
  await expect(days).toHaveValue("2");
  await expect(days.locator("option", { hasText: f.daysOption(2) })).toHaveText(`${f.daysOption(2)} · −10%`);
  await expect(line).toHaveText(f.promotion("Скидка на пробные дни", 10));
  await expect(page.getByText(`${formatSum(pricePerDay(255_000, 10, 10) * 2)} ${ru.common.currency}`)).toBeVisible();

  await days.selectOption("14");
  await expect(line).toHaveText(f.promotion("Две недели", 15));
  await expect(page.getByText(`${formatSum(pricePerDay(255_000, 5, 15) * 14)} ${ru.common.currency}`)).toBeVisible();

  await days.selectOption("7");
  await expect(line).toHaveCount(0);
  await expect(page.getByText(`${formatSum(pricePerDay(255_000, 10) * 7)} ${ru.common.currency}`)).toBeVisible();
});
