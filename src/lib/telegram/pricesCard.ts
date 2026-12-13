/**
 * The owner group's ingredient price card, as data and text: every ingredient the 30-day menu uses (menu_items →
 * tech_card_lines → ingredients, ./pricesDay.ts), with its usual purchase price, grouped by category. The picture is
 * ./pricesImage.ts. Pure and light (no fonts, no sharp), so the drain imports it directly; imports stay relative so
 * scripts/preview-prices-image.mjs can run it under plain Node.
 *
 * Sent as an outbox row of kind 'menu' with payload { view: "prices", day } (./drain.ts). For now such rows are queued
 * by hand, on request (no migration queues them); the day is only the "as of" date the card shows.
 */
import { formatSum } from "../../i18n/config";
import { menuDate } from "./menuCard";

// ---------- the data, as read (./pricesDay.ts) ----------

export type PricesItem = {
  /** The category's Russian name (ingredient_categories.name_ru) and its sort. */
  category: string;
  categorySort: number;
  /** The ingredient's Russian name. */
  name: string;
  /** The purchase unit as stored: kg, l, pcs or pack (g and ml are drawn too, should they ever be stored). */
  unit: string;
  /** The usual price per unit, whole UZS; null when not known. */
  price: number | null;
  /** The weight of one piece in grams, shown for an ingredient priced per piece; null when not known. */
  pieceWeightG: number | null;
};

export type PricesInput = { day: string; items: PricesItem[] };

// ---------- the card ----------

export type PricesGroup = { category: string; items: PricesItem[] };

export type PricesCard = { day: string; count: number; groups: PricesGroup[] };

const collator = new Intl.Collator("ru", { sensitivity: "base", numeric: true });

/** Grouped by category (category sort, then name), each group's items by name. */
export function buildPricesCard(input: PricesInput): PricesCard {
  const groups = new Map<string, { category: string; sort: number; items: PricesItem[] }>();
  for (const item of input.items) {
    const key = item.category;
    const group = groups.get(key) ?? { category: item.category, sort: item.categorySort, items: [] };
    group.sort = Math.min(group.sort, item.categorySort);
    group.items.push(item);
    groups.set(key, group);
  }
  const ordered = [...groups.values()].sort((a, b) => a.sort - b.sort || collator.compare(a.category, b.category));
  return {
    day: input.day,
    count: input.items.length,
    groups: ordered.map((group) => ({
      category: group.category,
      items: [...group.items].sort((a, b) => collator.compare(a.name, b.name)),
    })),
  };
}

// ---------- texts ----------

export const UNIT_LABELS: Record<string, string> = { kg: "кг", l: "л", pcs: "шт", pack: "уп", g: "г", ml: "мл" };

/** "72 продукта", "1 продукт", "11 продуктов". */
export function productsText(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? "продукт"
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? "продукта"
        : "продуктов";
  return `${n} ${word}`;
}

/** "400 г", "12,5 г", or null. */
export function pieceWeightText(value: number | null): string | null {
  if (value === null || !Number.isFinite(value) || value <= 0) return null;
  const rounded = Math.round(value * 10) / 10;
  return `${String(rounded).replace(".", ",")} г`;
}

/** The price's parts: the amount ("103 000"), the unit ("сум/кг") and the piece weight ("400 г") when shown. */
export function priceParts(item: Pick<PricesItem, "unit" | "price" | "pieceWeightG">): {
  amount: string;
  unit: string;
  piece: string | null;
} | null {
  if (item.price === null || !Number.isFinite(item.price)) return null;
  const piece = item.unit === "pcs" ? pieceWeightText(item.pieceWeightG) : null;
  return { amount: formatSum(item.price), unit: `сум/${UNIT_LABELS[item.unit] ?? item.unit}`, piece };
}

/** "103 000 сум/кг", "12 000 сум/шт (400 г)", or "нет цены". */
export function priceText(item: Pick<PricesItem, "unit" | "price" | "pieceWeightG">): string {
  const parts = priceParts(item);
  if (!parts) return "нет цены";
  return parts.piece ? `${parts.amount} ${parts.unit} (${parts.piece})` : `${parts.amount} ${parts.unit}`;
}

export const PRICES_TITLE = "Цены продуктов";
export const PRICES_FOOTER = "Обычная цена закупки, из админки: Ингредиенты → Цены";

/** The photo's caption: "Цены продуктов · 13 декабря · 72 продукта", with " · 1/2" on a card of several pictures. */
export function pricesCaption(card: Pick<PricesCard, "day" | "count">, page = 1, pages = 1): string {
  const caption = `${PRICES_TITLE} · ${menuDate(card.day)} · ${productsText(card.count)}`;
  return pages > 1 ? `${caption} · ${page}/${pages}` : caption;
}

/** The text when the list could not be read at all. */
export function pricesUnavailableText(day: string): string {
  return `${PRICES_TITLE} · ${menuDate(day)}\nСписок цен собрать не удалось. Цены — в админке: Ингредиенты → Цены.`;
}

/** Telegram's limit is 4096 characters a message; a little room is kept. */
export const PRICES_TEXT_LIMIT = 4000;

/**
 * The same card as plain text, for when the picture cannot be drawn or is refused: one message, or several when the
 * list is longer than one message holds (cut between lines, each after the first marked as a continuation).
 */
export function pricesCardTexts(card: PricesCard, limit = PRICES_TEXT_LIMIT): string[] {
  const head = [pricesCaption(card), PRICES_FOOTER];
  const body: string[] = [];
  for (const group of card.groups) {
    body.push("", group.category);
    for (const item of group.items) body.push(`· ${item.name} — ${priceText(item)}`);
  }
  if (card.count === 0) body.push("", "В техкартах блюд меню нет продуктов.");

  const messages: string[] = [];
  let current = head.join("\n");
  const continuation = `${PRICES_TITLE} · продолжение`;
  for (const line of body) {
    const safe = line.length > limit - continuation.length - 2 ? `${line.slice(0, limit - continuation.length - 3)}…` : line;
    if (current.length + 1 + safe.length > limit) {
      messages.push(current.trimEnd());
      current = safe === "" ? continuation : `${continuation}\n${safe}`;
      continue;
    }
    current = `${current}\n${safe}`;
  }
  messages.push(current.trimEnd());
  return messages;
}
