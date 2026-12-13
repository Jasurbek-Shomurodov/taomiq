import { renderTelegramMessage } from "../src/lib/telegram/render";
import { buildMenuCard, menuCardCaption, menuCardText, menuWhen, type MenuDayInput } from "../src/lib/telegram/menuCard";
import { menuCardSvg, renderMenuPng, wrapText } from "../src/lib/telegram/menuImage";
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

test("menu row text: the fallback names the day, and an empty day says so", () => {
  const text = renderTelegramMessage("menu", { day: "2026-12-14", cycle_day: 14 }, "ru");
  expect(text).toContain("14 декабря");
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

  expect(menuCardCaption(card)).toBe("Меню на завтра · 14 декабря · день 14");
  expect(buildMenuCard(SAMPLE, "2026-12-13").when).toBe("tomorrow");
  const text = plain(menuCardText(card));
  expect(text).toContain("Завтрак · Ролл с творогом и зеленью: 180 / 245 г");
  expect(text).toContain("ккал: 1234 / —");
  expect(text).toContain("Себестоимость, сум: 48 200 / — (нет цены: 1)");
  expect(text).toContain("Цена продажи, сум: 195 000 / 255 000");
  expect(text).toContain("Маржа, сум: 146 800 (75,3 %) / —");
});

test("menu card: cost price, selling price and margin per level, «—» while a cost is unknown", () => {
  const svg = plain(menuCardSvg(buildMenuCard(SAMPLE)));
  for (const label of ["Себестоимость, сум", "Цена продажи, сум", "Маржа, сум"]) expect(svg).toContain(label);
  expect(svg).toContain(">48 200<");
  expect(svg).toContain(">195 000<");
  expect(svg).toContain(">146 800<");
  expect(svg).toContain(">75,3 %<");
  expect(svg).toContain(">нет цены: 1<");
  expect(svg).toContain(">255 000<");

  // The cost read failed: the price still shows, cost and margin are "—", with no reason line.
  const unread = buildMenuCard({ ...SAMPLE, levels: SAMPLE.levels.map((level) => ({ ...level, cost: null })) });
  expect(plain(menuCardText(unread))).toContain("Себестоимость, сум: — / —");
  expect(plain(menuCardText(unread))).toContain("Цена продажи, сум: 195 000 / 255 000");
  expect(plain(menuCardText(unread))).toContain("Маржа, сум: — / —");
  expect(menuCardSvg(unread)).not.toContain(">нет цены:");

  // A day with fewer dishes than meals: no cost, and the card says why.
  const short = buildMenuCard({
    ...SAMPLE,
    levels: [{ ...SAMPLE.levels[0], cost: { cost: null, margin: null, marginPct: null, missing: 0, full: false } }],
  });
  expect(menuCardSvg(short)).toContain(">день не полный<");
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
  expect(svg).toContain("пн, 14 декабря");
});

test("menu card: sent late, the card says today, or the plain date", () => {
  expect(menuWhen("2026-12-14", "2026-12-13")).toBe("tomorrow");
  expect(menuWhen("2027-01-01", "2026-12-31")).toBe("tomorrow");
  expect(menuWhen("2026-12-14", "2026-12-14")).toBe("today");
  expect(menuWhen("2026-12-16", "2026-12-14")).toBe("date");
  const late = buildMenuCard(SAMPLE, "2026-12-14");
  expect(menuCardCaption(late)).toBe("Меню на сегодня · 14 декабря · день 14");
  expect(menuCardText(late).startsWith("Меню на сегодня")).toBe(true);
  expect(menuCardSvg(late)).toContain("МЕНЮ НА СЕГОДНЯ");
  expect(menuCardSvg(late)).not.toContain("МЕНЮ НА ЗАВТРА");
  expect(menuCardCaption(buildMenuCard(SAMPLE, "2026-12-12"))).toBe("Меню на 14 декабря · день 14");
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

test("menu card: renders to a PNG with the bundled fonts", async () => {
  const png = await renderMenuPng(buildMenuCard(SAMPLE));
  expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
  // Width from the IHDR chunk.
  expect(png.readUInt32BE(16)).toBe(1400);
});
