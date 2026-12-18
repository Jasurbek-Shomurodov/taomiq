// Renders a sample of the owner group's daily menu card (src/lib/telegram/menuImage.ts) to a PNG, so the design can be
// checked without the database or Telegram. The menu is the real one of 19 Dec 2026 (grams as sent that day).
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
const { renderMenuPngs } = await import("../src/lib/telegram/menuImage.ts");

// The menu of 19 Dec 2026 (cycle day 6) as it was in the back office: each calorie level has its own copy of every
// recipe (the kitchen PDF import), so the same dish comes with a different id per level, as in production.
const MEALS = [
  ["breakfast", "Овсяноблин с курицей и томатами"],
  ["snack1", "Салат из чечевицы с овощами и зеленью"],
  ["lunch", "Плов с говядиной"],
  ["snack2", "Лимонный пирог"],
  ["dinner", "Карп с гречкой и капустным салатом"],
];
const PROGRAMS = [
  ["BALANCE", "#C7A86B", [1200, 1500, 1800, 2200, 2500, 3000], [
    [265, 260, 280, 340, 390, 455],
    [null, 295, 325, 380, 415, 450],
    [320, 340, 370, 465, 530, 645],
    [null, null, 50, 60, 65, 80],
    [405, 380, 425, 515, 565, 655],
  ]],
  ["PROTEIN", "#B8704F", [1200, 1500, 1800, 2000, 2500, 3000, 3500], [
    [315, 290, 315, 350, 435, 525, 615],
    [null, 340, 380, 410, 445, 450, 505],
    [330, 325, 365, 420, 535, 660, 760],
    [null, null, 40, 45, 55, 65, 70],
    [545, 430, 485, 525, 640, 745, 820],
  ]],
];
const dishes = [];
const levels = [];
for (const [program, tagColor, kcals, grams] of PROGRAMS) {
  kcals.forEach((kcal, l) => {
    const items = [];
    MEALS.forEach(([slot, name], m) => {
      if (grams[m][l] === null) return;
      const id = `${program}-${kcal}-${slot}`;
      dishes.push({ id, name, kcal_100: 150, protein_100: 10, fat_100: 5, carbs_100: 15 });
      items.push({ slot, dishId: id, weightG: grams[m][l] });
    });
    levels.push({ program, tagColor, kcal, items });
  });
}
const sample = { day: "2026-12-19", cycleDay: 6, levels, dishes };

// Sent the day before, as the daily run does: one picture per program.
const card = buildMenuCard(sample, "2026-12-18");
const pngs = await renderMenuPngs(card);
pngs.forEach((png, i) => {
  const file = pngs.length === 1 ? target : target.replace(/(\.png)?$/, `-${i + 1}.png`);
  writeFileSync(file, png);
  console.log(`Wrote ${file}`);
});
console.log(`Caption: ${menuCardCaption(card)}`);
console.log("");
console.log(menuCardText(card));
