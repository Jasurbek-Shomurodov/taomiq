/**
 * Tomorrow's menu for the owner group, drawn as PNG cards (docs/plans/telegram-menu-and-changes.md, slice 2): one
 * picture per program, every dish of the day with its grams for each calorie level.
 * An SVG string rasterised by sharp with the fonts bundled in src/assets/fonts, as the order alert
 * (src/lib/order/alertImage.ts), whose font setup, monogram and text helpers it reuses. The card's data and texts are
 * ./menuCard.ts. No money and no customer data.
 *
 * Server-only by reach: loaded only through the dynamic import in ./drain.ts (so the font configuration is set before
 * sharp loads) and by scripts/preview-menu-image.mjs. Imports stay relative so that script can run this file under
 * plain Node. menuCardSvg is pure.
 */
import "../order/alertFontConfig"; // must run before sharp loads
import { ALERT_FONT_SANS, ALERT_FONT_SERIF } from "../order/alertFontConfig";
import { assertFontsAvailable, drawableText, escapeXml, monogramDataUri } from "../order/alertImage";
import { menuCardsByProgram, menuCardTitle, menuWeekday, SLOT_LABELS, type MenuCard } from "./menuCard";

// ---------- the picture ----------

// Brand tokens, src/app/globals.css (as the order alert).
const FOREST = "#183c34";
const IVORY = "#f6f1e8";
const GOLD = "#c7a86b";
const GRAPHITE = "#2d2d2a";
const MUTED = "#6b6b63";
const LINE = "#d9d2c2";

const MIN_WIDTH = 1280;
const PAD = 48;
const HEADER = 208;
const MARK = 112;
const DISH_MIN = 460;
const LEVEL_MIN = 120;
const LEVEL_MAX = 170;
const NAME_SIZE = 32;
const NAME_LINE = 40;
/** A dish row's least height. */
const ROW_MIN = 120;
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

/**
 * One program's menu as a picture (`card` holds one program: menuCardsByProgram). Since 18 Dec 2026 only what the
 * kitchen needs, large enough to read on a phone: a row per meal with its dish, a column per calorie level, the grams in
 * the cells. No costs, totals or margin (Jasurbek: "no extra info"). `monogram` is the header mark as a data URI;
 * without it the wordmark moves to the left edge.
 */
export function menuCardSvg(card: MenuCard, monogram: string | null = null): string {
  const n = Math.max(card.levels.length, 1);
  const width = Math.max(MIN_WIDTH, PAD * 2 + DISH_MIN + n * LEVEL_MIN);
  const levelW = Math.min(LEVEL_MAX, Math.floor((width - PAD * 2 - DISH_MIN) / n));
  const dishW = width - PAD * 2 - levelW * n;
  const levelX = (i: number) => PAD + dishW + i * levelW; // left edge of column i
  const levelMid = (i: number) => levelX(i) + levelW / 2;
  const program = card.levels[0]?.program ?? "";
  const color = safeColor(card.levels[0]?.tagColor ?? null) ?? GOLD;

  const parts: string[] = [];
  let y = HEADER;

  // The program's name, then the column heads: each level's kcal.
  parts.push(`<rect x="${PAD}" y="${y + 36}" width="10" height="52" rx="3" fill="${escapeXml(color)}"/>`);
  parts.push(
    `<text x="${PAD + 28}" y="${y + 78}" font-size="44" font-weight="800" letter-spacing="3" fill="${GRAPHITE}">${escapeXml(drawableText(program).toLocaleUpperCase("ru") || "—")}</text>`,
  );
  const headTop = y + 112;
  const headH = 64;
  parts.push(
    `<text x="${PAD + 12}" y="${headTop + 42}" font-size="20" font-weight="700" letter-spacing="2.5" fill="${MUTED}">ККАЛ →  ГРАММЫ</text>`,
  );
  card.levels.forEach((level, i) => {
    parts.push(
      `<text x="${levelMid(i)}" y="${headTop + 44}" text-anchor="middle" font-size="32" font-weight="800" fill="${FOREST}">${escapeXml(String(level.kcal))}</text>`,
    );
  });
  y = headTop + headH;
  parts.push(`<rect x="${PAD}" y="${y}" width="${width - PAD * 2}" height="3" fill="${GRAPHITE}" fill-opacity="0.6"/>`);
  const bodyTop = y;

  // A row per dish: the meal, the dish's name, the grams per level.
  card.rows.forEach((row, r) => {
    const name = wrapText(drawableText(row.name) || "—", dishW - 24, NAME_SIZE, 2);
    const rowH = Math.max(40 + name.length * NAME_LINE + 14, ROW_MIN);
    const top = y;
    if (r % 2 === 1) parts.push(`<rect x="${PAD}" y="${top}" width="${width - PAD * 2}" height="${rowH}" fill="${LINE}" fill-opacity="0.35"/>`);
    const label = row.slots.map((slot) => SLOT_LABELS[slot].toLocaleUpperCase("ru")).join(" · ");
    parts.push(
      `<text x="${PAD + 12}" y="${top + 36}" font-size="20" font-weight="800" letter-spacing="2.2" fill="${GOLD}">${escapeXml(label)}</text>`,
    );
    name.forEach((line, l) => {
      parts.push(
        `<text x="${PAD + 12}" y="${top + 36 + NAME_LINE * (l + 1)}" font-size="${NAME_SIZE}" font-weight="700" fill="${GRAPHITE}">${escapeXml(line)}</text>`,
      );
    });
    const mid = top + rowH / 2 + 14;
    row.grams.forEach((value, i) => {
      parts.push(
        value === null
          ? `<text x="${levelMid(i)}" y="${mid}" text-anchor="middle" font-size="34" fill="${MUTED}" fill-opacity="0.45">—</text>`
          : `<text x="${levelMid(i)}" y="${mid}" text-anchor="middle" font-size="40" font-weight="800" fill="${GRAPHITE}">${value}</text>`,
      );
    });
    y = top + rowH;
    parts.push(`<rect x="${PAD}" y="${y}" width="${width - PAD * 2}" height="1" fill="${LINE}"/>`);
  });
  for (let i = 0; i < n; i++) {
    parts.push(`<rect x="${levelX(i)}" y="${bodyTop}" width="1" height="${y - bodyTop}" fill="${LINE}"/>`);
  }

  const height = y + PAD;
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
    <text x="${width - PAD}" y="66" text-anchor="end" font-size="22" font-weight="700" letter-spacing="4" fill="${GOLD}">${escapeXml(menuCardTitle(card).toLocaleUpperCase("ru"))}</text>
    <text x="${width - PAD}" y="134" text-anchor="end" font-family="${ALERT_FONT_SERIF}" font-size="56" font-weight="500" fill="${IVORY}">${escapeXml(menuWeekday(card.day))}</text>
    <text x="${width - PAD}" y="176" text-anchor="end" font-size="24" fill="${IVORY}" fill-opacity="0.75">${escapeXml(`день цикла ${card.cycleDay}`)}</text>
    ${parts.join("\n    ")}
  </g>
</svg>`;
}

/** One PNG per program. Throws when the fonts are missing or sharp fails: the caller sends the text instead. */
export async function renderMenuPngs(card: MenuCard): Promise<Buffer[]> {
  assertFontsAvailable();
  const monogram = monogramDataUri();
  // Loaded here, after ../order/alertFontConfig has set FONTCONFIG_FILE, whatever order a bundler emits imports in.
  const { default: sharp } = await import("sharp");
  return Promise.all(
    menuCardsByProgram(card).map((part) =>
      sharp(Buffer.from(menuCardSvg(part, monogram))).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer(),
    ),
  );
}
