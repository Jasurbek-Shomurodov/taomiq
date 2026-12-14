// Checks the colour pairs of the palette (docs/plans/color-palette-theming.md) against WCAG 2.x contrast, in the light
// and the dark theme. The values are read from src/app/globals.css itself (the light :root and @theme tokens, then the
// :root[data-theme="dark"] overrides, and the back office's .admin tokens with their dark overrides), so the check always
// tests what ships.
// Usage: node scripts/check-contrast.mjs   (exits 1 when a pair is under 4.5:1 for text or 3:1 for a non-text mark)
// Run by hand while changing colours; not part of the gate.
import { readFileSync } from "node:fs";

const CSS_FILE = new URL("../src/app/globals.css", import.meta.url);
const MIN = { text: 4.5, ui: 3 };

/** [foreground token, background token, "text" | "ui", themes (default both)] */
const PAIRS = [
  // Neutrals: body and muted text on the page, card and panel; filled controls; focus ring; the logo's brand ink.
  ...["--background", "--card", "--secondary"].flatMap((bg) => [
    ["--foreground", bg, "text"],
    ["--muted-foreground", bg, "text"],
    ["--color-gold-ink", bg, "text"],
    ["--warm-ink", bg, "text"],
    ["--success", bg, "text"],
    ["--warning", bg, "text"],
    ["--danger", bg, "text"],
    ["--info", bg, "text"],
  ]),
  ["--primary-foreground", "--primary", "text"],
  ["--primary-foreground", "--primary-hover", "text"],
  ["--mark-fg", "--mark-bg", "text"],
  // The chosen option (selected chips, radio cards, the day): its label on its fill, and the fill on the page and card.
  ["--on-selected", "--selected", "text"],
  ["--selected", "--background", "ui"],
  ["--selected", "--card", "ui"],
  ["--brand-ink", "--background", "text"],
  ["--brand-ink", "--card", "text"],
  ["--ring", "--background", "ui"],
  ["--ring", "--card", "ui"],
  // Brand: ivory on forest (the bands).
  ["--color-ivory", "--color-forest", "text"],
  // Warm accent: the label on the fill, the fill on forest and on the dark page, the ink on its tint.
  ["--on-warm", "--warm", "text"],
  ["--on-warm", "--warm-hover", "text"],
  ["--warm", "--color-forest", "ui"],
  ["--warm", "--background", "ui", ["dark"]],
  ["--warm-ink", "--warm-tint", "text"],
  // Semantic inks on their own tints.
  ["--success", "--success-tint", "text"],
  ["--warning", "--warning-tint", "text"],
  ["--danger", "--danger-tint", "text"],
  ["--info", "--info-tint", "text"],
  // Body text on the tints (the order form's error box, the start-date and demo-menu notes, the allergen summary).
  ["--foreground", "--danger-tint", "text"],
  ["--foreground", "--warning-tint", "text"],
  ["--foreground", "--info-tint", "text"],
  // Program page ingredient cards: the icon's ink on its round tint (produce, protein, the rest), and the tint circles
  // themselves are decoration on the card (the name says what the product is), so only the inks are checked.
  ["--success", "--success-tint", "ui"],
  ["--warm-ink", "--warm-tint", "ui"],
  ["--foreground", "--secondary", "ui"],
  // The order-received check: the page colour drawn over the success fill.
  ["--background", "--success", "ui"],
  // Macro marks (always labelled) on the page, the card and the bar track (panel).
  ...["--background", "--card", "--secondary"].flatMap((bg) => [
    ["--macro-protein", bg, "ui"],
    ["--macro-fat", bg, "ui"],
    ["--macro-carbs", bg, "ui"],
  ]),
  // The ration label's macro dots: it is an ivory card in both themes (.surface-light keeps the light macro colours).
  ["--macro-protein", "--color-ivory", "ui", ["light"]],
  ["--macro-fat", "--color-ivory", "ui", ["light"]],
  ["--macro-carbs", "--color-ivory", "ui", ["light"]],

  // Back office (the .admin tokens, slice 4). The warm ink as text (the new-orders hint, the current bar's axis label),
  // as the current bar of the kit's BarChart and as the .adm-tone-warm pill's text on its tint.
  // Warm neutrals (docs/plans/warm-wide-motion.md, slice 1): text, the selected marker's ink and the status inks on
  // the page, the panel, the inset and a hovered row.
  ...["--adm-page", "--adm-surface", "--adm-surface-muted", "--adm-hover"].flatMap((bg) => [
    ["--adm-warm-ink", bg, "text"],
    ["--adm-text", bg, "text"],
    ["--adm-text-muted", bg, "text"],
    ["--adm-accent-ink", bg, "text"],
    ["--adm-positive", bg, "text"],
    ["--adm-caution", bg, "text"],
    ["--adm-negative", bg, "text"],
    ["--adm-info", bg, "text"],
  ]),
  ["--adm-warm-ink", "--adm-warm-tint", "text"],
  // Filled controls (forest, ivory in dark) and their labels; the selected tint with its ink and text; the focus ring.
  ["--adm-on-accent", "--adm-accent", "text"],
  ["--adm-on-accent", "--adm-accent-hover", "text"],
  ["--adm-accent", "--adm-page", "ui"],
  ["--adm-accent", "--adm-surface", "ui"],
  ["--adm-accent-ink", "--adm-accent-tint", "text"],
  ["--adm-text", "--adm-accent-tint", "text"],
  ["--adm-ring", "--adm-page", "ui"],
  ["--adm-ring", "--adm-surface", "ui"],
  // Text on a hovered row of the public site (--accent) too.
  ["--foreground", "--accent", "text"],
  ["--muted-foreground", "--accent", "text"],
  ["--success", "--accent", "text"],
  // The sidebar's new-orders count: forest figures on gold.
  ["--adm-on-highlight", "--adm-highlight", "text"],
  // Macro dots in the menu editor, the dish list and the dish form: on the panel, the page (the day total) and the
  // muted panel (the portion line).
  ...["--adm-page", "--adm-surface", "--adm-surface-muted"].flatMap((bg) => [
    ["--macro-protein", bg, "ui"],
    ["--macro-fat", bg, "ui"],
    ["--macro-carbs", bg, "ui"],
  ]),
];

// ---------- reading the tokens ----------

const css = readFileSync(CSS_FILE, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Innermost blocks: { selectors, declarations }. */
function blocks(source) {
  const found = [];
  for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    // After a statement such as @import, the selector is what follows its semicolon.
    const selectors = match[1].split(";").pop().trim().split(",").map((s) => s.trim());
    const declarations = {};
    for (const decl of match[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) declarations[decl[1]] = decl[2].trim();
    found.push({ selectors, declarations });
  }
  return found;
}

const light = {};
const dark = {};
// The back office's kit tokens (--adm-*): .admin, then its dark overrides. Their var() references resolve against the
// shared tokens of the same theme, as they do in the browser (.admin is the <body>, under <html data-theme>).
const adminLight = {};
const adminDark = {};
for (const { selectors, declarations } of blocks(css)) {
  if (selectors.includes(":root") || selectors.includes("@theme")) Object.assign(light, declarations);
  if (selectors.includes(':root[data-theme="dark"]')) Object.assign(dark, declarations);
  if (selectors.includes(".admin")) Object.assign(adminLight, declarations);
  if (selectors.includes(':root[data-theme="dark"] .admin')) Object.assign(adminDark, declarations);
}
const themes = {
  light: { ...light, ...adminLight },
  dark: { ...light, ...dark, ...adminLight, ...adminDark },
};

function resolve(tokens, name, seen = new Set()) {
  if (seen.has(name)) throw new Error(`circular token ${name}`);
  seen.add(name);
  const value = tokens[name];
  if (value === undefined) throw new Error(`token ${name} not found in globals.css`);
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  if (ref) return resolve(tokens, ref[1], seen);
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) throw new Error(`token ${name} is not a hex colour: ${value}`);
  return value;
}

// ---------- WCAG 2.x ----------

function luminance(hex) {
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// ---------- the check ----------

let failures = 0;
for (const [theme, tokens] of Object.entries(themes)) {
  console.log(`\n${theme}`);
  for (const [fg, bg, kind, only] of PAIRS) {
    if (only && !only.includes(theme)) continue;
    const a = resolve(tokens, fg);
    const b = resolve(tokens, bg);
    const ratio = contrast(a, b);
    const ok = ratio >= MIN[kind];
    if (!ok) failures++;
    console.log(
      `${ok ? "  ok  " : "  FAIL"} ${ratio.toFixed(2).padStart(5)}:1  ${kind.padEnd(4)} ${fg} ${a} on ${bg} ${b}`,
    );
  }
}

if (failures) {
  console.error(`\n${failures} pair(s) under the minimum (text ${MIN.text}:1, non-text ${MIN.ui}:1).`);
  process.exit(1);
}
console.log("\nAll pairs pass.");
