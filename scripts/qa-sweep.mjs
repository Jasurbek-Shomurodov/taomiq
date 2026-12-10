// QA sweep (docs/plans/tap-feedback.md, slice 2). Not part of the gate: a read-only look at every public page in
// every language, both themes and two widths, and at any extra paths given (for example the back office on the
// account build). It loads pages and presses nothing that writes.
//
//   node scripts/qa-sweep.mjs --base http://localhost:5599 --out /tmp/qa [--paths /a,/b] [--no-public] [--shots]
//   --staff / --customer: sign in as the account build's made-up owner or customer (scripts/e2e-server.mjs --account).
//
// Per page: HTTP status, console and page errors, failed same-origin requests, horizontal overflow, the h1 under the
// sticky header, broken images, clipped button labels, tap targets under 44 px (phone width only) and tappable
// elements whose look does not change while pressed (CSS :active forced through the DevTools protocol).
// Writes report.json and report.md (and screenshots with --shots) into --out, and exits 1 when a page has a finding
// of the "error" kind.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const flag = (name) => process.argv.includes(`--${name}`);

const base = arg("base", "http://localhost:5599").replace(/\/$/, "");
const out = arg("out", "qa-sweep-report");
const extraPaths = (arg("paths", "") || "").split(",").filter(Boolean);
const locales = (arg("locales", "uz,ru,uzc") || "").split(",").filter(Boolean);
const shots = flag("shots");
const minTap = Number(arg("min-tap", "44"));

const PUBLIC_PATHS = [
  "",
  "/menu",
  "/menu?program=balance&kcal=1800&day=3",
  "/programs",
  "/programs/light",
  "/programs/balance",
  "/programs/protein",
  "/goals/weight-loss",
  "/goals/high-protein",
  "/goals/balanced",
  "/goals/halal",
  "/prices",
  "/quiz",
  "/calculator",
  "/delivery",
  "/faq",
  "/privacy",
  "/order",
  "/login",
];

const VIEWPORTS = [
  { name: "phone", width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
  { name: "desktop", width: 1440, height: 900, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
];
const THEMES = ["light", "dark"];

const targets = [];
if (!flag("no-public")) for (const locale of locales) for (const path of PUBLIC_PATHS) targets.push(`/${locale}${path}`);
targets.push(...extraPaths);

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const results = [];

/** Runs in the page: everything that can be read from the DOM in one pass. */
function inspect([minTapSize, checkTap]) {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) === 0) return false;
    return el.checkVisibility ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : true;
  };
  const name = (el) => {
    const text = (el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || el.getAttribute("name") || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40);
    const cls = typeof el.className === "string" ? el.className.split(/\s+/).filter(Boolean).slice(0, 3).join(".") : "";
    return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""} "${text}"`;
  };

  const findings = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > window.innerWidth + 1) {
    findings.push({ kind: "error", check: "overflow-x", detail: `${doc.scrollWidth} > ${window.innerWidth}` });
  }

  const h1 = document.querySelector("h1");
  const header = document.querySelector("header");
  if (!h1) findings.push({ kind: "warn", check: "no-h1", detail: "" });
  else if (header && visible(h1)) {
    const hb = header.getBoundingClientRect().bottom;
    const position = getComputedStyle(header).position;
    if ((position === "sticky" || position === "fixed") && h1.getBoundingClientRect().bottom <= hb && window.scrollY === 0) {
      findings.push({ kind: "error", check: "h1-under-header", detail: "" });
    }
  }
  if (window.scrollY !== 0) findings.push({ kind: "warn", check: "scrolled-on-load", detail: String(window.scrollY) });

  for (const img of document.images) {
    if (img.complete && img.naturalWidth === 0 && visible(img)) {
      findings.push({ kind: "error", check: "broken-image", detail: img.currentSrc || img.src });
    }
  }

  const tappables = [
    ...document.querySelectorAll(
      'a[href], button, summary, select, [role="button"], [role="tab"], input:not([type="hidden"]), textarea, label:has(input.sr-only)',
    ),
  ].filter((el) => visible(el) && !el.closest('[aria-hidden="true"], [inert]') && !el.disabled);

  let index = 0;
  const pressable = [];
  for (const el of tappables) {
    // A stretched link (.card-action) is tapped through its whole card.
    const r = (el.matches(".card-action") ? (el.closest(".lift, .card") ?? el) : el).getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    const sr = tag === "input" && el.classList.contains("sr-only");
    if (sr) continue;

    // Clipped labels on controls.
    if ((tag === "a" || tag === "button") && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== "visible") {
      findings.push({ kind: "warn", check: "clipped-label", detail: name(el) });
    }

    if (checkTap) {
      // A link inside running text is exempt (WCAG 2.5.8, inline exception).
      const inline =
        tag === "a" &&
        getComputedStyle(el).display.startsWith("inline") &&
        el.parentElement &&
        [...el.parentElement.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
      const text = tag === "input" || tag === "textarea" || tag === "select";
      // Height is the dimension a thumb misses; a short word may be narrower than it is tall, down to 32 px.
      const small = text ? r.height < minTapSize - 0.5 : r.height < minTapSize - 0.5 || r.width < 32;
      if (small && !inline) {
        findings.push({
          kind: "warn",
          check: "tap-target",
          detail: `${name(el)} ${Math.round(r.width)}×${Math.round(r.height)}`,
        });
      }
    }

    // A stretched link presses its card through :has(), which a forced pseudo-state does not reach; the real press is
    // asserted in e2e/tap-feedback.spec.ts.
    if (tag !== "input" && tag !== "textarea" && tag !== "select" && !el.matches(".card-action")) {
      el.setAttribute("data-qa-press", String(index));
      pressable.push({ i: index, name: name(el) });
      index += 1;
    }
  }
  return { findings, pressable };
}

const pressStyle = (i) => {
  const el = document.querySelector(`[data-qa-press="${i}"]`);
  if (!el) return null;
  const read = (node) => {
    const s = getComputedStyle(node);
    return [s.scale, s.translate, s.opacity, s.backgroundColor, s.color, s.borderColor, s.filter, s.boxShadow, s.transform].join("|");
  };
  // The press may show on the control or on the visible span inside it (radio cards).
  // ... or on the card around a stretched link.
  const around = [];
  for (let up = el.parentElement, n = 0; up && n < 5; up = up.parentElement, n += 1) around.push(up);
  return [read(el), ...[...el.children].slice(0, 4).map(read), ...around.map(read)].join("#");
};

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.isMobile,
      hasTouch: viewport.hasTouch,
      deviceScaleFactor: viewport.deviceScaleFactor,
      colorScheme: theme,
      reducedMotion: "no-preference",
    });
    if (flag("staff") || flag("customer")) {
      // The account build's made-up session (e2e/account-session.ts), accepted by the local Supabase mock only.
      const fixture = JSON.parse(readFileSync(new URL("../e2e/account-fixture.json", import.meta.url), "utf8"));
      const b64 = (value) => Buffer.from(value).toString("base64url");
      const exp = Math.floor(Date.now() / 1000) + 86_400;
      const sid = flag("staff") ? `staff-qa-${Date.now()}` : "e2e";
      const token = [
        b64(JSON.stringify({ alg: "HS256", typ: "JWT" })),
        b64(JSON.stringify({ sub: fixture.user.id, exp, role: "authenticated", aud: "authenticated", session_id: sid })),
        fixture.tokenSignature,
      ].join(".");
      const session = {
        access_token: token,
        token_type: "bearer",
        expires_in: 86_400,
        expires_at: exp,
        refresh_token: "e2e-refresh",
        user: { id: fixture.user.id, aud: "authenticated", role: "authenticated", email: fixture.user.email },
      };
      await context.addCookies([{ name: "sb-localhost-auth-token", value: `base64-${b64(JSON.stringify(session))}`, url: base + "/" }]);
    }
    await context.addInitScript((t) => {
      try {
        localStorage.setItem("taomiq-theme", t);
        document.cookie = `admin_theme=${t}; Path=/`;
      } catch {}
    }, theme);

    for (const path of targets) {
      const page = await context.newPage();
      const entry = { path, viewport: viewport.name, theme, findings: [] };
      const add = (kind, check, detail) => entry.findings.push({ kind, check, detail });
      page.on("console", (m) => {
        if (m.type() === "error") add("error", "console", m.text().slice(0, 300));
      });
      page.on("pageerror", (e) => add("error", "pageerror", String(e).slice(0, 300)));
      page.on("response", (r) => {
        if (r.status() >= 400 && r.url().startsWith(base) && r.request().resourceType() !== "document") {
          add("error", "request", `${r.status()} ${r.url().replace(base, "")}`);
        }
      });

      try {
        const response = await page.goto(base + path, { waitUntil: "networkidle", timeout: 45_000 });
        entry.status = response?.status() ?? 0;
        entry.finalUrl = page.url().replace(base, "");
        if (entry.status >= 400) add(entry.status === 404 ? "info" : "error", "status", String(entry.status));

        if (entry.status < 400) {
          await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important}" });
          const { findings, pressable } = await page.evaluate(inspect, [minTap, viewport.name === "phone"]);
          entry.findings.push(...findings);
          entry.tappables = pressable.length;

          // Press look: force :active on each tappable and compare its computed look with the resting one.
          const cdp = await context.newCDPSession(page);
          await cdp.send("DOM.enable");
          await cdp.send("CSS.enable");
          const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
          const dead = new Map();
          for (const item of pressable.slice(0, 150)) {
            const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: `[data-qa-press="${item.i}"]` });
            if (!nodeId) continue;
            const rest = await page.evaluate(pressStyle, item.i);
            // A real press makes the element and its ancestors :active.
            const chain = [nodeId];
            for (let up = 1; up <= 5; up += 1) {
              const sel = `${":has(> ".repeat(up)}[data-qa-press="${item.i}"]${")".repeat(up)}`;
              const found = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: sel }).catch(() => null);
              if (found?.nodeId) chain.push(found.nodeId);
            }
            for (const id of chain) await cdp.send("CSS.forcePseudoState", { nodeId: id, forcedPseudoClasses: ["active"] });
            const pressed = await page.evaluate(pressStyle, item.i);
            for (const id of chain) await cdp.send("CSS.forcePseudoState", { nodeId: id, forcedPseudoClasses: [] });
            if (rest === pressed) dead.set(item.name, (dead.get(item.name) ?? 0) + 1);
          }
          for (const [n, count] of dead) add("warn", "no-press-state", count > 1 ? `${n} ×${count}` : n);
          await cdp.detach();

          if (shots) {
            const file = `${path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "root"}-${viewport.name}-${theme}.jpg`;
            await page.screenshot({ path: join(out, file), fullPage: true, type: "jpeg", quality: 60 });
            entry.shot = file;
          }
        }
      } catch (error) {
        add("error", "load", String(error).slice(0, 300));
      }
      results.push(entry);
      await page.close();
    }
    await context.close();
  }
}
await browser.close();

writeFileSync(join(out, "report.json"), JSON.stringify(results, null, 2));

// Markdown: findings grouped by check, then by detail, with the pages they were seen on.
const groups = new Map();
for (const r of results) {
  for (const f of r.findings) {
    const key = `${f.kind}\u0000${f.check}\u0000${f.detail}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(`${r.path} (${r.viewport}, ${r.theme})`);
  }
}
const lines = [`# QA sweep · ${base}`, "", `${results.length} page loads, ${groups.size} distinct findings.`, ""];
const order = { error: 0, warn: 1, info: 2 };
for (const [key, pages] of [...groups].sort((a, b) => order[a[0].split("\u0000")[0]] - order[b[0].split("\u0000")[0]] || b[1].length - a[1].length)) {
  const [kind, check, detail] = key.split("\u0000");
  const unique = [...new Set(pages)];
  lines.push(`- **${kind} · ${check}** ${detail} — ${unique.length} page loads, e.g. ${unique.slice(0, 3).join("; ")}`);
}
writeFileSync(join(out, "report.md"), lines.join("\n") + "\n");
console.log(lines.slice(0, 4).join("\n"));
console.log(`Report: ${join(out, "report.md")}`);
process.exit([...groups.keys()].some((k) => k.startsWith("error")) ? 1 : 0);
