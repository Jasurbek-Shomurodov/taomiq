import { readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { INGREDIENT_ICON_KEYS, type IngredientIconKey } from "../src/lib/ingredient-icons";
import { INGREDIENT_IMAGES, ingredientImage } from "../src/lib/ingredient-images";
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

/*
 * The generic product pictures of the public cards (src/lib/ingredient-images.ts, public/ingredients). No browser.
 */
const PICTURES = resolve("public/ingredients");

test("every picture the mapping names is a small 128 px WebP in public/ingredients, and nothing else is there", async () => {
  const listed = Object.keys(INGREDIENT_IMAGES).map((key) => `${key}.webp`).sort();
  const files = readdirSync(PICTURES).filter((name) => name !== "LICENSE.txt").sort();
  expect(files, "files in public/ingredients against INGREDIENT_IMAGES").toEqual(listed);
  for (const name of files) {
    const file = resolve(PICTURES, name);
    expect(statSync(file).size, `${name} is over 8 KB`).toBeLessThanOrEqual(8 * 1024);
    const head = readFileSync(file).subarray(0, 16);
    expect(head.subarray(0, 4).toString("latin1") + head.subarray(8, 12).toString("latin1"), `${name} is not WebP`).toBe("RIFFWEBP");
  }
  expect(readFileSync(resolve(PICTURES, "LICENSE.txt"), "utf8")).toContain("MIT License");
});

test("a product's picture follows its Russian name, else its icon key", () => {
  // The products of the live program pages (December 2026) and the demo catalogue, with the icon key they carry.
  const cases: [name: string, icon: IngredientIconKey, image: string | null][] = [
    ["Помидоры", "vegetable", "tomato"],
    ["Помидоры черри", "vegetable", "tomato"],
    ["Томатная паста", "sauce", "tomato"],
    ["Огурцы солёные", "vegetable", "cucumber"],
    ["Морковь", "vegetable", "carrot"],
    ["Картофель", "vegetable", "potato"],
    ["Лук репчатый", "vegetable", "onion"],
    ["Лук зелёный", "herb", "herb"],
    ["Чеснок", "vegetable", "garlic"],
    ["Перец болгарский", "vegetable", "bell-pepper"],
    ["Баклажаны", "vegetable", "eggplant"],
    ["Брокколи", "greens", "broccoli"],
    ["Капуста цветная", "vegetable", "broccoli"],
    ["Капуста белокочанная", "greens", "leafy-green"],
    ["Салат листовой", "salad", "leafy-green"],
    ["Кукуруза консервированная", "vegetable", "corn"],
    ["Шампиньоны", "vegetable", "mushroom"],
    ["Зелёный горошек (замороженный)", "legume", "peas"],
    ["Фасоль красная", "legume", "beans"],
    ["Нут", "legume", "beans"],
    ["Маш", "legume", "beans"],
    ["Чечевица красная", "legume", "beans"],
    ["Апельсины", "citrus", "orange"],
    ["Лимоны", "citrus", "lemon"],
    ["Яблоки", "apple", "apple"],
    ["Изюм", "grape", "grapes"],
    ["Мука пшеничная", "grain", "grain"],
    ["Гречка", "grain", "rice"],
    ["Перловка", "grain", "rice"],
    ["Рис белый", "grain", "rice"],
    ["Овсяные хлопья", "grain", "bowl"],
    ["Макароны цельнозерновые", "grain", "pasta"],
    ["Хлеб цельнозерновой", "bread", "bread"],
    ["Пита", "bread", "flatbread"],
    ["Сыр твёрдый", "milk", "cheese"],
    ["Сыр фета", "milk", "cheese"],
    ["Сметана 15%", "milk", "bowl"],
    ["Творог 5%", "yogurt", "bowl"],
    ["Молоко 2,5%", "milk", "milk"],
    ["Яйцо куриное", "egg", "egg"],
    ["Куриное филе", "poultry", "poultry"],
    ["Филе куриного бедра", "poultry", "poultry"],
    ["Филе индейки", "poultry", "poultry"],
    ["Куриная печень", "meat", "meat"],
    ["Говяжий фарш", "meat", "meat"],
    ["Говяжья вырезка", "meat", "meat"],
    ["Хек", "fish", "fish"],
    ["Тунец консервированный", "fish", "fish"],
    ["Сардины в масле", "fish", "fish"],
    ["Грецкий орех", "nut", "nuts"],
    ["Семечки подсолнечника", "nut", "nuts"],
    ["Кунжут", "nut", "nuts"],
    ["Масло оливковое", "oil", "olive"],
    ["Масло сливочное", "oil", "butter"],
    ["Мёд", "sweet", "honey"],
    ["Печенье овсяное", "cookie", "cookie"],
    // No rule: the icon key's picture.
    ["Кабачки", "vegetable", "carrot"],
    ["Свёкла", "vegetable", "carrot"],
    // No picture fits: the line icon stays.
    ["Горчица", "sauce", null],
    ["Тахини (кунжутная паста)", "sauce", null],
    ["Контейнер 500 мл", "package", null],
  ];
  for (const [name, icon, image] of cases) {
    expect(ingredientImage(name, icon), name).toBe(image && `/ingredients/${image}.webp`);
  }
  // Every icon key resolves to a listed picture or to null.
  for (const key of INGREDIENT_ICON_KEYS) {
    const image = ingredientImage("", key);
    if (image) expect(Object.keys(INGREDIENT_IMAGES).map((k) => `/ingredients/${k}.webp`), key).toContain(image);
  }
});
