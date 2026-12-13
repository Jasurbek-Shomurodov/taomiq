// Renders a sample of the owner group's daily menu card (src/lib/telegram/menuImage.ts) to a PNG, so the design can be
// checked without the database or Telegram. The menu is made up: day 1 of the dietitian's menu
// (docs/plans/dietitian-menu.md) at the six calorie levels, with made-up grams, nutrition and costs.
// Usage: node scripts/preview-menu-image.mjs <output.png>
// Sends nothing and reads no environment variables. Needs Node 22.18+ (runs the TypeScript renderer directly).
import { writeFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const output = process.argv[2];
if (!output) {
  console.error("Usage: node scripts/preview-menu-image.mjs <output.png>");
  process.exit(1);
}
const target = resolve(output);

// The renderer finds the bundled fonts from the project root, as it does on Vercel.
process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), ".."));

// The app's TypeScript imports omit the ".ts" extension; add it for relative imports.
register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      if (/^\\.{1,2}\\//.test(specifier) && !/\\.[cm]?[jt]s$/.test(specifier)) {
        try { return await next(specifier + ".ts", context); } catch {}
      }
      return next(specifier, context);
    }
  `)}`,
);

const { buildMenuCard, menuCardCaption, menuCardText } = await import("../src/lib/telegram/menuCard.ts");
const { renderMenuPng } = await import("../src/lib/telegram/menuImage.ts");

// Each dish's tech card: the batch's cost (UZS) and cooked weight (g), made up; the meat salad has an ingredient
// without a price yet, so its cost is unknown.
const dish = (id, name, kcal_100, protein_100, fat_100, carbs_100, batchCost, batchOutputG) => ({
  id,
  name,
  kcal_100,
  protein_100,
  fat_100,
  carbs_100,
  batchCost,
  batchOutputG,
});
const dishes = [
  dish("roll", "Ролл с творогом и зеленью", 182, 13.5, 6.2, 18.4, 312000, 5000),
  dish("beet", "Салат из свёклы с орехом и йогуртом", 96, 3.1, 5.2, 9.8, 118500, 4000),
  dish("chickpea", "Салат с нутом, огурцом и фетой", 128, 6.8, 5.4, 13.6, 141600, 4000),
  dish("beef", "Салат из говядины с огурцом и зеленью", 118, 13.2, 6.1, 3.2, null, 3500),
  dish("pita", "Пита с курицей и овощами", 165, 14.8, 4.6, 16.1, 402500, 7000),
  dish("turkey", "Индейка с булгуром и брокколи", 132, 13.9, 3.1, 12.4, 588000, 8000),
];
const byId = new Map(dishes.map((d) => [d.id, d]));

// The slots of docs/plans/dietitian-menu.md: LIGHT takes the light salad as snack 1 and the meat salad as snack 2 (not
// at 1200: four meals); BALANCE the grain salad and the light salad; PROTEIN the grain salad and the meat salad.
// Money: price per day (made up), and the day's cost price as public.telegram_menu_costs works it out from the same
// portions (the unrounded sum, rounded once), unknown while a dish of the day has no cost.
const level = (program, tagColor, kcal, price, items) => {
  let cost = 0;
  let missing = 0;
  for (const [, dishId, grams] of items) {
    const d = byId.get(dishId);
    if (d.batchCost === null) missing++;
    else cost += (d.batchCost * grams) / d.batchOutputG;
  }
  const known = missing === 0 ? Math.round(cost) : null;
  return {
    program,
    tagColor,
    kcal,
    price,
    cost: {
      cost: known,
      margin: known === null ? null : price - known,
      marginPct: known === null ? null : Math.round(((price - known) * 1000) / price) / 10,
      missing,
      full: true,
    },
    items: items.map(([slot, dishId, weightG]) => ({ slot, dishId, weightG })),
  };
};
const sample = {
  day: "2026-12-14",
  cycleDay: 14,
  levels: [
    level("LIGHT", "#8FB996", 1200, 195000, [["breakfast", "roll", 180], ["snack1", "beet", 160], ["lunch", "pita", 260], ["dinner", "turkey", 245]]),
    level("LIGHT", "#8FB996", 1500, 215000, [["breakfast", "roll", 205], ["snack1", "beet", 155], ["lunch", "pita", 275], ["snack2", "beef", 150], ["dinner", "turkey", 260]]),
    level("BALANCE", "#C7A86B", 1800, 255000, [["breakfast", "roll", 245], ["snack1", "chickpea", 140], ["lunch", "pita", 325], ["snack2", "beet", 225], ["dinner", "turkey", 315]]),
    level("BALANCE", "#C7A86B", 2200, 285000, [["breakfast", "roll", 300], ["snack1", "chickpea", 170], ["lunch", "pita", 400], ["snack2", "beet", 275], ["dinner", "turkey", 385]]),
    level("PROTEIN", "#B8704F", 2000, 275000, [["breakfast", "roll", 270], ["snack1", "chickpea", 155], ["lunch", "pita", 365], ["snack2", "beef", 205], ["dinner", "turkey", 350]]),
    level("PROTEIN", "#B8704F", 2500, 315000, [["breakfast", "roll", 340], ["snack1", "chickpea", 195], ["lunch", "pita", 455], ["snack2", "beef", 255], ["dinner", "turkey", 435]]),
  ],
  dishes,
};

// Sent the day before, as the daily run does.
const card = buildMenuCard(sample, "2026-12-13");
writeFileSync(target, await renderMenuPng(card));
console.log(`Wrote ${target}`);
console.log(`Caption: ${menuCardCaption(card)}`);
console.log("");
console.log(menuCardText(card));
