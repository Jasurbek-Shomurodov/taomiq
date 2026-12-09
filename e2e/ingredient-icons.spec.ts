import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { INGREDIENT_ICON_KEYS } from "../src/lib/ingredient-icons";
import { expect, test } from "./fixtures";

/**
 * The ingredient icon keys live twice: in src/lib/ingredient-icons.ts (what the back office draws and offers) and in the
 * check constraints of migration 0034 (what the database accepts). This keeps them in step: a key added on one side
 * only fails here. No browser.
 */
// The suite runs from the repository root (playwright.config.ts).
const MIGRATION = resolve("supabase/migrations/0034_ingredient_catalogue.sql");

function checkedKeys(sql: string, constraint: string): string[] {
  const match = sql.match(new RegExp(`constraint ${constraint} check \\(\\s*(?:icon is null or )?icon in \\(([^)]*)\\)`, "i"));
  if (!match) throw new Error(`no ${constraint} check in migration 0034`);
  return Array.from(match[1].matchAll(/'([a-z_]+)'/g), (m) => m[1]);
}

test("the database accepts exactly the icon keys the back office offers", () => {
  const sql = readFileSync(MIGRATION, "utf8");
  for (const constraint of ["ingredient_categories_icon_key", "ingredients_icon_key"]) {
    expect(checkedKeys(sql, constraint), constraint).toEqual([...INGREDIENT_ICON_KEYS]);
  }
});
