import type { Page } from "@playwright/test";
import { getAdminDictionary } from "../src/i18n/admin";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * The Noor test sender (docs/plans/noor-delivery.md, slice 1a) in the e2e build, where NOOR_API_TOKEN and
 * NOOR_API_BASE are forced empty (scripts/e2e-server.mjs): the page says Noor is not connected and offers no control
 * that could reach Noor. Owners and managers open it from the delivery sheet; an admin is sent back to the overview.
 * Runs only in the `account` projects, on admin.localhost against the local Supabase mock.
 */
const ru = getAdminDictionary("ru");
const n = ru.noor;

/** `kind`: "" is the owner; "manager-" and "admin-" the other roles (scripts/e2e-mock-supabase.mjs). */
async function signIn(page: Page, adminURL: (path?: string) => string, project: string, kind = "") {
  const session = `staff-${kind}noor-${project}-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
}

test("noor: without a token the page says Noor is not connected and shows no controls", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.project.name);
  await page.goto(adminURL("/deliveries/noor"));
  await expect(page).toHaveTitle(new RegExp(n.title));
  const main = page.locator("main");
  await expect(main.getByRole("heading", { name: n.connection })).toBeVisible();
  await expect(main.getByText(n.notConnectedText)).toBeVisible();
  await expect(main.getByText(n.notConnected).first()).toBeVisible();
  // Nothing that could price, send or cancel.
  await expect(page.getByRole("button", { name: n.getPrice })).toHaveCount(0);
  await expect(page.getByRole("button", { name: n.send })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: n.pickup })).toHaveCount(0);
  // The back arrow goes to the delivery sheet.
  await expect(page.locator(`a.adm-btn-icon[aria-label="${n.back}"]`)).toHaveAttribute("href", "/deliveries");
});

test("noor: the delivery sheet links to it, and a manager may open it", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.project.name, "manager-");
  await page.goto(adminURL("/deliveries"));
  const link = page.getByRole("link", { name: n.open, exact: true });
  await expect(link).toHaveAttribute("href", "/deliveries/noor");
  await link.click();
  await expect(page).toHaveURL(/\/deliveries\/noor$/);
  await expect(page.locator("main").getByText(n.notConnectedText)).toBeVisible();
});

test("noor: an admin is sent back to the overview", async ({ page, adminURL }, info) => {
  await signIn(page, adminURL, info.project.name, "admin-");
  await page.goto(adminURL("/deliveries/noor"));
  await expect(page).toHaveURL(adminURL("/"));
});
