import { getAdminDictionary } from "../src/i18n/admin";
import {
  buildProductionSheet,
  type KitchenOrder,
  type SheetDish,
  type SheetMenuItem,
  type SheetVariant,
} from "../src/lib/admin/kitchen-sheet";
import { SESSION_COOKIE, sessionCookie } from "./account-session";
import { expect, test } from "./fixtures";

/**
 * The kitchen's production sheet and level copies (docs/plans/review-high-fixes.md, slice 4; migration 0050): each
 * recipe has its own row, a level's own copy says whose it is, and only the same recipe (the same dish id) merges.
 * The rules are checked on buildProductionSheet(), then the page on screen and as printed. Runs only in the `account`
 * projects, on admin.localhost against the local Supabase mock (a "-board-…-sheet-" session: SHEET_ORDERS, SHEET_MENU).
 */
const ru = getAdminDictionary("ru");

const VARIANTS: SheetVariant[] = [
  { id: "b1200", programName: "BALANCE", kcal: 1200, order: 0 },
  { id: "b1500", programName: "BALANCE", kcal: 1500, order: 1 },
  { id: "p1200", programName: "PROTEIN", kcal: 1200, order: 2 },
];

const dish = (id: string, name: string, copyOf: string | null = null, level: string | null = null): SheetDish => ({
  id,
  name_uz: name,
  name_ru: name,
  name_en: name,
  active: true,
  verified: true,
  base_dish_id: copyOf,
  level_variant_id: level,
});

/** One firm order for each level named, numbered from 1. */
const orders = (...levels: string[]): KitchenOrder[] =>
  levels.map((variant_id, i) => ({
    number: i + 1,
    variant_id,
    status: "paid",
    day_index: 1,
    days: 7,
    exclusions: "",
    exclusion_tags: [],
  }));

const lunch = (variant_id: string, dish_id: string, weight_g: number): SheetMenuItem => ({ variant_id, slot: "lunch", dish_id, weight_g });

/** The lunch rows as "name | level | weight×portions, …"; "main" is a dish that is not a level copy. */
function lunchRows(orderRows: KitchenOrder[], menu: SheetMenuItem[], dishes: SheetDish[], variants = VARIANTS) {
  const sheet = buildProductionSheet(orderRows, menu, dishes, variants, "ru");
  return sheet.slots.flatMap((slot) =>
    slot.dishes.map(
      (row) =>
        `${row.name} | ${row.level ? row.level.label : "main"} | ${row.lines.map((l) => `${l.weight_g}×${l.portions}`).join(", ")}`,
    ),
  );
}

test("level copies with one name and weight keep a row each, named by level in catalogue order", () => {
  const dishes = [
    // The ids sort against the catalogue, so the order below comes from the levels.
    dish("a-copy", "Плов", "plov", "p1200"),
    dish("b-copy", "Плов", "plov", "b1500"),
    dish("c-copy", "Плов", "plov", "b1200"),
  ];
  const menu = [lunch("p1200", "a-copy", 350), lunch("b1500", "b-copy", 350), lunch("b1200", "c-copy", 350)];
  expect(lunchRows(orders("p1200", "b1500", "b1200", "b1200"), menu, dishes)).toEqual([
    "Плов | BALANCE 1200 | 350×2",
    "Плов | BALANCE 1500 | 350×1",
    "Плов | PROTEIN 1200 | 350×1",
  ]);
});

test("levels cooking one main dish share its row and weights; a copy of it stands after it", () => {
  const dishes = [dish("plov", "Плов"), dish("a-copy", "Плов", "plov", "b1200"), dish("soup", "Борщ")];
  const menu = [
    lunch("b1200", "a-copy", 350),
    lunch("b1500", "plov", 350),
    lunch("p1200", "plov", 350),
    lunch("p1200", "soup", 200),
    lunch("b1500", "soup", 250),
  ];
  expect(lunchRows(orders("b1200", "b1500", "p1200"), menu, dishes)).toEqual([
    "Борщ | main | 200×1, 250×1",
    "Плов | main | 350×2",
    "Плов | BALANCE 1200 | 350×1",
  ]);
});

test("two main dishes with one name and weight do not merge", () => {
  const rows = lunchRows(
    orders("b1200", "b1500"),
    [lunch("b1200", "one", 300), lunch("b1500", "two", 300)],
    [dish("one", "Плов"), dish("two", "Плов")],
  );
  expect(rows).toEqual(["Плов | main | 300×1", "Плов | main | 300×1"]);
});

test("a copy whose level is not in the catalogue is still a copy, with no label", () => {
  const rows = lunchRows(orders("b1200"), [lunch("b1200", "copy", 300)], [dish("copy", "Плов", "plov", "b1200")], []);
  expect(rows).toEqual(["Плов | null | 300×1"]);
});

test("a problem with a level copy carries its level", () => {
  const copy = { ...dish("copy", "Плов", "plov", "b1200"), verified: false };
  const { problems } = buildProductionSheet(orders("b1200"), [lunch("b1200", "copy", 300)], [copy], VARIANTS, "ru");
  expect(problems).toEqual([
    { kind: "dish", dishId: "copy", name: "Плов", level: { label: "BALANCE 1200" }, missing: false, hidden: false, unverified: true },
  ]);
});

test("the sheet names the level of a level's own recipe, on screen and on paper", async ({ page, adminURL }, info) => {
  const session = `staff-board-${info.project.name}-sheet-${Date.now()}`;
  await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionCookie(session), url: adminURL("/") }]);
  await page.goto(adminURL("/kitchen"));

  const rowsOf = (slot: "breakfast" | "lunch") =>
    page
      .locator(".adm-panel")
      .filter({ has: page.getByRole("heading", { name: ru.menu.slots[slot], exact: true }) })
      .locator("tbody.adm-sheet-dish");
  for (const media of ["screen", "print"] as const) {
    await page.emulateMedia({ media });
    // One recipe for everyone: one row group, no level.
    await expect(rowsOf("breakfast"), media).toHaveCount(1);
    await expect(rowsOf("breakfast").locator("th"), media).not.toContainText(/BALANCE|LIGHT/);
    // One name and one weight, three recipes.
    await expect(rowsOf("lunch").locator("th"), media).toHaveText(["Плов", "ПловBALANCE 1800", "ПловBALANCE 2200"]);
    await expect(rowsOf("lunch").locator("td:nth-of-type(2)"), media).toHaveText(["3", "2", "1"]);
    await expect(rowsOf("lunch").getByText("BALANCE 1800"), media).toBeVisible();
  }
});
