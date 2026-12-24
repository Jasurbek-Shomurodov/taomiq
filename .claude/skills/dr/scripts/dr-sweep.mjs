// Design sweep for /dr: measures every screen instead of eyeballing it. Read-only: it opens pages and presses nothing.
// Runs against the account build (made-up data, local Supabase mock), never production:
//
//   E2E_ACCOUNT_PORT=5788 E2E_MOCK_PORT=5785 node scripts/e2e-server.mjs --account      (leave it running)
//   node .claude/skills/dr/scripts/dr-sweep.mjs --port 5788 --out <folder> [--site|--admin|--customer]
//        [--only /menu,/order] [--sizes 393x660,1440x900] [--themes light,dark] [--langs ru,uz,en] [--jobs 4] [--shots]
//
// A full run is long: start several at once, one per size or language, each with its own --out.
//
// Per screen × size × theme × language: page errors, sideways scroll, text cut off or overlapping, words broken between
// letters, contrast under 4.5:1 (3:1 for large text), text under 12 px, fields under 16 px on a phone (iOS zooms),
// tap targets under 44 px, controls without a name, heading order, money split over two lines, layout shift.
// Every hit is a lead: confirm it in a screenshot and in the source before calling it a finding.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const flag = (name) => process.argv.includes(`--${name}`);
const list = (name, fallback) => arg(name, fallback).split(",").filter(Boolean);

const port = arg("port", "5598");
const out = resolve(arg("out", "test-results/dr"));
const only = list("only", "");
const themes = list("themes", "light,dark");
const langs = list("langs", "ru,uz,en");
const sizes = list("sizes", "320x568,393x660,768x1024,1024x768,1440x900,2494x1289").map((s) => s.split("x").map(Number));
const all = !flag("site") && !flag("admin") && !flag("customer");
mkdirSync(out, { recursive: true });

const SITE = [
  "", "/menu", "/programs", "/programs/balance", "/goals/weight-loss", "/prices", "/quiz", "/calculator", "/delivery",
  "/faq", "/privacy", "/order", "/login", "/no-such-page",
];
const CUSTOMER = ["/account"];
const ADMIN = [
  "/", "/requests", "/orders", "/orders/new", "/deliveries", "/deliveries/noor", "/kitchen", "/kitchen/shopping", "/menu",
  "/menu/cycle", "/dishes", "/dishes/new", "/tech-cards", "/ingredients", "/ingredients/prices", "/ingredients/new",
  "/purchases", "/equipment", "/programs", "/promotions", "/customers", "/finance", "/finance/records", "/finance/close",
  "/finance/year", "/finance/payroll", "/reports", "/settings", "/team", "/audit",
];

/** The account build's made-up session (e2e/account-session.ts), accepted by the local mock only. */
function cookie(url, sid) {
  const fixture = JSON.parse(readFileSync("e2e/account-fixture.json", "utf8"));
  const b64 = (v) => Buffer.from(v).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 86_400;
  const token = [
    b64(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    b64(JSON.stringify({ sub: fixture.user.id, exp, role: "authenticated", aud: "authenticated", session_id: sid })),
    fixture.tokenSignature,
  ].join(".");
  const session = {
    access_token: token, token_type: "bearer", expires_in: 86_400, expires_at: exp, refresh_token: "e2e-refresh",
    user: { id: fixture.user.id, aud: "authenticated", role: "authenticated", email: fixture.user.email },
  };
  return { name: "sb-localhost-auth-token", value: `base64-${b64(JSON.stringify(session))}`, url };
}

/** Runs in the page. */
function audit(phone) {
  const hits = [];
  const add = (check, detail) => hits.push({ check, detail: String(detail).replace(/\s+/g, " ").slice(0, 170) });
  const id = (e) =>
    `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(" ").filter(Boolean).slice(0, 3).join(".")}`;
  const label = (e) => `${id(e)} "${(e.getAttribute("aria-label") || e.innerText || e.textContent || e.name || "").trim().slice(0, 34)}"`;
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest(".sr-only,[aria-hidden=true],[inert]");
  };
  const root = document.body;
  const everything = [...root.querySelectorAll("*")].filter((e) => !e.closest("svg") && seen(e));
  const text = everything.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
  const clippedBy = (e) => {
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") return p;
    return null;
  };

  const de = document.documentElement;
  if (de.scrollWidth > innerWidth + 1) add("sideways-scroll", `${de.scrollWidth} > ${innerWidth}`);
  for (const e of everything) {
    const r = e.getBoundingClientRect();
    if ((r.right > innerWidth + 1 || r.left < -1) && !clippedBy(e) && !e.querySelector("*")) add("past-edge", label(e));
    const c = getComputedStyle(e);
    if (e.clientWidth > 1 && e.scrollWidth > e.clientWidth + 1) {
      if (c.textOverflow === "ellipsis") add("truncated", label(e));
      else if (/hidden|clip/.test(c.overflowX) && e.matches("a,button,span,p,td,h1,h2,h3,label")) add("clipped", label(e));
      else if (/auto|scroll/.test(c.overflowX) && !e.matches("textarea,input")) add("sideways-box", label(e));
    }
  }

  // Contrast, normalised through a canvas (Tailwind emits oklab). Text on pictures and gradients is skipped.
  const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => {
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
  const lum = (c) => c.slice(0, 3).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ground = (e) => {
    const stack = [];
    for (let p = e; p; p = p.parentElement) {
      const c = getComputedStyle(p);
      if (c.backgroundImage !== "none") return null;
      const v = rgba(c.backgroundColor);
      if (v[3] > 0) stack.push(v);
      if (v[3] === 1) break;
    }
    let base = [255, 255, 255, 1];
    if (!stack.length || stack.at(-1)[3] !== 1) base = rgba(getComputedStyle(document.documentElement).backgroundColor);
    return stack.reverse().reduce((b, f) => over(f, b), base);
  };
  for (const e of text) {
    if (e.closest(":disabled,[aria-disabled=true]")) continue;
    const c = getComputedStyle(e), size = parseFloat(c.fontSize), bold = Number(c.fontWeight) >= 700;
    if (size < 12) add("tiny-text", `${size}px ${label(e)}`);
    const b = ground(e);
    if (!b) continue;
    let opacity = 1;
    for (let p = e; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
    const f = rgba(c.color); f[3] *= opacity;
    const x = lum(over(f, b)), y = lum(b), ratio = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    if (ratio < (size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5)) add("contrast", `${ratio.toFixed(2)} ${label(e)}`);
  }

  // Words broken between letters, and sums split over two lines.
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode()); ) {
    const p = n.parentElement;
    if (!p || !n.textContent.trim() || p.closest("svg,script,style") || !seen(p)) continue;
    const lines = (from, to) => {
      const r = document.createRange(); r.setStart(n, from); r.setEnd(n, to);
      return new Set([...r.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size;
    };
    for (const m of n.textContent.matchAll(/[^\s\-‐‑–—/]{3,}/g)) if (lines(m.index, m.index + m[0].length) > 1) { add("broken-word", `${m[0]} in ${id(p)}`); break; }
    for (const m of n.textContent.matchAll(/\d{1,3}(?:[\s  ]\d{3})+/g)) if (lines(m.index, m.index + m[0].length) > 1) { add("broken-sum", `${m[0]} in ${id(p)}`); break; }
  }

  // Overlapping text and controls (sticky and fixed bars are left out).
  const pinned = (e) => { for (let p = e; p; p = p.parentElement) if (/fixed|sticky|absolute/.test(getComputedStyle(p).position) && !p.matches(".adm-shell")) return true; return false; };
  const leaves = text.filter((e) => !pinned(e)).map((e) => {
    const g = document.createRange(); g.selectNodeContents(e);
    return [e, g.getBoundingClientRect()];
  });
  for (let i = 0, n = 0; i < leaves.length && n < 10; i++) for (let j = i + 1; j < Math.min(leaves.length, i + 60); j++) {
    const [a, r] = leaves[i], [b, q] = leaves[j];
    if (a.contains(b) || b.contains(a)) continue;
    const w = Math.min(r.right, q.right) - Math.max(r.left, q.left), h = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top);
    if (w > 4 && h > 6) { add("overlap", `${label(a)} × ${label(b)} ${Math.round(w)}x${Math.round(h)}`); n++; break; }
  }

  const controls = [...document.querySelectorAll("a[href],button,summary,select,textarea,input:not([type=hidden]),[role=button],[role=tab],[role=switch]")].filter(seen);
  for (const e of controls) {
    const named = e.getAttribute("aria-label") || e.getAttribute("aria-labelledby") || e.title || e.labels?.length || (!e.matches("input,select,textarea") && (e.innerText.trim() || e.querySelector("img[alt]:not([alt='']),.sr-only")));
    if (!named) add("unnamed", e.outerHTML.slice(0, 120));
    if (!phone) continue;
    const r = e.getBoundingClientRect();
    if (e.matches("input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]),select,textarea") && parseFloat(getComputedStyle(e).fontSize) < 16) add("ios-zoom", label(e));
    const inline = e.matches("a") && getComputedStyle(e).display === "inline" && [...e.parentElement.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    const box = e.matches("input[type=checkbox],input[type=radio]") ? (e.closest("label") ?? e).getBoundingClientRect() : e.matches(".card-action") ? (e.closest(".lift,.card") ?? e).getBoundingClientRect() : r;
    if (!inline && (box.height < 43.5 || box.width < 32)) add("tap-target", `${Math.round(box.width)}x${Math.round(box.height)} ${label(e)}`);
  }

  const heads = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter((h) => h.checkVisibility());
  const h1 = heads.filter((h) => h.tagName === "H1").length;
  if (h1 !== 1) add("h1-count", h1);
  heads.reduce((prev, h) => { const l = Number(h.tagName[1]); if (prev && l > prev + 1) add("heading-skip", `h${prev} → h${l} "${h.textContent.trim().slice(0, 40)}"`); return l; }, 0);
  for (const i of document.images) if (i.complete && !i.naturalWidth && seen(i)) add("broken-image", i.currentSrc || i.src);
  if (window.__cls > 0.1) add("layout-shift", window.__cls.toFixed(3));

  const count = (values) => Object.fromEntries([...values.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]));
  return { hits, height: Math.max(de.scrollHeight, document.querySelector("main")?.scrollHeight ?? 0), sizes: count(text.map((e) => getComputedStyle(e).fontSize)), radii: count(everything.map((e) => getComputedStyle(e).borderTopLeftRadius).filter((r) => r !== "0px")) };
}

const jobs = [];
for (const lang of langs) {
  const want = (p) => !only.length || only.includes(p || "/");
  if (all || flag("site")) for (const p of SITE.filter(want)) jobs.push({ area: "site", lang, path: p, url: `http://localhost:${port}/${lang}${p}` });
  if (all || flag("customer")) for (const p of CUSTOMER.filter(want)) jobs.push({ area: "customer", lang, path: p, url: `http://localhost:${port}/${lang}${p}` });
  if (all || flag("admin")) for (const p of (only.length ? only : ADMIN)) if (flag("admin") || ADMIN.includes(p)) jobs.push({ area: "admin", lang, path: p, url: `http://admin.localhost:${port}${p}` });
}

const browser = await chromium.launch();
const results = [];
for (const [width, height] of sizes) for (const theme of themes) {
  const phone = width < 768;
  // A dark pass repeats only what a theme can change: one language.
  const todo = jobs.filter((j) => theme === "light" || j.lang === langs[0]);
  await Promise.all(Array.from({ length: Number(arg("jobs", "4")) }, async () => {
    for (let job; (job = todo.shift()); ) {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: width < 1024, colorScheme: theme, reducedMotion: "no-preference", deviceScaleFactor: 1 });
      if (job.area === "admin") {
        const url = `http://admin.localhost:${port}/`;
        await context.addCookies([cookie(url, `staff-${job.lang}-orders-dr${results.length}`), { name: "admin_theme", value: theme, url }]);
      }
      if (job.area === "customer") await context.addCookies([cookie(`http://localhost:${port}/`, `dr-${results.length}`)]);
      await context.addInitScript((t) => {
        try { localStorage.setItem("taomiq-theme", t); } catch {}
        window.__cls = 0;
        new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
      }, theme);
      const page = await context.newPage();
      const entry = { ...job, size: `${width}x${height}`, theme, hits: [] };
      page.on("pageerror", (e) => entry.hits.push({ check: "page-error", detail: String(e).slice(0, 200) }));
      try {
        const res = await page.goto(job.url, { waitUntil: "networkidle", timeout: 45_000 });
        entry.status = res?.status();
        entry.landed = page.url();
        await page.evaluate(() => document.fonts.ready);
        // Scroll through once, so everything that enters on scroll has entered.
        await page.evaluate(async () => {
          const s = document.querySelector(".adm-shell main") ?? document.scrollingElement;
          for (let y = 0; y < s.scrollHeight; y += innerHeight * 0.8) { s.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
          s.scrollTo(0, 0);
        });
        // Entrances are over when no finite animation still runs (endless ones, such as shimmers, never finish).
        await page.evaluate(() => Promise.race([
          Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 1500)),
        ]).then(() => undefined));
        const r = await page.evaluate(audit, phone);
        entry.hits.push(...r.hits); entry.sizes = r.sizes; entry.radii = r.radii; entry.height = r.height;
        if (flag("shots")) {
          entry.shot = `${job.area}${(job.path || "/home").replace(/[^a-z0-9]+/gi, "_")}-${job.lang}-${width}-${theme}.jpg`;
          // The panel is pinned and only <main> scrolls: grow the window to the content for one picture of all of it.
          if (job.area === "admin") await page.setViewportSize({ width, height: Math.min(Math.max(height, r.height + 80), 5000) });
          await page.waitForTimeout(150);
          await page.screenshot({ path: join(out, entry.shot), fullPage: job.area !== "admin", type: "jpeg", quality: 70 });
        }
      } catch (e) {
        entry.hits.push({ check: "load", detail: String(e).slice(0, 200) });
      }
      results.push(entry);
      await context.close();
    }
  }));
}
await browser.close();
writeFileSync(join(out, "report.json"), JSON.stringify(results, null, 1));

const groups = new Map();
for (const r of results) for (const h of r.hits) {
  const key = `${h.check}\t${h.detail}`;
  if (!groups.has(key)) groups.set(key, new Set());
  groups.get(key).add(`${r.area}${r.path || "/"} ${r.lang} ${r.size} ${r.theme}`);
}
const lines = [`# /dr sweep: ${results.length} screens, ${groups.size} distinct leads`, ""];
for (const [key, where] of [...groups].sort((a, b) => a[0].localeCompare(b[0]) || b[1].size - a[1].size)) {
  const [check, detail] = key.split("\t");
  lines.push(`- ${check} | ${detail} | ${where.size}× ${[...where].slice(0, 3).join("; ")}`);
}
writeFileSync(join(out, "report.md"), lines.join("\n") + "\n");
const byCheck = {};
for (const key of groups.keys()) byCheck[key.split("\t")[0]] = (byCheck[key.split("\t")[0]] ?? 0) + 1;
console.log(lines[0], byCheck, `\n${join(out, "report.md")}`);
