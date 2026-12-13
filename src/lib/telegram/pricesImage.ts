/**
 * The ingredient price card for the owner group, drawn as one PNG or, when the list is long, several (each with "1/2"
 * in its header): every ingredient the menu uses with its usual purchase price, in two columns grouped by category. The
 * same brand look as the menu card (./menuImage.ts), whose font setup and text helpers it reuses. The card's data and
 * texts are ./pricesCard.ts. Prices only, no customer data.
 *
 * Server-only by reach: loaded only through the dynamic import in ./drain.ts (so the font configuration is set before
 * sharp loads) and by scripts/preview-prices-image.mjs. Imports stay relative so that script can run this file under
 * plain Node. pricesCardSvgs and pricesPages are pure.
 */
import "../order/alertFontConfig"; // must run before sharp loads
import { ALERT_FONT_SANS, ALERT_FONT_SERIF } from "../order/alertFontConfig";
import { assertFontsAvailable, drawableText, escapeXml, monogramDataUri } from "../order/alertImage";
import { menuDate } from "./menuCard";
import { wrapText } from "./menuImage";
import { PRICES_FOOTER, priceParts, productsText, type PricesCard, type PricesItem } from "./pricesCard";

// Brand tokens, src/app/globals.css (as the menu card).
const FOREST = "#183c34";
const IVORY = "#f6f1e8";
const GOLD = "#c7a86b";
const GRAPHITE = "#2d2d2a";
const MUTED = "#6b6b63";
const LINE = "#d9d2c2";

export const PRICES_WIDTH = 1400;
const PAD = 48;
const GAP = 56;
const COLUMN = (PRICES_WIDTH - PAD * 2 - GAP) / 2;
const HEADER = 208;
const MARK = 112;
const BODY_TOP = 20;
const FOOT_GAP = 24;
const FOOT_H = 72;
/**
 * A picture is split when it would be taller than this: about 2400 px, up to the 2560 px Telegram keeps a photo's long
 * side at (larger ones are scaled down), well inside its hard limits (width + height ≤ 10000, ratio ≤ 20). Rows are
 * balanced, so a list that fits is never drawn taller than it needs.
 */
export const PRICES_MAX_HEIGHT = 2560;
const BODY_MAX = PRICES_MAX_HEIGHT - HEADER - BODY_TOP - FOOT_GAP - FOOT_H;
/** Telegram's album holds at most 10 pictures; a longer list goes as text. */
export const PRICES_MAX_PAGES = 10;

const HEAD_H = 54;
const NAME_SIZE = 24;
const NAME_LINE = 30;
const ROW_PAD = 9;
const AMOUNT_SIZE = 24;
const UNIT_SIZE = 19;
/** Average advance as a share of the font size (Manrope; digits and bold text run wider than ./menuImage's 0.56). */
const DIGIT_EM = 0.6;
const TEXT_EM = 0.56;

// ---------- layout ----------

type Head = { kind: "head"; category: string; h: number; continued?: boolean };
type Row = { kind: "row"; item: PricesItem; name: string[]; priceW: number; h: number };
type Block = Head | Row;

/** The drawn width of a row's price, estimated from its characters (right-aligned, so only the name needs it). */
function priceWidth(item: PricesItem): number {
  const parts = priceParts(item);
  if (!parts) return [..."нет цены"].length * UNIT_SIZE * TEXT_EM;
  const unit = parts.piece ? `${parts.unit} (${parts.piece})` : parts.unit;
  return [...parts.amount].length * AMOUNT_SIZE * DIGIT_EM + 6 + [...unit].length * UNIT_SIZE * TEXT_EM;
}

function blocksOf(card: PricesCard): Block[] {
  const blocks: Block[] = [];
  for (const group of card.groups) {
    blocks.push({ kind: "head", category: group.category, h: HEAD_H });
    for (const item of group.items) {
      const priceW = priceWidth(item);
      const name = wrapText(drawableText(item.name) || "—", COLUMN - priceW - 28, NAME_SIZE, 2);
      blocks.push({ kind: "row", item, name, priceW, h: ROW_PAD * 2 + name.length * NAME_LINE });
    }
  }
  return blocks;
}

const columnHeight = (column: Block[]) => column.reduce((sum, block) => sum + block.h, 0);

/**
 * Fills columns of at most `cap` px from the top. A heading never ends a column (it moves on with its first row); a
 * category is not split so that one of its rows stands alone (a lone first row moves on with its heading, a lone last
 * row takes the row before it along); a column that starts inside a category repeats its heading, marked as continued.
 */
function fillColumns(blocks: Block[], cap: number): Block[][] {
  const columns: Block[][] = [];
  let column: Block[] = [];
  let head: Head | null = null;
  /** Rows of the current category in this column, and rows of it not placed yet. */
  let placed = 0;
  let left = 0;
  const next = () => {
    columns.push(column);
    column = [];
  };
  blocks.forEach((block, i) => {
    if (block.kind === "head") {
      head = block;
      placed = 0;
      left = 0;
      for (let j = i + 1; j < blocks.length && blocks[j].kind === "row"; j++) left++;
      const following = blocks[i + 1];
      if (column.length > 0 && columnHeight(column) + block.h + (following?.kind === "row" ? following.h : 0) > cap) next();
      column.push(block);
      return;
    }
    if (column.length > 0 && columnHeight(column) + block.h > cap) {
      if (placed === 1 && column.length > 2) {
        // The category's first row alone at the foot: it moves on with its heading.
        const moved = column.splice(column.length - 2, 2);
        next();
        column.push(...moved);
      } else if (left === 1 && placed >= 3) {
        // The category's last row would stand alone at the top: the row before it goes along.
        const moved = column.splice(column.length - 1, 1);
        next();
        if (head) column.push({ ...head, continued: true });
        column.push(...moved);
        placed = 1;
      } else {
        next();
        if (head) column.push({ ...head, continued: true });
        placed = 0;
      }
    }
    column.push(block);
    placed++;
    left--;
  });
  if (column.length > 0) columns.push(column);
  return columns;
}

/**
 * The card's pictures, each a pair of columns. The fewest pictures that hold the list at PRICES_MAX_HEIGHT, then the
 * shortest columns that still fit in that many, so the columns (and the pictures) come out about even.
 */
export function pricesPages(card: PricesCard): Block[][][] {
  const blocks = blocksOf(card);
  if (blocks.length === 0) return [[[]]];
  const tallest = Math.max(...blocks.map((block) => block.h)) + HEAD_H;
  const cap = Math.max(BODY_MAX, tallest);
  const columnsAtMax = fillColumns(blocks, cap).length;
  const pages = Math.ceil(columnsAtMax / 2);
  let lo = tallest;
  let hi = cap;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fillColumns(blocks, mid).length <= pages * 2) hi = mid;
    else lo = mid + 1;
  }
  const columns = fillColumns(blocks, hi);
  const out: Block[][][] = [];
  for (let i = 0; i < columns.length; i += 2) out.push(columns.slice(i, i + 2));
  return out;
}

// ---------- the picture ----------

function columnSvg(column: Block[], x: number, top: number): string[] {
  const parts: string[] = [];
  let y = top;
  column.forEach((block, i) => {
    if (block.kind === "head") {
      parts.push(
        `<text x="${x}" y="${y + 35}" font-size="17" font-weight="700" letter-spacing="2.2" fill="${GOLD}">${escapeXml(drawableText(block.category).toLocaleUpperCase("ru") || "—")}${block.continued ? `<tspan dx="10" fill="${MUTED}" font-weight="400" letter-spacing="1">· продолжение</tspan>` : ""}</text>`,
      );
      parts.push(`<rect x="${x}" y="${y + block.h - 2}" width="${COLUMN}" height="2" fill="${GOLD}" fill-opacity="0.55"/>`);
      y += block.h;
      return;
    }
    const baseline = y + ROW_PAD + NAME_LINE - 7;
    block.name.forEach((line, l) => {
      parts.push(
        `<text x="${x}" y="${baseline + l * NAME_LINE}" font-size="${NAME_SIZE}" font-weight="600" fill="${GRAPHITE}">${escapeXml(line)}</text>`,
      );
    });
    const price = priceParts(block.item);
    const right = x + COLUMN;
    if (!price) {
      parts.push(
        `<text x="${right}" y="${baseline}" text-anchor="end" font-size="${UNIT_SIZE}" fill="${MUTED}" fill-opacity="0.8">нет цены</text>`,
      );
    } else {
      const unit = price.piece ? `${price.unit} (${price.piece})` : price.unit;
      parts.push(
        `<text x="${right}" y="${baseline}" text-anchor="end" font-size="${AMOUNT_SIZE}" font-weight="700" fill="${GRAPHITE}">${escapeXml(price.amount)}<tspan font-size="${UNIT_SIZE}" font-weight="400" fill="${MUTED}" dx="6">${escapeXml(unit)}</tspan></text>`,
      );
    }
    y += block.h;
    const nextBlock = column[i + 1];
    if (nextBlock && nextBlock.kind === "row") parts.push(`<rect x="${x}" y="${y}" width="${COLUMN}" height="1" fill="${LINE}"/>`);
  });
  return parts;
}

/** One SVG per picture. `monogram` is the header mark as a data URI; without it the wordmark moves to the left edge. */
export function pricesCardSvgs(card: PricesCard, monogram: string | null = null): string[] {
  const pages = pricesPages(card);
  const width = PRICES_WIDTH;
  return pages.map((columns, p) => {
    const bodyH = Math.max(...columns.map(columnHeight), card.count === 0 ? 60 : 0);
    const top = HEADER + BODY_TOP;
    const parts: string[] = [];
    columns.forEach((column, c) => parts.push(...columnSvg(column, PAD + c * (COLUMN + GAP), top)));
    if (columns.length === 2) {
      parts.push(`<rect x="${PAD + COLUMN + GAP / 2}" y="${top + 14}" width="1" height="${bodyH - 14}" fill="${LINE}"/>`);
    }
    if (card.count === 0) {
      parts.push(`<text x="${PAD}" y="${top + 40}" font-size="24" fill="${MUTED}">В техкартах блюд меню нет продуктов.</text>`);
    }

    const bandY = top + bodyH + FOOT_GAP;
    const height = bandY + FOOT_H;
    parts.push(`<rect y="${bandY}" width="${width}" height="${FOOT_H}" fill="${LINE}" fill-opacity="0.45"/>`);
    parts.push(`<text x="${PAD}" y="${bandY + 44}" font-size="21" fill="${MUTED}">${escapeXml(PRICES_FOOTER)}</text>`);
    parts.push(
      `<text x="${width - PAD}" y="${bandY + 44}" text-anchor="end" font-size="21" font-weight="700" fill="${MUTED}">taomiq.uz</text>`,
    );

    const title = pages.length > 1 ? `ЦЕНЫ ПРОДУКТОВ · ${p + 1}/${pages.length}` : "ЦЕНЫ ПРОДУКТОВ";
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
    <text x="${width - PAD}" y="66" text-anchor="end" font-size="20" font-weight="700" letter-spacing="4" fill="${GOLD}">${escapeXml(title)}</text>
    <text x="${width - PAD}" y="134" text-anchor="end" font-family="${ALERT_FONT_SERIF}" font-size="56" font-weight="500" fill="${IVORY}">${escapeXml(menuDate(card.day))}</text>
    <text x="${width - PAD}" y="176" text-anchor="end" font-size="22" fill="${IVORY}" fill-opacity="0.72">${escapeXml(`для меню · ${productsText(card.count)}`)}</text>
    ${parts.join("\n    ")}
  </g>
</svg>`;
  });
}

/**
 * The card's pictures as PNGs, in order. Throws when the fonts are missing, sharp fails or the list needs more than
 * PRICES_MAX_PAGES pictures: the caller sends the text instead.
 */
export async function renderPricesPngs(card: PricesCard): Promise<Buffer[]> {
  assertFontsAvailable();
  const svgs = pricesCardSvgs(card, monogramDataUri());
  if (svgs.length > PRICES_MAX_PAGES) throw new Error("prices card: too many pictures");
  // Loaded here, after ../order/alertFontConfig has set FONTCONFIG_FILE, whatever order a bundler emits imports in.
  const { default: sharp } = await import("sharp");
  return Promise.all(
    svgs.map((svg) => sharp(Buffer.from(svg)).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer()),
  );
}
