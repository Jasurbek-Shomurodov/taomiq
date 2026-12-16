import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { formatSum } from "../src/i18n/config";
import { pricePerDay } from "../src/lib/data/types";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * The back office's Promotions tab (docs/plans/promotions.md, slice 1): a tab beside Programs, the list with each
 * promotion's state, percent and terms and its switch, the form (names in three languages, percent, days, lengths,
 * programs) that refuses a bad promotion before sending, the same form in a dialog over the list when it is opened from
 * there (a bottom sheet on a phone; a direct load is the full page), and the new-order form pricing with the promotion
 * that applies today. Runs only in the `account` projects, on admin.localhost against the local Supabase mock, whose "staff-"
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

test("the promotions are cards under state chips that filter them, with New promotion at the chips' right end", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/promotions"));
  const chips = page.getByRole("group", { name: tp.filterAria });
  const chip = (words: string) => chips.getByRole("button", { name: new RegExp(`^${words} \\d+$`) });
  const rows = page.locator("[data-promotion-row]");
  await expect(rows).toHaveCount(7);
  await expect(chip(tp.filterAll)).toHaveAttribute("aria-pressed", "true");
  await expect(chip(tp.filterAll)).toContainText("7");

  await chip(tp.states.running).click();
  await expect(chip(tp.states.running)).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toHaveCount(4);
  await chip(tp.states.ended).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute("data-promotion-row", "ended");
  await chip(tp.filterAll).click();
  await expect(rows).toHaveCount(7);

  // "New promotion" is the toolbar's, not the top bar's.
  await expect(page.locator(".adm-list-toolbar").getByRole("link", { name: tp.add })).toHaveAttribute("href", "/promotions/new");
  await expect(page.locator(".adm-topbar").getByRole("link", { name: tp.add })).toHaveCount(0);
});

test("New promotion opens the form in a dialog over the list, and Escape closes it back to the list", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/promotions"));
  const bar = page.locator(".adm-topbar");
  const rows = page.locator("[data-promotion-row]");
  await expect(rows).toHaveCount(7);

  await page.locator(".adm-list-toolbar").getByRole("link", { name: tp.add }).click();
  const dialog = page.getByRole("dialog", { name: tp.newTitle });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/promotions\/new$/);
  await expect(dialog.locator("[data-promotion-form]")).toHaveCount(1);
  await expect(dialog.locator("input[name=name]")).toHaveValue("");
  await expect(dialog.getByRole("button", { name: ru.common.save })).toBeVisible();
  // The list stays under it, and the form puts nothing in the top bar: no second title, no Save up there.
  await expect(rows).toHaveCount(7);
  await expect(bar.locator("h1")).toHaveCount(1);
  await expect(bar.locator("h1")).not.toHaveText(tp.newTitle);
  await expect(bar.locator("button[form=promotion-form]")).toHaveCount(0);

  await dialog.locator("input[name=name]").fill("Bahor");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page).toHaveURL(/\/promotions$/);
  await expect(rows).toHaveCount(7);

  // Opened again, the form starts empty: what was typed before was dropped with the dialog.
  await page.locator(".adm-list-toolbar").getByRole("link", { name: tp.add }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("input[name=name]")).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page).toHaveURL(/\/promotions$/);
});

test("a promotion's row opens its form in the dialog; the close button, Cancel and the scrim close it", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/promotions"));
  const row = page.locator("[data-promotion-row]").filter({ hasText: "Две недели" });
  const dialog = page.getByRole("dialog", { name: "Две недели" });

  await row.getByRole("link", { name: "Две недели" }).click();
  await expect(page).toHaveURL(new RegExp(`/promotions/${TWO_WEEKS}$`));
  await expect(dialog.locator("input[name=name_ru]")).toHaveValue("Две недели");
  await expect(dialog.locator("input[name=percent]")).toHaveValue("15");
  await dialog.getByRole("button", { name: ru.common.close }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/promotions$/);

  await row.getByRole("link", { name: "Две недели" }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: ru.common.cancel }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/promotions$/);

  // A press on the scrim, outside the dialog (the top left corner on a wide screen, above the sheet on a phone).
  await row.getByRole("link", { name: "Две недели" }).click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/promotions$/);
});

test("saving in the dialog closes it on the list", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/promotions"));
  await page.locator(".adm-list-toolbar").getByRole("link", { name: tp.add }).click();
  const dialog = page.getByRole("dialog", { name: tp.newTitle });
  await expect(dialog.locator("[data-promotion-form]")).toHaveCount(1);
  // Every length and program (none ticked), from today. The mock answers the insert with its rows, as a saved one.
  await dialog.locator("input[name=name]").fill("Bahor");
  await dialog.locator("input[name=name_ru]").fill("Весна");
  await dialog.locator("input[name=name_en]").fill("Spring");
  await dialog.locator("input[name=percent]").fill("12");
  await dialog.getByRole("button", { name: ru.common.save }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page).toHaveURL(/\/promotions$/);
  await expect(page.locator("[data-promotion-row]")).toHaveCount(7);
});

test("a direct load of /promotions/new is the full page, not a dialog", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/promotions/new"));
  await expect(page.locator("[data-promotion-form]")).toHaveCount(1);
  await expect(page.locator(".adm-topbar").getByRole("heading", { level: 1 })).toHaveText(tp.newTitle);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("[data-promotion-row]")).toHaveCount(0);
});

test("the dialog is a bottom sheet on a phone and centred on a wide screen", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/promotions"));
  await page.locator(".adm-list-toolbar").getByRole("link", { name: tp.add }).click();
  const dialog = page.getByRole("dialog", { name: tp.newTitle });
  await expect(dialog.locator("[data-promotion-form]")).toHaveCount(1);
  const viewport = page.viewportSize()!;
  const phone = viewport.width < 640;
  // Polled: the sheet rises (and the dialog fades in) before it rests.
  await expect
    .poll(async () => {
      const box = (await dialog.boundingBox())!;
      return phone
        ? Math.abs(box.y + box.height - viewport.height) <= 1 && box.x === 0 && Math.round(box.width) === viewport.width
        : box.y > 0 && box.y + box.height < viewport.height && Math.abs(box.x + box.width / 2 - viewport.width / 2) <= 1;
    })
    .toBe(true);
  // The form scrolls inside the dialog; Save stays on its bottom edge.
  const save = dialog.getByRole("button", { name: ru.common.save });
  await expect(save).toBeInViewport();
});

test("a new order by hand takes any length, priced with its length discount and the promotion that applies today", async ({
  page,
  adminURL,
}, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/orders/new"));
  const f = ru.orderForm;
  const line = page.locator("[data-order-promotion]");
  const lengthLine = page.locator("[data-order-length-discount]");
  const days = page.locator("input[name=days]");
  const sum = (amount: number) => page.getByText(`${formatSum(amount)} ${ru.common.currency}`, { exact: true });
  // While the page streams in, the form can briefly be in the document twice: wait for the one.
  await expect(days).toHaveCount(1);

  // A week to start with: the level's price as on "Programs and prices", 5 % off for the length, no promotion.
  await expect(days).toHaveValue("7");
  await expect(page.locator("[data-order-level-price]")).toHaveText(`${formatSum(255_000)} ${ru.common.currency}`);
  await expect(lengthLine).toContainText(f.lengthDiscount(ru.programs.range(7, 13)));
  await expect(line).toHaveCount(0);
  await expect(sum(pricePerDay(255_000, -5) * 7)).toBeVisible();

  // The trial's 2 days: its 10 %, never the 20 % of the old setting, the 60 % switched off or the 70 % code; no length
  // discount.
  await days.fill("2");
  await expect(line).toHaveText(f.promotion("Скидка на пробные дни", 10));
  await expect(lengthLine).toHaveCount(0);
  await expect(sum(pricePerDay(255_000, 0, 10) * 2)).toBeVisible();

  // Two weeks from the quick picks: 10 % off for the length, and the two weeks' 15 % on top.
  await page.getByRole("button", { name: f.daysOption(14), exact: true }).click();
  await expect(days).toHaveValue("14");
  await expect(lengthLine).toContainText(f.lengthDiscount(ru.programs.range(14, null)));
  await expect(line).toHaveText(f.promotion("Две недели", 15));
  await expect(sum(pricePerDay(255_000, -10, 15) * 14)).toBeVisible();

  // Any length: 13 days is in the 7-day tier (5 % off), no promotion; + makes it 14.
  await days.fill("13");
  await expect(lengthLine).toContainText(f.lengthDiscount(ru.programs.range(7, 13)));
  await expect(line).toHaveCount(0);
  await expect(sum(pricePerDay(255_000, -5) * 13)).toBeVisible();
  await page.getByRole("button", { name: f.daysMore }).click();
  await expect(days).toHaveValue("14");

  // Outside 1..60: no length, so no discount and no total (the form refuses to send it, as the database would).
  await days.fill("61");
  await expect(page.locator("[data-order-level-price]")).toHaveText(`${formatSum(255_000)} ${ru.common.currency}`);
  await expect(lengthLine).toHaveCount(0);
  await expect(page.locator("[data-order-total-sum]")).toHaveText("—");
});
