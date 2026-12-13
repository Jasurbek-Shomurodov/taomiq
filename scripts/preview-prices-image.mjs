// Renders a sample of the owner group's ingredient price card (src/lib/telegram/pricesImage.ts) to PNG files, so the
// design can be checked without the database or Telegram. The list is made up: about 72 ingredients in 10 categories
// with plausible Tashkent prices, a few without a price yet.
// Usage: node scripts/preview-prices-image.mjs <output.png> [--long]
//   One picture is written to <output.png>; a list split into several goes to <output>-1.png, <output>-2.png, ...
//   --long doubles the list, to see the split into several pictures.
// Sends nothing and reads no environment variables. Needs Node 22.18+ (runs the TypeScript renderer directly).
import { writeFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const output = process.argv[2];
if (!output) {
  console.error("Usage: node scripts/preview-prices-image.mjs <output.png> [--long]");
  process.exit(1);
}
const target = resolve(output);
const long = process.argv.includes("--long");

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

const { buildPricesCard, pricesCaption, pricesCardTexts } = await import("../src/lib/telegram/pricesCard.ts");
const { renderPricesPngs } = await import("../src/lib/telegram/pricesImage.ts");

// [category, sort, [[name, unit, price | null, piece weight g | null], ...]]
const catalogue = [
  ["Мясо и птица", 10, [
    ["Куриное филе охлаждённое", "kg", 48000],
    ["Куриные бёдра без кости", "kg", 42000],
    ["Говядина вырезка", "kg", 135000],
    ["Говядина лопатка", "kg", 103000],
    ["Индейка филе грудки", "kg", 89000],
    ["Фарш говяжий постный", "kg", 98000],
    ["Баранина мякоть", "kg", 118000],
  ]],
  ["Рыба и морепродукты", 20, [
    ["Лосось филе охлаждённое", "kg", 265000],
    ["Минтай филе", "kg", 56000],
    ["Тунец консервированный в собственном соку", "pcs", 24000, 185],
    ["Креветки очищенные варёно-мороженые", "kg", null],
  ]],
  ["Молочные продукты и яйца", 30, [
    ["Яйцо куриное С0", "pcs", 1500, 60],
    ["Творог 5%", "kg", 38000],
    ["Йогурт греческий без добавок", "kg", 42000],
    ["Молоко 2,5%", "l", 14000],
    ["Сыр фета", "kg", 92000],
    ["Сыр моцарелла", "kg", 110000],
    ["Сметана 15%", "kg", 32000],
    ["Кефир 1%", "l", 13000],
    ["Сливочное масло 82%", "kg", 125000],
    ["Сыр пармезан", "kg", 260000],
  ]],
  ["Овощи и зелень", 40, [
    ["Огурцы", "kg", 12000],
    ["Помидоры", "kg", 15000],
    ["Помидоры черри", "kg", 38000],
    ["Брокколи", "kg", 32000],
    ["Свёкла", "kg", 5000],
    ["Морковь", "kg", 4500],
    ["Лук репчатый", "kg", 4000],
    ["Лук красный", "kg", 9000],
    ["Чеснок", "kg", 30000],
    ["Перец болгарский красный", "kg", 22000],
    ["Кабачки", "kg", 9000],
    ["Капуста белокочанная", "kg", 4000],
    ["Шпинат свежий", "kg", 45000],
    ["Зелень: укроп, петрушка, кинза", "kg", 25000],
    ["Салат айсберг", "pcs", 12000, 400],
    ["Авокадо", "pcs", 9000, 180],
    ["Тыква", "kg", 6000],
  ]],
  ["Фрукты и ягоды", 50, [
    ["Лимон", "kg", 22000],
    ["Яблоки зелёные", "kg", 14000],
    ["Бананы", "kg", 19000],
    ["Черника замороженная", "kg", null],
    ["Гранат", "kg", 18000],
    ["Лайм", "pcs", 4000, 70],
  ]],
  ["Крупы, мука и бобовые", 60, [
    ["Булгур", "kg", 18000],
    ["Гречка ядрица", "kg", 16000],
    ["Рис басмати", "kg", 32000],
    ["Нут сухой", "kg", 17000],
    ["Чечевица красная", "kg", 19000],
    ["Овсяные хлопья", "kg", 14000],
    ["Киноа белая", "kg", 68000],
    ["Мука цельнозерновая", "kg", 11000],
  ]],
  ["Хлеб и выпечка", 63, [
    ["Лаваш тонкий", "pack", 9000],
    ["Пита цельнозерновая", "pcs", 3500, 80],
    ["Хлеб ржаной", "pcs", 6000, 400],
  ]],
  ["Орехи, семена и сухофрукты", 66, [
    ["Грецкий орех очищенный", "kg", 110000],
    ["Миндаль", "kg", 150000],
    ["Семена чиа", "kg", 75000],
    ["Кунжут", "kg", 42000],
    ["Курага", "kg", 60000],
  ]],
  ["Масла и соусы", 70, [
    ["Масло оливковое Extra Virgin", "l", 140000],
    ["Масло подсолнечное", "l", 22000],
    ["Соевый соус", "l", 38000],
    ["Горчица дижонская", "kg", 85000],
    ["Томатная паста", "kg", 28000],
    ["Бальзамический уксус", "l", null],
  ]],
  ["Специи и приправы", 80, [
    ["Соль", "kg", 3000],
    ["Перец чёрный молотый", "kg", 120000],
    ["Паприка сладкая", "kg", 95000],
    ["Зира", "kg", 80000],
    ["Куркума", "kg", 70000],
    ["Орегано сушёный", "kg", 140000],
  ]],
];

const items = catalogue.flatMap(([category, categorySort, rows]) =>
  rows.map(([name, unit, price, pieceWeightG = null]) => ({ category, categorySort, name, unit, price, pieceWeightG })),
);
const list = long
  ? [...items, ...items.map((item) => ({ ...item, name: `${item.name} (второй поставщик)` }))]
  : items;

const card = buildPricesCard({ day: "2026-12-13", items: list });
const pngs = await renderPricesPngs(card);
pngs.forEach((png, i) => {
  const file = pngs.length === 1 ? target : target.replace(/(\.png)?$/i, `-${i + 1}.png`);
  writeFileSync(file, png);
  console.log(`Wrote ${file} (${png.readUInt32BE(16)}×${png.readUInt32BE(20)})`);
  console.log(`Caption: ${pricesCaption(card, i + 1, pngs.length)}`);
});
console.log("");
for (const text of pricesCardTexts(card)) console.log(`--- ${text.length} characters\n${text}`);
