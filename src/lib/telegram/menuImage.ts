/**
 * Tomorrow's menu for the owner group, drawn as a PNG card (docs/plans/telegram-menu-and-changes.md, slice 2): every
 * dish of the day with its grams for each calorie level and that portion's cost price under them, and each level's kcal
 * and protein / fat / carbs for the day.
 * An SVG string rasterised by sharp with the fonts bundled in src/assets/fonts, as the order alert
 * (src/lib/order/alertImage.ts), whose font setup, monogram and text helpers it reuses. The card's data and texts are
 * ./menuCard.ts. It shows each level's cost price, selling price and margin; no customer data.
 *
 * Server-only by reach: loaded only through the dynamic import in ./drain.ts (so the font configuration is set before
 * sharp loads) and by scripts/preview-menu-image.mjs. Imports stay relative so that script can run this file under
 * plain Node. menuCardSvg is pure.
 */
import "../order/alertFontConfig"; // must run before sharp loads
import { ALERT_FONT_SANS, ALERT_FONT_SERIF } from "../order/alertFontConfig";
import { assertFontsAvailable, drawableText, escapeXml, monogramDataUri } from "../order/alertImage";
import {
  bju,
  menuCardTitle,
  menuWeekday,
  missingText,
  percentText,
  SLOT_LABELS,
  sumOrDash,
  type MenuCard,
} from "./menuCard";

// ---------- the picture ----------

// Brand tokens, src/app/globals.css (as the order alert).
const FOREST = "#183c34";
const IVORY = "#f6f1e8";
const GOLD = "#c7a86b";
const GRAPHITE = "#2d2d2a";
const MUTED = "#6b6b63";
const LINE = "#d9d2c2";

const MIN_WIDTH = 1400;
const PAD = 48;
const HEADER = 208;
const MARK = 112;
const DISH_MIN = 410;
const LEVEL_MIN = 132;
const LEVEL_MAX = 190;
const NAME_SIZE = 27;
const NAME_LINE = 35;
/** A dish row's least height: the grams and the portion's cost under them. */
const ROW_MIN = 112;
/** Manrope's average advance for Russian text, as a share of the font size (measured on the bundled font). */
const CHAR_EM = 0.56;

function safeColor(value: string | null): string | null {
  return value && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) ? value : null;
}

/** At most `max` lines of about `width` px at `size` px; the last one ends in "…" when the text is longer. */
export function wrapText(value: string, width: number, size: number, max: number): string[] {
  const perLine = Math.max(8, Math.floor(width / (size * CHAR_EM)));
  // A one- or two-letter word ("и", "с", "на") stays with the next one, as Russian typesetting does.
  const words: string[] = [];
  let joinNext = false;
  for (const word of value.split(" ").filter(Boolean)) {
    if (joinNext && words.length > 0) words[words.length - 1] += `\u00a0${word}`;
    else words.push(word);
    joinNext = [...word].length <= 2;
  }
  const out: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const next = line ? `${line} ${word}` : word;
    if ([...next].length <= perLine) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    line = [...word].length > perLine ? `${[...word].slice(0, perLine - 1).join("")}…` : word;
    if (out.length === max - 1) {
      // The last line: whatever is left, cut to fit.
      const rest = [line, ...words.slice(i + 1)].join(" ");
      out.push([...rest].length <= perLine ? rest : `${[...rest].slice(0, perLine - 1).join("").trimEnd()}…`);
      return out;
    }
  }
  if (line) out.push(line);
  return out.slice(0, max);
}

/** `monogram` is the header mark as a data URI; without it the wordmark moves to the left edge. */
export function menuCardSvg(card: MenuCard, monogram: string | null = null): string {
  const n = Math.max(card.levels.length, 1);
  const width = Math.max(MIN_WIDTH, PAD * 2 + DISH_MIN + n * LEVEL_MIN);
  const levelW = Math.min(LEVEL_MAX, Math.floor((width - PAD * 2 - DISH_MIN) / n));
  const dishW = width - PAD * 2 - levelW * n;
  const levelX = (i: number) => PAD + dishW + i * levelW; // left edge of column i
  const levelMid = (i: number) => levelX(i) + levelW / 2;

  const parts: string[] = [];
  let y = HEADER;

  // Column heads: a tag-colour bar per program, the program name and the level's kcal.
  const headTop = y + 30;
  const headH = 92;
  card.levels.forEach((level, i) => {
    const color = safeColor(level.tagColor) ?? GOLD;
    parts.push(`<rect x="${levelX(i) + 10}" y="${headTop}" width="${levelW - 20}" height="5" rx="2.5" fill="${escapeXml(color)}"/>`);
    parts.push(
      `<text x="${levelMid(i)}" y="${headTop + 44}" text-anchor="middle" font-size="24" font-weight="800" letter-spacing="1.5" fill="${GRAPHITE}">${escapeXml(drawableText(level.program).toLocaleUpperCase("ru") || "—")}</text>`,
    );
    parts.push(
      `<text x="${levelMid(i)}" y="${headTop + 76}" text-anchor="middle" font-size="22" fill="${MUTED}">${escapeXml(`${level.kcal} ккал`)}</text>`,
    );
  });
  parts.push(
    `<text x="${PAD}" y="${headTop + 76}" font-size="18" font-weight="700" letter-spacing="2.5" fill="${MUTED}">БЛЮДО · ПОРЦИЯ, Г И СУМ</text>`,
  );
  y = headTop + headH;
  parts.push(`<rect x="${PAD}" y="${y}" width="${width - PAD * 2}" height="2" fill="${GRAPHITE}" fill-opacity="0.55"/>`);

  // Dish rows.
  card.rows.forEach((row, r) => {
    const name = wrapText(drawableText(row.name) || "—", dishW - 24, NAME_SIZE, 2);
    // Room for the grams and the portion's cost under them, even beside a one-line name.
    const rowH = Math.max(30 + 26 + name.length * NAME_LINE, ROW_MIN);
    const top = y;
    if (r % 2 === 1) parts.push(`<rect x="${PAD}" y="${top}" width="${width - PAD * 2}" height="${rowH}" fill="${LINE}" fill-opacity="0.28"/>`);
    const label = row.slots.map((slot) => SLOT_LABELS[slot].toLocaleUpperCase("ru")).join(" · ");
    parts.push(
      `<text x="${PAD + 12}" y="${top + 34}" font-size="17" font-weight="700" letter-spacing="2.2" fill="${GOLD}">${escapeXml(label)}</text>`,
    );
    name.forEach((line, l) => {
      parts.push(
        `<text x="${PAD + 12}" y="${top + 34 + 8 + NAME_LINE * (l + 1) - 6}" font-size="${NAME_SIZE}" font-weight="700" fill="${GRAPHITE}">${escapeXml(line)}</text>`,
      );
    });
    const mid = top + rowH / 2 + 10;
    row.grams.forEach((value, i) => {
      if (value === null) {
        parts.push(
          `<text x="${levelMid(i)}" y="${mid}" text-anchor="middle" font-size="28" fill="${MUTED}" fill-opacity="0.5">—</text>`,
        );
        return;
      }
      // The grams, and under them the portion's cost (or a muted "—" while the dish's cost is unknown).
      const cost = row.costs[i] ?? null;
      parts.push(
        `<text x="${levelMid(i)}" y="${mid - 8}" text-anchor="middle" font-size="29" font-weight="700" fill="${GRAPHITE}">${value}<tspan font-size="21" font-weight="400" fill="${MUTED}" dx="5">г</tspan></text>`,
      );
      parts.push(
        cost === null
          ? `<text x="${levelMid(i)}" y="${mid + 24}" text-anchor="middle" font-size="19" fill="${MUTED}" fill-opacity="0.6">—</text>`
          : `<text x="${levelMid(i)}" y="${mid + 24}" text-anchor="middle" font-size="20" fill="${MUTED}">${escapeXml(`${sumOrDash(cost)} сум`)}</text>`,
      );
    });
    y = top + rowH;
    parts.push(`<rect x="${PAD}" y="${y}" width="${width - PAD * 2}" height="1" fill="${LINE}"/>`);
  });

  // Column separators over the table body.
  const bodyTop = headTop + headH;
  const footTop = y;
  const footH = 156;
  // The money rows under the totals: cost price (with "нет цены: N" under it), selling price, margin (with its percent).
  const moneyTop = footTop + footH;
  const costH = 86;
  const priceH = 62;
  const marginH = 86;
  const moneyH = costH + priceH + marginH + 8;
  for (let i = 0; i < n; i++) {
    parts.push(`<rect x="${levelX(i)}" y="${bodyTop}" width="1" height="${moneyTop + moneyH - bodyTop}" fill="${LINE}"/>`);
  }

  // Totals per level.
  parts.push(`<rect x="${PAD}" y="${footTop}" width="${width - PAD * 2}" height="${footH}" fill="${FOREST}" fill-opacity="0.07"/>`);
  parts.push(`<rect x="${PAD}" y="${footTop}" width="${width - PAD * 2}" height="2" fill="${GRAPHITE}" fill-opacity="0.55"/>`);
  parts.push(
    `<text x="${PAD + 12}" y="${footTop + 62}" font-size="24" font-weight="800" fill="${FOREST}">Итого за день, ккал</text>`,
  );
  parts.push(
    `<text x="${PAD + 12}" y="${footTop + 124}" font-size="24" font-weight="700" fill="${MUTED}">Белки / жиры / углеводы, г</text>`,
  );
  card.levels.forEach((level, i) => {
    const total = level.total;
    parts.push(
      `<text x="${levelMid(i)}" y="${footTop + 64}" text-anchor="middle" font-size="30" font-weight="800" fill="${total ? FOREST : MUTED}">${total ? total.kcal : "—"}</text>`,
    );
    parts.push(
      `<text x="${levelMid(i)}" y="${footTop + 124}" text-anchor="middle" font-size="23" font-weight="700" fill="${total ? GRAPHITE : MUTED}">${total ? escapeXml(bju(total)) : "—"}</text>`,
    );
  });

  parts.push(`<rect x="${PAD}" y="${moneyTop}" width="${width - PAD * 2}" height="${moneyH}" fill="${GOLD}" fill-opacity="0.1"/>`);
  parts.push(`<rect x="${PAD}" y="${moneyTop}" width="${width - PAD * 2}" height="2" fill="${GOLD}" fill-opacity="0.8"/>`);
  const costY = moneyTop + 8;
  const priceY = costY + costH;
  const marginY = priceY + priceH;
  parts.push(`<rect x="${PAD}" y="${priceY}" width="${width - PAD * 2}" height="1" fill="${LINE}"/>`);
  parts.push(`<rect x="${PAD}" y="${marginY}" width="${width - PAD * 2}" height="1" fill="${LINE}"/>`);
  const label = (text: string, top: number, color: string, weight = 700) =>
    parts.push(`<text x="${PAD + 12}" y="${top}" font-size="24" font-weight="${weight}" fill="${color}">${text}</text>`);
  label("Себестоимость, сум", costY + 46, GRAPHITE);
  label("Цена продажи, сум", priceY + 40, GRAPHITE);
  label("Маржа, сум", marginY + 46, FOREST, 800);
  const value = (text: string, x: number, top: number, color: string, size = 26, weight = 800) =>
    parts.push(
      `<text x="${x}" y="${top}" text-anchor="middle" font-size="${size}" font-weight="${weight}" fill="${color}">${escapeXml(text)}</text>`,
    );
  const note = (text: string, x: number, top: number, color = MUTED) =>
    parts.push(`<text x="${x}" y="${top}" text-anchor="middle" font-size="18" fill="${color}">${escapeXml(text)}</text>`);
  card.levels.forEach((level, i) => {
    const x = levelMid(i);
    const cost = level.cost?.cost ?? null;
    value(sumOrDash(cost), x, costY + 44, cost === null ? MUTED : GRAPHITE, 26, cost === null ? 400 : 700);
    const missing = missingText(level.cost);
    if (missing) note(missing, x, costY + 72);
    value(sumOrDash(level.price), x, priceY + 40, level.price === null ? MUTED : GRAPHITE, 26, level.price === null ? 400 : 700);
    const margin = level.cost?.margin ?? null;
    value(sumOrDash(margin), x, marginY + 44, margin === null ? MUTED : FOREST, 26, margin === null ? 400 : 800);
    const pct = percentText(level.cost?.marginPct);
    if (pct) note(pct, x, marginY + 72, FOREST);
  });
  y = moneyTop + moneyH;

  // Footer band.
  const bandY = y + 28;
  const height = bandY + 104;
  parts.push(`<rect y="${bandY}" width="${width}" height="${height - bandY}" fill="${LINE}" fill-opacity="0.45"/>`);
  parts.push(
    `<text x="${PAD}" y="${bandY + 42}" font-size="21" fill="${MUTED}">Вес готовых блюд и под ним себестоимость порции, сум. Меню и граммы — в админке, раздел «Меню».</text>`,
  );
  parts.push(
    `<text x="${PAD}" y="${bandY + 76}" font-size="19" fill="${MUTED}">Себестоимость — по техкартам и обычным ценам продуктов; «—», пока у блюд дня нет цены. Цена — за день, на самый длинный срок.</text>`,
  );
  parts.push(
    `<text x="${width - PAD}" y="${bandY + 42}" text-anchor="end" font-size="21" font-weight="700" fill="${MUTED}">taomiq.uz</text>`,
  );

  const wordmarkX = monogram ? PAD + MARK + 26 : PAD;
  const mark = monogram
    ? `<image x="${PAD}" y="${(HEADER - 4 - MARK) / 2}" width="${MARK}" height="${MARK}" href="${monogram}"/>`
    : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${IVORY}"/>
  <g font-family="${ALERT_FONT_SANS}">
    <rect width="${width}" height="${HEADER}" fill="${FOREST}"/>
    <rect y="${HEADER - 4}" width="${width}" height="4" fill="${GOLD}"/>
    ${mark}
    <text x="${wordmarkX}" y="${HEADER / 2 + 18}" font-size="54" font-weight="700" letter-spacing="8.3" fill="${IVORY}">TAOM<tspan fill="${GOLD}">IQ</tspan></text>
    <text x="${width - PAD}" y="66" text-anchor="end" font-size="20" font-weight="700" letter-spacing="4" fill="${GOLD}">${escapeXml(menuCardTitle(card).toLocaleUpperCase("ru"))}</text>
    <text x="${width - PAD}" y="134" text-anchor="end" font-family="${ALERT_FONT_SERIF}" font-size="56" font-weight="500" fill="${IVORY}">${escapeXml(menuWeekday(card.day))}</text>
    <text x="${width - PAD}" y="176" text-anchor="end" font-size="22" fill="${IVORY}" fill-opacity="0.72">${escapeXml(`день цикла ${card.cycleDay}`)}</text>
    ${parts.join("\n    ")}
  </g>
</svg>`;
}

/** The card as a PNG. Throws when the fonts are missing or sharp fails: the caller sends the text instead. */
export async function renderMenuPng(card: MenuCard): Promise<Buffer> {
  assertFontsAvailable();
  const svg = menuCardSvg(card, monogramDataUri());
  // Loaded here, after ../order/alertFontConfig has set FONTCONFIG_FILE, whatever order a bundler emits imports in.
  const { default: sharp } = await import("sharp");
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
}
