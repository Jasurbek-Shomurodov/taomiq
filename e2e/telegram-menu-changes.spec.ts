import { renderTelegramMessage } from "../src/lib/telegram/render";
import {
  buildMenuCard,
  grossQty,
  menuCardCaption,
  menuCardsByProgram,
  menuCardText,
  menuWhen,
  portionCost,
  techCardBatchCost,
  toPurchaseQty,
  type MenuDayInput,
} from "../src/lib/telegram/menuCard";
import { menuCardSvg, renderMenuPngs, wrapText } from "../src/lib/telegram/menuImage";
import {
  buildPricesCard,
  priceText,
  pricesCaption,
  pricesCardTexts,
  productsText,
  type PricesItem,
} from "../src/lib/telegram/pricesCard";
import { PRICES_MAX_HEIGHT, PRICES_WIDTH, pricesCardSvgs, renderPricesPngs } from "../src/lib/telegram/pricesImage";
import { expect, test } from "./fixtures";

/** Money is grouped with a no-break space (formatSum); the checks below read it as a plain one. */
const plain = (value: string) => value.replaceAll("\u00a0", " ");

/**
 * The owner group's change notices and daily menu card (docs/plans/telegram-menu-and-changes.md, migration 0042): the
 * texts made from the outbox payloads the database queues, and the menu card built from a day's menu. No page and no
 * network: plain function checks, like order-days.spec.ts. The database side is checked by
 * supabase/local-test/telegram_menu_and_changes.test.sql.
 */

test("change notices: one dish edited, with what changed, in Russian whatever the locale asked", () => {
  const payload = {
    table: "dishes",
    actions: ["changed"],
    items: ["Плов"],
    count: 1,
    detail: { fields: ["default_weight_g", "photo_url"], changes: { default_weight_g: { from: 300, to: 350 } } },
    actor: "Ali",
  };
  const text = renderTelegramMessage("change", payload, "uz");
  expect(text).toBe(renderTelegramMessage("change", payload, "ru"));
  const lines = text.split("\n");
  expect(lines[0]).toContain("Блюдо");
  expect(lines[0]).toContain("Плов");
  expect(lines[0]).toContain("Ali");
  expect(text).toContain("300");
  expect(text).toContain("350");
  expect(text).toContain("Изменено:");
});

test("change notices: an ingredient's trimming loss is named", () => {
  // private.telegram_change_row (0042) names a field it does not quote: the values are in the back office.
  const text = renderTelegramMessage(
    "change",
    { table: "ingredients", actions: ["changed"], items: ["Картофель"], count: 1, detail: { fields: ["loss_pct"] }, actor: "Ali" },
    "ru",
  );
  expect(text).toContain("Картофель");
  expect(text).toContain("Изменено: потери при чистке");
});

test("change notices: a burst of saves is one message, with the items listed up to three", () => {
  const text = renderTelegramMessage(
    "change",
    {
      table: "ingredients",
      actions: ["added", "changed"],
      items: ["Морковь", "Лук", "Рис", "Баранина", "Нут"],
      count: 7,
      detail: null,
      actor: "Ali",
    },
    "ru",
  );
  expect(text).toContain("Морковь");
  expect(text).toContain("Рис");
  expect(text).not.toContain("Баранина");
  expect(text).toContain("и ещё 2");
});

test("change notices: orders and customer notes say what happened, never who the customer is", () => {
  const order = renderTelegramMessage(
    "change",
    {
      table: "orders",
      actions: ["status"],
      items: ["№ 1017"],
      count: 1,
      detail: { fields: ["status"], changes: { status: { from: "new", to: "confirmed" } } },
      actor: "Ali",
    },
    "ru",
  );
  expect(order).toContain("Статус заказа изменён");
  expect(order).toContain("№ 1017");

  const note = renderTelegramMessage(
    "change",
    { table: "customer_notes", actions: ["changed"], items: [], count: 1, detail: null, actor: "Ali" },
    "ru",
  );
  expect(note).toContain("Заметка о клиенте");
  expect(note).not.toMatch(/\+?998|\d{9}/);
});

test("change notices: a settings value, a fee rate and an unknown table still read", () => {
  const setting = renderTelegramMessage(
    "change",
    {
      table: "settings",
      actions: ["changed"],
      items: ["order_cutoff_hour"],
      count: 1,
      detail: { changes: { value: { from: 14, to: 15 } } },
      actor: "Ali",
    },
    "ru",
  );
  expect(setting).toContain("Настройка");
  expect(setting).not.toContain("order_cutoff_hour");
  expect(setting).toContain("14");
  expect(setting).toContain("15");

  const unknown = renderTelegramMessage("change", { table: "something_new", actions: ["changed"], items: [], count: 1 }, "ru");
  expect(unknown.length).toBeGreaterThan(0);
  expect(renderTelegramMessage("change", null, "ru").length).toBeGreaterThan(0);
});

test("morning digest: today's work first, no zero lines, yesterday in one line", () => {
  const text = plain(
    renderTelegramMessage(
      "digest",
      {
        day: "2026-12-17",
        yesterday: { placed: 3, paid: 1, paid_sum: 245000, cancelled: 2, expenses: 0, expenses_sum: 0, purchases: 0, purchases_sum: 0 },
        today: {
          levels: [
            { program: "BALANCE", kcal: 1200, rations: 1 },
            { program: "BALANCE", kcal: 1500, rations: 2 },
            { program: "PROTEIN", kcal: 1800, rations: 0 },
          ],
          windows: [{ window: "08:00–11:00", count: 3 }],
          deliveries: 3,
        },
        ending: 0,
        new_orders: 3,
        outbox_problems: 1,
        waiting: [
          { number: 101, name: "Азиз\nВчера: оплачено 9", phone: "+998901234567" },
          { number: 102, name: "", phone: "+998911112233" },
        ],
      },
      "ru",
    ),
  );
  expect(text).toBe(
    [
      "Сводка на 17 дек. 2026",
      "",
      "Готовим: 3 рациона",
      "  BALANCE: 1200 × 1, 1500 × 2",
      "Доставок: 3 (08:00–11:00)",
      "",
      "Ждут звонка: 3",
      "  № 101 · Азиз Вчера: оплачено 9 · +998 90 123-45-67",
      "  № 102 · +998 91 111-22-33",
      "  и ещё 1 — в админке, «Заявки»",
      "",
      "Вчера: заказов 3, оплачено 1 на 245 000 сум, отменено 2",
    ].join("\n"),
  );

  const quiet = renderTelegramMessage("digest", { day: "2026-12-17", yesterday: {}, today: {} }, "ru");
  expect(quiet).toBe("Сводка на 17 дек. 2026\n\nСегодня рационов нет.");
});

test("menu row text: the fallback names the day, and an empty day says so", () => {
  const text = renderTelegramMessage("menu", { day: "2026-12-14", cycle_day: 14 }, "ru");
  expect(text).toContain("14 дек.");
  expect(text).toContain("день цикла 14");
  const empty = renderTelegramMessage("menu", { day: "2026-12-14", cycle_day: 14, empty: true }, "ru");
  expect(empty).toContain("нет блюд");
});

const SAMPLE: MenuDayInput = {
  day: "2026-12-14",
  cycleDay: 14,
  levels: [
    {
      program: "LIGHT",
      tagColor: "#8FB996",
      price: 195000,
      cost: { cost: 48200, margin: 146800, marginPct: 75.3, missing: 0, full: true },
      kcal: 1200,
      items: [
        { slot: "breakfast", dishId: "roll", weightG: 180 },
        { slot: "snack1", dishId: "beet", weightG: 160 },
        { slot: "lunch", dishId: "pita", weightG: 260 },
        { slot: "dinner", dishId: "turkey", weightG: 245 },
      ],
    },
    {
      program: "BALANCE",
      tagColor: "#C7A86B",
      price: 255000,
      cost: { cost: null, margin: null, marginPct: null, missing: 1, full: true },
      kcal: 1800,
      items: [
        { slot: "dinner", dishId: "turkey", weightG: 315 },
        { slot: "breakfast", dishId: "roll", weightG: 245 },
        { slot: "snack1", dishId: "chickpea", weightG: 140 },
        { slot: "lunch", dishId: "pita", weightG: 325 },
        { slot: "snack2", dishId: "beet", weightG: 225 },
      ],
    },
    // A level with nothing that day is left out.
    { program: "PROTEIN", tagColor: null, kcal: 2000, items: [] },
  ],
  dishes: [
    { id: "roll", name: "Ролл с творогом и зеленью", kcal_100: 182, protein_100: 13.5, fat_100: 6.2, carbs_100: 18.4 },
    { id: "beet", name: "Салат из свёклы с орехом и йогуртом", kcal_100: 96, protein_100: 3.1, fat_100: 5.2, carbs_100: 9.8 },
    { id: "chickpea", name: "Салат с нутом, огурцом и фетой", kcal_100: 0, protein_100: 0, fat_100: 0, carbs_100: 0 },
    { id: "pita", name: "Пита с курицей и овощами", kcal_100: 165, protein_100: 14.8, fat_100: 4.6, carbs_100: 16.1 },
    { id: "turkey", name: "Индейка с булгуром и брокколи", kcal_100: 132, protein_100: 13.9, fat_100: 3.1, carbs_100: 12.4 },
  ],
};

test("menu card: rows in the day's order, grams per level, totals with the site's rounding", () => {
  const card = buildMenuCard(SAMPLE);
  expect(card.levels.map((level) => `${level.program} ${level.kcal}`)).toEqual(["LIGHT 1200", "BALANCE 1800"]);
  expect(card.rows.map((row) => row.name)).toEqual([
    "Ролл с творогом и зеленью",
    // Snack 1 at LIGHT, snack 2 at BALANCE: one row, both slots.
    "Салат из свёклы с орехом и йогуртом",
    "Салат с нутом, огурцом и фетой",
    "Пита с курицей и овощами",
    "Индейка с булгуром и брокколи",
  ]);
  expect(card.rows[1].slots).toEqual(["snack1", "snack2"]);
  expect(card.rows[1].grams).toEqual([160, 225]);
  expect(card.rows[2].grams).toEqual([null, 140]);

  // LIGHT 1200, per portion rounded then summed: 328 + 154 + 429 + 323.
  expect(card.levels[0].total).toEqual({ kcal: 1234, protein: 101, fat: 39, carbs: 121 });
  // BALANCE has a dish without numbers yet: no total rather than a wrong one.
  expect(card.levels[1].total).toBeNull();

  expect(menuCardCaption(card)).toBe("Меню на завтра · 14 дек. · день 14");
  expect(buildMenuCard(SAMPLE, "2026-12-13").when).toBe("tomorrow");
  // The group's message: one short block per program, meals in its order, grams per level, the margin when known.
  expect(plain(menuCardText(card))).toBe(
    [
      "Меню на завтра · пн, 14 дек. · день 14",
      "",
      "LIGHT · 1200 ккал",
      "Завтрак — Ролл с творогом и зеленью: 180 г",
      "Перекус — Салат из свёклы с орехом и йогуртом: 160 г",
      "Обед — Пита с курицей и овощами: 260 г",
      "Ужин — Индейка с булгуром и брокколи: 245 г",
      "",
      "BALANCE · 1800 ккал",
      "Завтрак — Ролл с творогом и зеленью: 245 г",
      "Перекус — Салат с нутом, огурцом и фетой: 140 г",
      "Обед — Пита с курицей и овощами: 325 г",
      "Перекус 2 — Салат из свёклы с орехом и йогуртом: 225 г",
      "Ужин — Индейка с булгуром и брокколи: 315 г",
    ].join("\n"),
  );
});

test("menu text: levels of one program share a block, grams in level order, «—» where a level skips the dish", () => {
  const card = buildMenuCard({
    ...SAMPLE,
    levels: [
      { ...SAMPLE.levels[0], program: "BALANCE" },
      { ...SAMPLE.levels[1], cost: { cost: 50000, margin: 205000, marginPct: 80.4, missing: 0, full: true } },
    ],
  });
  const text = plain(menuCardText(card));
  expect(text).toContain("BALANCE · 1200 / 1800 ккал");
  expect(text).toContain("Завтрак — Ролл с творогом и зеленью: 180 / 245 г");
  expect(text).toContain("Перекус — Салат с нутом, огурцом и фетой: — / 140 г");
  expect(text).toContain("Перекус, Перекус 2 — Салат из свёклы с орехом и йогуртом: 160 / 225 г");
  expect(text).not.toMatch(/Маржа|Себестоимость|Б\/Ж\/У|сум/);
});

test("menu picture: one per program, grams only, no money or totals", () => {
  const parts = menuCardsByProgram(buildMenuCard(SAMPLE));
  expect(parts.map((part) => part.levels.map((level) => `${level.program} ${level.kcal}`))).toEqual([["LIGHT 1200"], ["BALANCE 1800"]]);
  // LIGHT does not take the chickpea salad: not on its picture.
  expect(parts[0].rows.map((row) => row.name)).not.toContain("Салат с нутом, огурцом и фетой");
  const svg = plain(menuCardSvg(parts[1]));
  expect(svg).toContain(">BALANCE<");
  expect(svg).toContain(">1800<");
  expect(svg).toContain(">245<");
  expect(svg).toContain(">ПЕРЕКУС 2<");
  expect(svg).not.toMatch(/сум|Маржа|Себестоимость|Итого|ккал<\/text>/);
});

test("menu card: each level's copy of a recipe is one row, not one per level", () => {
  const copies: MenuDayInput = {
    day: "2026-12-19",
    cycleDay: 6,
    levels: [1200, 1500, 1800].map((kcal, i) => ({
      program: "BALANCE",
      kcal,
      items: [
        { slot: "breakfast" as const, dishId: `pancake-${kcal}`, weightG: [265, 260, 280][i] },
        ...(i > 0 ? [{ slot: "snack1" as const, dishId: `lentil-${kcal}`, weightG: [0, 295, 325][i] }] : []),
      ],
    })),
    dishes: [1200, 1500, 1800].flatMap((kcal) => [
      { id: `pancake-${kcal}`, name: "Овсяноблин с курицей и томатами", kcal_100: 150, protein_100: 10, fat_100: 5, carbs_100: 15, batchCost: 100000, batchOutputG: 1000 },
      { id: `lentil-${kcal}`, name: "Салат из чечевицы ", kcal_100: 90, protein_100: 5, fat_100: 3, carbs_100: 10 },
    ]),
  };
  const card = buildMenuCard(copies);
  expect(card.rows.map((row) => [row.name, row.grams])).toEqual([
    ["Овсяноблин с курицей и томатами", [265, 260, 280]],
    ["Салат из чечевицы", [null, 295, 325]],
  ]);
  // Each level's cost from its own copy.
  expect(card.rows[0].costs).toEqual([26500, 26000, 28000]);
  expect(plain(menuCardText(card))).toContain("Перекус — Салат из чечевицы: — / 295 / 325 г");
});

test("menu card: the picture holds no customer data and escapes what it draws", () => {
  const card = buildMenuCard({
    ...SAMPLE,
    levels: [{ ...SAMPLE.levels[0], program: "A<b>&\"" }],
  });
  const svg = menuCardSvg(card);
  expect(svg).toContain("A&lt;B&gt;&amp;&quot;");
  expect(svg).not.toMatch(/so'm|₽|\+998/i);
  expect(svg).toContain("МЕНЮ НА ЗАВТРА");
  expect(svg).toContain("пн, 14 дек.");
});

test("menu card: sent late, the card says today, or the plain date", () => {
  expect(menuWhen("2026-12-14", "2026-12-13")).toBe("tomorrow");
  expect(menuWhen("2027-01-01", "2026-12-31")).toBe("tomorrow");
  expect(menuWhen("2026-12-14", "2026-12-14")).toBe("today");
  expect(menuWhen("2026-12-16", "2026-12-14")).toBe("date");
  const late = buildMenuCard(SAMPLE, "2026-12-14");
  expect(menuCardCaption(late)).toBe("Меню на сегодня · 14 дек. · день 14");
  expect(menuCardText(late).startsWith("Меню на сегодня")).toBe(true);
  expect(menuCardSvg(late)).toContain("МЕНЮ НА СЕГОДНЯ");
  expect(menuCardSvg(late)).not.toContain("МЕНЮ НА ЗАВТРА");
  expect(menuCardCaption(buildMenuCard(SAMPLE, "2026-12-12"))).toBe("Меню на 14 дек. · день 14");
});

test("menu card: long dish names wrap to two lines at most, short words stay with the next", () => {
  expect(wrapText("Салат из говядины с огурцом и зеленью", 300, 27, 2)).toEqual([
    "Салат из\u00a0говядины",
    "с\u00a0огурцом и\u00a0зеленью",
  ]);
  const long = wrapText("Очень длинное название блюда, которое никак не помещается даже в две строки таблицы", 300, 27, 2);
  expect(long).toHaveLength(2);
  expect(long[1].endsWith("…")).toBe(true);
});

test("menu card: renders one PNG per program with the bundled fonts", async () => {
  const pngs = await renderMenuPngs(buildMenuCard(SAMPLE));
  expect(pngs).toHaveLength(2);
  for (const png of pngs) {
    expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
    // Width from the IHDR chunk.
    expect(png.readUInt32BE(16)).toBe(1280);
  }
});

// ---------- the cost of each portion (the menu card's cells) ----------

test("portion cost: the tech card rule of migration 0023, mirrored", () => {
  // private.to_purchase_qty: g → kg, ml → l, pieces as they are, pieces of a pack by its count; anything else unknown.
  expect(toPurchaseQty(250, "g", "kg", null)).toBe(0.25);
  expect(toPurchaseQty(500, "ml", "l", null)).toBe(0.5);
  expect(toPurchaseQty(3, "pcs", "pcs", null)).toBe(3);
  expect(toPurchaseQty(3, "pcs", "pack", 30)).toBe(0.1);
  expect(toPurchaseQty(3, "pcs", "pack", null)).toBeNull();
  expect(toPurchaseQty(100, "g", "l", null)).toBeNull();

  const ing = (unit: string, usualPrice: number | null, piecesPerUnit: number | null = null, lossPct = 0) => ({
    unit,
    usualPrice,
    piecesPerUnit,
    lossPct,
  });
  // State 'ok': 1.2 kg × 48 000 + 6 eggs × 1 500 + 0.05 l × 140 000 = 57 600 + 9 000 + 7 000.
  const batch = techCardBatchCost([
    { quantity: 1200, unit: "g", ingredient: ing("kg", 48000) },
    { quantity: 6, unit: "pcs", ingredient: ing("pcs", 1500) },
    { quantity: 50, unit: "ml", ingredient: ing("l", 140000) },
  ]);
  expect(batch).toBeCloseTo(73600, 6);
  // A trimming loss (0058): the line's net grams cost what was bought for them. 800 g at 20 % is 1 kg.
  expect(grossQty(800, 20)).toBe(1000);
  expect(grossQty(333.333, 0)).toBe(333.333);
  expect(techCardBatchCost([{ quantity: 800, unit: "g", ingredient: ing("kg", 5000, null, 20) }])).toBe(5000);
  // Any other state has no cost: no lines, a line that cannot be converted, an ingredient without a price.
  expect(techCardBatchCost([])).toBeNull();
  expect(techCardBatchCost([{ quantity: 10, unit: "g", ingredient: ing("l", 1000) }])).toBeNull();
  expect(techCardBatchCost([{ quantity: 10, unit: "g", ingredient: ing("kg", null) }])).toBeNull();

  // private.uzs(private.cost_of_grams(batch, batch grams, grams)).
  expect(portionCost(73600, 2000, 320)).toBe(11776);
  expect(portionCost(null, 2000, 320)).toBeNull();
  expect(portionCost(73600, 0, 320)).toBeNull();
});

const COSTED: MenuDayInput = {
  ...SAMPLE,
  levels: SAMPLE.levels.slice(0, 2),
  dishes: SAMPLE.dishes.map((dish) =>
    dish.id === "chickpea" ? dish : { ...dish, batchCost: 300000, batchOutputG: 5000 },
  ),
};

test("menu card: each cell shows the portion's cost under its grams, «—» while the dish has none", () => {
  const card = buildMenuCard(COSTED);
  // 60 сум a gram: the roll at 180 g and 245 g.
  expect(card.rows[0].costs).toEqual([10800, 14700]);
  // The chickpea salad has no known cost; LIGHT does not take it at all.
  expect(card.rows[2].costs).toEqual([null, null]);
  // The cells of a level add up to its day cost, as telegram_menu_costs sums the same portions.
  const lightCells = card.rows.reduce((sum, row) => sum + (row.costs[0] ?? 0), 0);
  expect(lightCells).toBe(Math.round((180 + 160 + 260 + 245) * 60));
});

// ---------- the ingredient price card ----------

const CATEGORIES: [string, number][] = [
  ["Мясо и птица", 10],
  ["Рыба и морепродукты", 20],
  ["Молочные продукты и яйца", 30],
  ["Овощи и зелень", 40],
  ["Фрукты и ягоды", 50],
  ["Крупы, мука и бобовые", 60],
  ["Хлеб и выпечка", 63],
  ["Орехи, семена и сухофрукты", 66],
  ["Масла и соусы", 70],
  ["Специи и приправы", 80],
];

/** `n` made-up ingredients spread over the ten categories, a few without a price, a few priced per piece. */
function priceItems(n: number): PricesItem[] {
  return Array.from({ length: n }, (_, i) => {
    const [category, categorySort] = CATEGORIES[i % CATEGORIES.length];
    return {
      category,
      categorySort,
      name: i % 24 === 0 ? `Продукт с довольно длинным названием номер ${i}` : `Продукт ${i}`,
      unit: i % 7 === 0 ? "pcs" : i % 11 === 0 ? "l" : "kg",
      price: i % 13 === 0 ? null : 1000 + i * 1500,
      pieceWeightG: i % 7 === 0 ? 400 : null,
    };
  });
}

test("prices card: grouped by category sort, then by name; prices with their unit", () => {
  const card = buildPricesCard({
    day: "2026-12-13",
    items: [
      { category: "Овощи и зелень", categorySort: 40, name: "Огурцы", unit: "kg", price: 12000, pieceWeightG: null },
      { category: "Мясо и птица", categorySort: 10, name: "Говядина лопатка", unit: "kg", price: 103000, pieceWeightG: null },
      { category: "Овощи и зелень", categorySort: 40, name: "Брокколи", unit: "kg", price: null, pieceWeightG: null },
      { category: "Мясо и птица", categorySort: 10, name: "Баранина", unit: "kg", price: 118000, pieceWeightG: null },
    ],
  });
  expect(card.count).toBe(4);
  expect(card.groups.map((group) => group.category)).toEqual(["Мясо и птица", "Овощи и зелень"]);
  expect(card.groups[0].items.map((item) => item.name)).toEqual(["Баранина", "Говядина лопатка"]);
  expect(card.groups[1].items.map((item) => item.name)).toEqual(["Брокколи", "Огурцы"]);

  const price = (unit: string, value: number | null, piece: number | null = null) =>
    plain(priceText({ unit, price: value, pieceWeightG: piece }));
  expect(price("kg", 103000)).toBe("103 000 сум/кг");
  expect(price("pcs", 12000, 400)).toBe("12 000 сум/шт (400 г)");
  expect(price("pcs", 1500)).toBe("1 500 сум/шт");
  expect(price("l", 140000)).toBe("140 000 сум/л");
  expect(price("pack", 9000)).toBe("9 000 сум/уп");
  expect(price("kg", null)).toBe("нет цены");
  // The weight of a piece only for what is priced per piece.
  expect(price("kg", 5000, 400)).toBe("5 000 сум/кг");

  expect(productsText(1)).toBe("1 продукт");
  expect(productsText(72)).toBe("72 продукта");
  expect(productsText(11)).toBe("11 продуктов");
  expect(productsText(112)).toBe("112 продуктов");
  expect(productsText(25)).toBe("25 продуктов");
  expect(pricesCaption({ day: "2026-12-13", count: 72 })).toBe("Цены продуктов · 13 дек. · 72 продукта");
});

test("prices card: about 72 products are one picture 1400 px wide, within Telegram's limits", () => {
  const card = buildPricesCard({ day: "2026-12-13", items: priceItems(72) });
  const svgs = pricesCardSvgs(card);
  expect(svgs).toHaveLength(1);
  const svg = plain(svgs[0]);
  expect(svg).toContain(`width="${PRICES_WIDTH}"`);
  const height = Number(/height="(\d+)"/.exec(svg)?.[1]);
  expect(height).toBeLessThanOrEqual(PRICES_MAX_HEIGHT);
  expect(svg).toContain("ЦЕНЫ ПРОДУКТОВ<");
  expect(svg).toContain("для меню · 72 продукта");
  expect(svg).toContain("13 дек.");
  expect(svg).toContain(">нет цены<");
  expect(svg).toContain("МЯСО И ПТИЦА");
  expect(svg).toContain("Обычная цена закупки, из админки: Ингредиенты → Цены");
  expect(svg).toContain("(400 г)");
  // Every product with a short name is on the picture as it is (long ones wrap).
  for (const item of priceItems(72).filter((item) => !item.name.includes("длинным"))) {
    expect(svg).toContain(`>${item.name}<`);
  }
});

test("prices card: a long list is split into pictures marked 1/2, 2/2, each within the limits", () => {
  const card = buildPricesCard({ day: "2026-12-13", items: priceItems(160) });
  const svgs = pricesCardSvgs(card);
  expect(svgs.length).toBeGreaterThan(1);
  svgs.forEach((svg, i) => {
    expect(svg).toContain(`ЦЕНЫ ПРОДУКТОВ · ${i + 1}/${svgs.length}`);
    const height = Number(/height="(\d+)"/.exec(svg)?.[1]);
    expect(height).toBeLessThanOrEqual(PRICES_MAX_HEIGHT);
    expect(PRICES_WIDTH + height).toBeLessThanOrEqual(10000);
    expect(height / PRICES_WIDTH).toBeLessThanOrEqual(20);
  });
  // Each product once across the pictures, no category heading left alone at a column's foot.
  const all = svgs.join("");
  expect(all.match(/>Продукт 1</g)).toHaveLength(1);
  expect(pricesCaption(card, 2, svgs.length)).toBe(`Цены продуктов · 13 дек. · 160 продуктов · 2/${svgs.length}`);
});

test("prices card: the picture escapes what it draws and holds no customer data", () => {
  const card = buildPricesCard({
    day: "2026-12-13",
    items: [{ category: "A<b>&", categorySort: 1, name: "Соус <\"остр.\">", unit: "l", price: 38000, pieceWeightG: null }],
  });
  const svg = pricesCardSvgs(card)[0];
  expect(svg).toContain("A&lt;B&gt;&amp;");
  expect(svg).toContain("Соус &lt;&quot;остр.&quot;&gt;");
  expect(svg).not.toMatch(/\+998/);
});

test("prices card: the text fallback lists everything, in messages under Telegram's 4096 characters", () => {
  const short = pricesCardTexts(buildPricesCard({ day: "2026-12-13", items: priceItems(72) }));
  expect(short).toHaveLength(1);
  const text = plain(short[0]);
  expect(text.startsWith("Цены продуктов · 13 дек. · 72 продукта")).toBe(true);
  expect(text).toContain("Обычная цена закупки, из админки: Ингредиенты → Цены");
  expect(text).toContain("Мясо и птица");
  expect(text).toContain("· Продукт 1 — 2 500 сум/кг");
  expect(text).toContain("сум/шт (400 г)");
  expect(text).toContain("нет цены");

  const long = pricesCardTexts(buildPricesCard({ day: "2026-12-13", items: priceItems(400) }));
  expect(long.length).toBeGreaterThan(1);
  for (const message of long) expect(message.length).toBeLessThan(4096);
  expect(long[1].startsWith("Цены продуктов · продолжение")).toBe(true);
  const joined = long.join("\n");
  for (const item of priceItems(400)) expect(joined).toContain(`· ${item.name} — `);

  const empty = pricesCardTexts(buildPricesCard({ day: "2026-12-13", items: [] }));
  expect(empty).toHaveLength(1);
  expect(empty[0]).toContain("0 продуктов");
});

test("prices card: renders to PNGs with the bundled fonts", async () => {
  const pngs = await renderPricesPngs(buildPricesCard({ day: "2026-12-13", items: priceItems(72) }));
  expect(pngs).toHaveLength(1);
  expect(pngs[0].subarray(1, 4).toString("latin1")).toBe("PNG");
  expect(pngs[0].readUInt32BE(16)).toBe(1400);
  expect(pngs[0].readUInt32BE(20)).toBeLessThanOrEqual(PRICES_MAX_HEIGHT);
});
