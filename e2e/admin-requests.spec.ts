import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { formatDate } from "../src/lib/dates";
import { formatDay } from "../src/lib/admin/orders";
import { addDays, startDateRange } from "../src/lib/order/rules";
import { tashkentToday } from "../src/lib/order/days";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * Site requests apart from the orders (docs/plans/requests-and-save-state.md, slice 2): a request (an order row in
 * status "new") is not an order yet, so it has its own sidebar row with the warm count, its own list (/requests), and
 * the orders list leaves it out everywhere. Runs only in the `account` projects, on admin.localhost against the local
 * Supabase mock: a staff session whose id contains "-orders-" has two requests (5 minutes and 3 hours old) and two
 * orders (awaiting payment, delivering); every other session has none (scripts/e2e-mock-supabase.mjs).
 */
const ru = getAdminDictionary("ru");

const REQUEST_ONE = "e2e00000-0000-4000-8000-000000000301";
const ORDER_THREE = "e2e00000-0000-4000-8000-000000000303";
const ORDER_FOUR = "e2e00000-0000-4000-8000-000000000304";
const ORDER_LATE = "e2e00000-0000-4000-8000-000000000305";

/** `kind`: "" is the owner; "manager-" and "admin-" the other roles. `orders`: the session has the mock's orders. */
async function signIn(page: Page, adminURL: (path?: string) => string, title: string, project: string, { kind = "", orders = true } = {}) {
  const session = `staff-${kind}${project}${orders ? "-orders-" : "-"}requests-${title.length}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

async function sidebarNav(page: Page, isMobile: boolean) {
  if (isMobile) {
    // A tap before the page's scripts run does nothing: tap again until the drawer opens.
    await expect(async () => {
      await page.getByRole("button", { name: ru.shell.openMenu }).click();
      await expect(page.locator(".adm-drawer[data-open]")).toBeVisible({ timeout: 1000 });
    }).toPass();
  }
  return page.locator(isMobile ? ".adm-drawer" : ".adm-rail").getByRole("navigation", { name: ru.shell.mainNav });
}

/** The requests list's rows as shown: the stacked blocks on a phone, the table's rows on a wide window. */
const listRows = (page: Page, isMobile: boolean) =>
  isMobile ? page.locator("main .adm-panel ul > li.adm-row") : page.locator("main .adm-panel table tbody tr");

test("requests: their own sidebar row above Orders carries the warm count of new requests", async ({ page, adminURL, isMobile }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/orders"));
  const nav = await sidebarNav(page, isMobile);
  const sales = nav.getByRole("group", { name: ru.shell.groups.sales });
  const rows = sales.locator(".adm-nav-row");
  // Each row's label is its first line; the count pill after it is not part of the order check.
  const labels = await rows.evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).innerText.split("\n")[0].trim()));
  expect(labels.slice(0, 2)).toEqual([ru.nav.requests, ru.nav.orders]);

  const requests = sales.getByRole("link", { name: new RegExp(`^${ru.nav.requests}`) });
  await expect(requests).toHaveAttribute("href", "/requests");
  const pill = requests.locator(".adm-count");
  await expect(pill).toHaveText(/^2/);
  await expect(pill).toHaveAttribute("title", ru.shell.newOrders(2));
  await expect(pill, "the warm count").toHaveClass(/adm-count-highlight/);
  // The count moved: Orders carries none.
  await expect(sales.getByRole("link", { name: new RegExp(`^${ru.nav.orders}`) }).locator(".adm-count")).toHaveCount(0);

  await requests.click();
  await expect(page).toHaveURL(/\/requests$/);
  const current = await sidebarNav(page, isMobile);
  await expect(current.locator('.adm-nav-row[aria-current="page"]')).toHaveText(new RegExp(`^${ru.nav.requests}`));
});

test("requests: the list shows the site's requests, newest first, each opening its page with a call link beside it", async ({ page, adminURL, isMobile }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/requests"));
  const main = page.locator("main");
  await expect(main.getByRole("searchbox", { name: ru.requests.searchLabel })).toBeVisible();
  await expect(main).toContainText(ru.requests.lead);

  const rows = listRows(page, isMobile);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("E2E Request One");
  await expect(rows.nth(0)).toContainText(ru.requests.age(5));
  await expect(rows.nth(0)).toContainText("instagram");
  await expect(rows.nth(1)).toContainText("E2E Request Two");
  await expect(rows.nth(1)).toContainText(ru.requests.age(180));
  await expect(rows.nth(1)).toContainText(ru.home.direct);
  // Orders are not requests.
  await expect(main).not.toContainText("E2E Order Three");
  await expect(main).not.toContainText("E2E Order Four");

  // The phone is a call link of its own (never inside the row's link). The table has one in the customer cell and one
  // in the phone column, the window's width shows one of them.
  const call = rows.nth(0).locator('a[href="tel:+998900000101"]').filter({ visible: true });
  await expect(call).toBeVisible();
  expect(await call.evaluate((node) => node.parentElement?.closest("a") === null)).toBe(true);
  if (isMobile) {
    const box = (await call.boundingBox())!;
    expect(box.height, "the call button under a finger").toBeGreaterThanOrEqual(43.5);
  }
  // No sideways scroll.
  const sideways = await page.evaluate(() => {
    const scroller = document.querySelector("main")!;
    return Math.max(document.documentElement.scrollWidth - window.innerWidth, scroller.scrollWidth - scroller.clientWidth);
  });
  expect(sideways).toBeLessThanOrEqual(0);

  // A row opens the request's own page: "Request No. …" in the bar and the tab's title, the back arrow to the
  // requests, and Requests the sidebar's current row.
  await rows.nth(0).locator(`a[href="/requests/${REQUEST_ONE}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`/requests/${REQUEST_ONE}$`));
  const bar = page.locator(".adm-topbar");
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText(new RegExp(`^${ru.requests.heading} 1001`));
  await expect(page).toHaveTitle(new RegExp(`${ru.requests.heading} 1001`));
  await expect(bar.getByRole("link", { name: ru.requests.back })).toHaveAttribute("href", "/requests");
  const nav = await sidebarNav(page, isMobile);
  await expect(nav.locator('.adm-nav-row[aria-current="page"]')).toHaveText(new RegExp(`^${ru.nav.requests}`));
});

test("requests: a request and an order each open at their own address", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  // A request opened at the orders' address goes to its own page…
  await page.goto(adminURL(`/orders/${REQUEST_ONE}`));
  await expect(page).toHaveURL(new RegExp(`/requests/${REQUEST_ONE}$`));
  await expect(page.locator(".adm-topbar").getByRole("heading", { level: 1 })).toHaveText(new RegExp(`^${ru.requests.heading} 1001`));
  // …and an order (an accepted request) opened at a request's address goes to the order's page, back to the orders.
  await page.goto(adminURL(`/requests/${ORDER_THREE}`));
  await expect(page).toHaveURL(new RegExp(`/orders/${ORDER_THREE}$`));
  const bar = page.locator(".adm-topbar");
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText(new RegExp(`^${ru.order.heading} 1003`));
  await expect(bar.getByRole("link", { name: ru.order.back })).toHaveAttribute("href", "/orders");
  await expect(page).not.toHaveTitle(new RegExp(ru.requests.detailTitle));
});

test("orders: requests are left out everywhere, and the old requests tab opens the requests", async ({ page, adminURL, isMobile }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/orders"));
  const main = page.locator("main");
  await expect(main).toContainText(ru.requests.ordersLead);
  await expect(main).not.toContainText(ru.orders.lead);
  const tabs = page.getByRole("navigation", { name: ru.orders.statusesAria }).first();
  await expect(tabs.getByRole("link", { name: ru.orders.tabs.new })).toHaveCount(0);
  await expect(tabs.getByRole("link", { name: ru.orders.all }).locator(".adm-count")).toHaveText("2");
  await expect(tabs.getByRole("link", { name: ru.orders.tabs.confirmed }).locator(".adm-count")).toHaveText("1");
  await expect(tabs.getByRole("link", { name: ru.orders.tabs.active }).locator(".adm-count")).toHaveText("1");

  const rows = isMobile ? main.locator(".adm-panel ul > li.adm-row") : main.locator(".adm-panel table tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(main).toContainText("E2E Order Three");
  await expect(main).toContainText("E2E Order Four");
  await expect(main).not.toContainText("E2E Request One");
  await expect(main).not.toContainText("E2E Request Two");

  // A link to the old tab (?status=new) and to ?status=request open the requests, keeping the search.
  await page.goto(adminURL("/orders?status=new"));
  await expect(page).toHaveURL(/\/requests$/);
  await page.goto(adminURL("/orders?status=request&q=E2E"));
  await expect(page).toHaveURL(/\/requests\?q=E2E$/);
  await expect(page.getByRole("searchbox", { name: ru.requests.searchLabel })).toHaveValue("E2E");
});

test("requests: the overview's new-requests tile opens the requests", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  await page.goto(adminURL("/"));
  const tile = page.locator('main a[href="/requests"]').filter({ hasText: ru.home.newOrders });
  await expect(tile).toBeVisible();
  await tile.click();
  await expect(page).toHaveURL(/\/requests$/);
});

test("requests: an empty list says what a request is and where it comes from", async ({ page, adminURL, isMobile }, info) => {
  await signIn(page, adminURL, info.title, info.project.name, { orders: false });
  await page.goto(adminURL("/requests"));
  await expect(page.locator("main .adm-empty")).toContainText(ru.requests.none);
  // No requests waiting: no count on the row.
  const nav = await sidebarNav(page, isMobile);
  await expect(nav.getByRole("link", { name: new RegExp(`^${ru.nav.requests}`) }).locator(".adm-count")).toHaveCount(0);
});

test("requests: managers have the row and the list, the kitchen's admins neither", async ({ page, adminURL, isMobile }, info) => {
  await signIn(page, adminURL, info.title, info.project.name, { kind: "manager-" });
  await page.goto(adminURL("/requests"));
  await expect(listRows(page, isMobile)).toHaveCount(2);
  await page.context().clearCookies();

  await signIn(page, adminURL, `${info.title} admin`, info.project.name, { kind: "admin-" });
  await page.goto(adminURL("/requests"));
  // requireOrdersAccess sends an admin back to the overview.
  await expect(page).toHaveURL(/\/$/);
  const nav = await sidebarNav(page, isMobile);
  await expect(nav.getByRole("link", { name: new RegExp(`^${ru.nav.requests}`) })).toHaveCount(0);
});

test("requests: a request's page and its edit say request, an order's keep the order's words", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, info.project.name);
  const main = page.locator("main");
  const bar = page.locator(".adm-topbar");
  const words = ru.requests.words;

  await page.goto(adminURL(`/requests/${REQUEST_ONE}`));
  await expect(main.getByRole("button", { name: words.order.cancel })).toBeVisible();
  await expect(main).toContainText(words.order.priceFixed);
  // No word on the request's page names an order (the request is not an order until it is accepted).
  await expect(main).not.toContainText(/заказ/i);
  await expect(page.locator(`a[href="/requests/${REQUEST_ONE}/edit"]`).first()).toBeAttached();

  // Its edit, opened at the orders' address, goes to the request's own and says request.
  await page.goto(adminURL(`/orders/${REQUEST_ONE}/edit`));
  await expect(page).toHaveURL(new RegExp(`/requests/${REQUEST_ONE}/edit$`));
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText(words.orderForm.editTitle(1001));
  await expect(bar.getByRole("link", { name: words.orderForm.backToOrder })).toHaveAttribute("href", `/requests/${REQUEST_ONE}`);
  await expect(page).toHaveTitle(new RegExp(ru.requests.editTitle));
  await expect(main).toContainText(words.orderForm.editLead);
  await expect(main).not.toContainText(/заказ/i);

  // An order keeps the order's words, and its edit stays under the orders.
  await page.goto(adminURL(`/orders/${ORDER_THREE}`));
  await expect(main.getByRole("button", { name: ru.order.cancel })).toBeVisible();
  await expect(main).toContainText(ru.order.priceFixed);
  await page.goto(adminURL(`/requests/${ORDER_THREE}/edit`));
  await expect(page).toHaveURL(new RegExp(`/orders/${ORDER_THREE}/edit$`));
  await expect(bar.getByRole("heading", { level: 1 })).toHaveText(ru.orderForm.editTitle(1003));
  await expect(bar.getByRole("link", { name: ru.orderForm.backToOrder })).toHaveAttribute("href", `/orders/${ORDER_THREE}`);
});

/** Opens a confirmation from its button; a tap before the page's scripts run does nothing, so it is pressed again. */
async function openQuestion(page: Page, button: string) {
  const dialog = page.getByRole("alertdialog");
  await expect(async () => {
    await page.locator("main").getByRole("button", { name: button }).click({ timeout: 1000 });
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  return dialog;
}

test("orders: an order paid after its start date asks for a new one, with a day filled in and today allowed", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, `${info.project.name}-late`);
  await page.goto(adminURL(`/orders/${ORDER_LATE}`));
  const words = ru.order.lateStart;
  const suggested = startDateRange(new Date(), 14).earliest;
  const today = tashkentToday();
  const dialog = await openQuestion(page, ru.orders.nextAction.confirmed);
  const field = dialog.getByLabel(words.label);
  await expect(field).toHaveValue(formatDate(suggested, "ru"));
  await expect(dialog).toContainText(words.why(formatDate(addDays(tashkentToday(), -3), "ru")));
  const confirm = dialog.getByRole("button", { name: ru.orders.nextAction.confirmed });
  await expect(confirm, "no payment method yet").toBeDisabled();

  // The whole question is reachable on a phone: nothing sideways, and the popup stays inside the window.
  const box = (await dialog.boundingBox())!;
  const size = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);

  // A day before today goes to today, which is taken.
  await field.fill("01.01.2026");
  await field.blur();
  await expect(field).toHaveValue(formatDate(today, "ru"));
  await dialog.getByRole("radio", { name: ru.finance.methods.cash }).check();
  await confirm.click();
  await expect(dialog).toBeHidden();
  const main = page.locator("main");
  await expect(main).toContainText(words.saved(ru.orders.statuses.paid, formatDay(today, "ru")));
  await expect(main.getByRole("button", { name: ru.orders.nextAction.paid })).toBeVisible();
});

test("orders: a start date typed and confirmed at once is read and shown first, and nothing is sent until the next press", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, `${info.project.name}-late`);
  await page.goto(adminURL(`/orders/${ORDER_LATE}`));
  const today = tashkentToday();
  const later = addDays(today, 5);
  const dialog = await openQuestion(page, ru.orders.nextAction.confirmed);
  const field = dialog.getByLabel(ru.order.lateStart.label);
  const confirm = dialog.getByRole("button", { name: ru.orders.nextAction.confirmed });
  await dialog.getByRole("radio", { name: ru.finance.methods.cash }).check();
  await expect(confirm).toBeEnabled();

  let sent = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes(ORDER_LATE)) sent += 1;
  });
  // A real press at the button's place, as the button is announced as disabled. Held for a moment, so the field's
  // blur lets the button go before the click arrives.
  const press = async () => {
    await confirm.scrollIntoViewIfNeeded();
    const box = (await confirm.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(150);
    await page.mouse.up();
  };

  // Out of range → today; not a date → the day the field held; a good day → that day, in the field's own writing.
  for (const [typed, shown] of [
    ["01.01.2026", today],
    ["abc", today],
    [`${later.slice(8)}.${later.slice(5, 7)}.${later.slice(0, 4)}`, later],
  ]) {
    await field.fill(typed);
    await expect(confirm, `"${typed}" is not read yet`).toBeDisabled();
    await press();
    await expect(field).toHaveValue(formatDate(shown, "ru"));
    await expect(confirm).toBeEnabled();
    await page.waitForTimeout(300);
    await expect(dialog).toBeVisible();
    expect(sent, `nothing sent for "${typed}"`).toBe(0);
  }
  // A click with no press before it (assistive technology) is held too.
  await field.fill("01.01.2026");
  await confirm.evaluate((node) => (node as HTMLElement).click());
  await expect(field).toHaveValue(formatDate(today, "ru"));
  await expect(dialog).toBeVisible();
  expect(sent).toBe(0);

  // A double-click: its second half does not confirm the day its first half brought up.
  await field.fill("01.01.2026");
  const box = (await confirm.boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2, { delay: 60 });
  await expect(field).toHaveValue(formatDate(today, "ru"));
  await expect(confirm).toBeEnabled();
  // Past the quiet time after a dropped press (HELD_PRESS_QUIET_MS in ConfirmDialog.tsx).
  await page.waitForTimeout(800);
  await expect(dialog).toBeVisible();
  expect(sent, "nothing sent by a double-click").toBe(0);

  // The next, deliberate press sends the day shown.
  await press();
  await expect(dialog).toBeHidden();
  await expect(page.locator("main")).toContainText(ru.order.lateStart.saved(ru.orders.statuses.paid, formatDay(today, "ru")));
  expect(sent).toBe(1);
});

test("orders: an order whose start is still ahead is marked paid without a date, and completing asks first", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.title, `${info.project.name}-late`);
  const main = page.locator("main");
  await page.goto(adminURL(`/orders/${ORDER_THREE}`));
  let dialog = await openQuestion(page, ru.orders.nextAction.confirmed);
  await expect(dialog.getByRole("radio")).toHaveCount(3);
  await expect(dialog.getByLabel(ru.order.lateStart.label)).toHaveCount(0);
  await dialog.getByRole("radio", { name: ru.finance.methods.card }).check();
  await dialog.getByRole("button", { name: ru.orders.nextAction.confirmed }).click();
  await expect(main).toContainText(ru.order.statusSet(ru.orders.statuses.paid));

  // One tap does not finish an order: the question can be left, and only its own button completes it.
  await page.goto(adminURL(`/orders/${ORDER_FOUR}`));
  dialog = await openQuestion(page, ru.orders.nextAction.active);
  await expect(dialog).toContainText(ru.order.completeTitle);
  await expect(dialog).toContainText(ru.order.completeText);
  await dialog.getByRole("button", { name: ru.common.cancel }).click();
  await expect(dialog).toBeHidden();
  await expect(main.getByRole("button", { name: ru.orders.nextAction.active })).toBeVisible();
  dialog = await openQuestion(page, ru.orders.nextAction.active);
  await dialog.getByRole("button", { name: ru.orders.nextAction.active }).click();
  await expect(main).toContainText(ru.order.closed);
});
