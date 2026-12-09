import ru from "../src/i18n/ru";
import { expect, test } from "./fixtures";

/**
 * «Из чего готовим» without data (docs/plans/ingredient-catalogue-program-cards.md, slice 5): runs only in the
 * `account` projects, against the local Supabase mock (scripts/e2e-mock-supabase.mjs), whose one program (BALANCE 1800)
 * has a menu but no tech cards, as production before the cards are written. public.program_ingredients() answers an
 * empty list, so the program page has no ingredient section, no level chip and no empty box; the rest of the page is
 * there. The section with data is checked on the demo build (e2e/program-ingredients.spec.ts).
 */
test("no ingredient list, no section", async ({ page }) => {
  const response = await page.goto("/ru/programs/balance");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "BALANCE" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: ru.durations.title })).toBeVisible();
  await expect(page.getByRole("heading", { name: ru.ingredients.title })).toHaveCount(0);
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.locator("#ingredients")).toHaveCount(0);
});
