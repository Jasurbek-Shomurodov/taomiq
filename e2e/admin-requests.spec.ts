import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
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
