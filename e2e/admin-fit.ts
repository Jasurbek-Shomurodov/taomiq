/**
 * "Every element shown in full, and lined up" (docs/plans/admin-ux-pass.md, slice 5): what the back office's phone
 * pass (e2e/admin-iphone.spec.ts) and its wide-window pass (e2e/admin-layout.spec.ts) both read from a settled page.
 * One function, run in the page (page.evaluate(inspectFit)): it is serialised, so it uses nothing from this file.
 *
 * - cut: a visible element with its own words whose box clips them sideways without scrolling (an ellipsis), a field
 *   whose value is wider than the field, a placeholder wider than its empty field.
 * - clamped: words cut downwards by a line clamp or a fixed height. The page intro on a phone is the one fold that
 *   stays (.adm-intro: two lines and a "more" toggle).
 * - scrollers: a box inside <main> that scrolls sideways and is not declared (`data-scroll-x`: the menu's level
 *   strip, the purchases sheet, the money-flow chart). The page tabs in the top bar are outside <main>.
 * - headings: a column of a drawn table whose header and cells are aligned differently.
 * - offCentre: controls that share a row (fields, buttons, switches of one flex row or grid) whose centre lines are
 *   more than 2 px apart, and fields or buttons of one row that differ in height.
 * - fieldRows: labelled fields side by side (the children of one grid) whose fields do not start on one line.
 * - insets: a flush panel whose head, rows and table do not start their words at one distance from its edge.
 * - title: the top-bar title: whole or not, and how many lines it takes.
 */
export type FitReport = {
  cut: string[];
  clamped: string[];
  scrollers: string[];
  headings: string[];
  offCentre: string[];
  fieldRows: string[];
  insets: string[];
  title: { text: string; whole: boolean; lines: number; insideBar: boolean };
};

export function inspectFit(): FitReport {
  const main = document.querySelector<HTMLElement>("main")!;
  const shell = document.querySelector<HTMLElement>(".adm-shell") ?? document.body;
  const shown = (el: Element) => {
    const box = el.getBoundingClientRect();
    return box.width >= 1 && box.height >= 1 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  };
  /**
   * Visually hidden (sr-only, a bar button's label on a phone): a 1 px box, there for screen readers only. A box that
   * is `display: contents` has no size of its own and hides nothing.
   */
  const hidden = (el: Element) => {
    for (let up: Element | null = el; up && up !== document.body; up = up.parentElement) {
      const box = up.getBoundingClientRect();
      if (box.width <= 1.5 && box.height <= 1.5 && getComputedStyle(up).display !== "contents") return true;
    }
    return false;
  };
  const name = (el: Element) => {
    const field = el as HTMLInputElement;
    const text = ((el as HTMLElement).innerText || field.value || field.placeholder || el.getAttribute("aria-label") || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40);
    const classes = String(el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean).slice(0, 3).join(".");
    return `${el.tagName.toLowerCase()}${classes ? `.${classes}` : ""} "${text}"`;
  };
  const scrolls = (value: string) => value === "auto" || value === "scroll";
  const pen = document.createElement("canvas").getContext("2d")!;
  const textWidth = (text: string, style: CSSStyleDeclaration) => {
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return pen.measureText(text).width;
  };

  const cut: string[] = [];
  const clamped: string[] = [];
  const scrollers: string[] = [];
  for (const el of Array.from(shell.querySelectorAll<HTMLElement>("*"))) {
    if (!shown(el) || el.closest('[aria-hidden="true"], [inert], svg') || hidden(el)) continue;
    const style = getComputedStyle(el);
    const tag = el.tagName;
    const ownText = Array.from(el.childNodes).some((node) => node.nodeType === 3 && (node.textContent ?? "").trim().length > 0);
    if (ownText && tag !== "TEXTAREA" && style.overflowX !== "visible" && !scrolls(style.overflowX) && el.scrollWidth > el.clientWidth + 1) {
      cut.push(`${name(el)}: ${el.scrollWidth} px of words in ${el.clientWidth} px`);
    }
    if (tag === "INPUT") {
      const field = el as HTMLInputElement;
      if (!["checkbox", "radio", "file", "hidden", "range"].includes(field.type)) {
        if (field.value && field.scrollWidth > field.clientWidth + 1) {
          cut.push(`${name(el)}: the value needs ${field.scrollWidth} px of ${field.clientWidth} px`);
        }
        // The box less its border and padding (an input's clientWidth is not the same thing in every engine).
        const room =
          field.getBoundingClientRect().width -
          parseFloat(style.borderLeftWidth) -
          parseFloat(style.borderRightWidth) -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight);
        if (!field.value && field.placeholder && textWidth(field.placeholder, style) > room + 1) {
          cut.push(`${name(el)}: the placeholder needs ${Math.round(textWidth(field.placeholder, style))} px of ${Math.round(room)} px`);
        }
      }
    }
    if (ownText && tag !== "TEXTAREA" && style.overflowY === "hidden" && el.scrollHeight > el.clientHeight + 2 && !el.closest(".adm-intro")) {
      clamped.push(`${name(el)}: ${el.scrollHeight} px of words in ${el.clientHeight} px`);
    }
    if (el !== main && main.contains(el) && scrolls(style.overflowX) && el.scrollWidth > el.clientWidth + 1 && !el.closest("[data-scroll-x]")) {
      scrollers.push(`${name(el)}: ${el.scrollWidth} px in ${el.clientWidth} px`);
    }
  }

  // Tables that are drawn as tables (a stacked table has no columns; a chart's table for screen readers is a 1 px box).
  const headings: string[] = [];
  const side = (el: Element) => getComputedStyle(el).textAlign.replace("-webkit-", "").replace("start", "left").replace("end", "right");
  for (const table of Array.from(main.querySelectorAll("table"))) {
    if (!shown(table) || hidden(table) || getComputedStyle(table).display !== "table") continue;
    const head = table.querySelector("thead tr");
    if (!head) continue;
    const seen = new Set<string>();
    for (const row of Array.from(table.querySelectorAll("tbody tr"))) {
      Array.from(head.children).forEach((th, i) => {
        const cell = row.children[i] as HTMLTableCellElement | undefined;
        const words = (th as HTMLElement).innerText.trim();
        if (!cell || !words || !shown(th) || !shown(cell) || (th as HTMLTableCellElement).colSpan !== 1 || cell.colSpan !== 1) return;
        if (side(th) !== side(cell) && !seen.has(words)) {
          seen.add(words);
          headings.push(`"${words.slice(0, 30)}": header ${side(th)}, cells ${side(cell)}`);
        }
      });
    }
  }

  // Controls of one row. A tick, a switch and a radio have their own rows (kit/CheckRow.tsx, SwitchRow.tsx); the "?"
  // beside a label (finance/HelpButton.tsx) belongs to its label's line; a date field's calendar button is inside it.
  const CONTROL =
    "input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not(.adm-date-native), select, button, a.adm-btn, label.adm-btn, span.adm-btn, .adm-segmented";
  const controls = Array.from(main.querySelectorAll<HTMLElement>(CONTROL)).filter(
    (el) =>
      shown(el) &&
      !hidden(el) &&
      !el.closest('[aria-hidden="true"], [inert], .adm-segmented > *, .adm-tabs, .adm-intro, [role=listbox], [role=dialog]') &&
      !el.matches(".adm-date-btn, .adm-check-hit, button.inline-grid.size-7.rounded-full"),
  );
  const rows = new Map<Element, Set<HTMLElement>>();
  for (const el of controls) {
    // The nearest flex row or grid that holds another control.
    for (let up = el.parentElement; up && up !== main; up = up.parentElement) {
      const style = getComputedStyle(up);
      const isRow = (style.display.includes("flex") && !style.flexDirection.startsWith("column")) || style.display.includes("grid");
      if (!isRow) continue;
      const mates = controls.filter((other) => other !== el && up.contains(other));
      if (mates.length === 0) continue;
      const set = rows.get(up) ?? new Set<HTMLElement>();
      set.add(el);
      for (const mate of mates) set.add(mate);
      rows.set(up, set);
      break;
    }
  }
  const offCentre: string[] = [];
  const kind = (el: Element) => (el.matches("input, select") ? "field" : el.matches(".adm-segmented") ? "switch" : el.matches(".adm-btn-icon") ? "icon" : "button");
  const told = new Set<string>();
  for (const [row, set] of rows) {
    const items = Array.from(set)
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .sort((a, b) => a.box.top - b.box.top);
    // The lines of the row as drawn: controls whose heights overlap by more than half of the shorter one.
    const lines: (typeof items)[] = [];
    for (const item of items) {
      const line = lines.find((group) =>
        group.some((other) => Math.min(other.box.bottom, item.box.bottom) - Math.max(other.box.top, item.box.top) > Math.min(other.box.height, item.box.height) * 0.5),
      );
      if (line) line.push(item);
      else lines.push([item]);
    }
    for (const line of lines) {
      if (line.length < 2) continue;
      const key = line.map((item) => `${Math.round(item.box.left)},${Math.round(item.box.top)}`).sort().join("|");
      if (told.has(key)) continue;
      told.add(key);
      const centres = line.map((item) => item.box.top + item.box.height / 2);
      const drawn = line.map((item) => `${kind(item.el)} ${Math.round(item.box.height)} px at ${Math.round(item.box.top + item.box.height / 2)}`).join(", ");
      if (Math.max(...centres) - Math.min(...centres) > 2) {
        offCentre.push(`${name(row).slice(0, 70)}: ${drawn}`);
        continue;
      }
      for (const like of ["field", "button"]) {
        const heights = line.filter((item) => kind(item.el) === like).map((item) => item.box.height);
        if (heights.length > 1 && Math.max(...heights) - Math.min(...heights) > 2) offCentre.push(`${name(row).slice(0, 70)}: uneven ${like}s, ${drawn}`);
      }
    }
  }

  // Labelled fields side by side: the fields start on one line.
  const FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not(.adm-date-native), select, textarea";
  const fieldRows: string[] = [];
  for (const grid of Array.from(main.querySelectorAll<HTMLElement>("*"))) {
    if (!shown(grid)) continue;
    const cells = Array.from(grid.children).filter((child) => shown(child) && child.matches(".adm-label, label") && child.querySelector(FIELD));
    if (cells.length < 2) continue;
    const placed = cells
      .map((cell) => {
        const field = Array.from(cell.querySelectorAll<HTMLElement>(FIELD)).find(shown);
        return field ? { top: cell.getBoundingClientRect().top, field: field.getBoundingClientRect().top } : null;
      })
      .filter((item) => item !== null);
    const lines: (typeof placed)[] = [];
    for (const item of placed) {
      const line = lines.find((group) => Math.abs(group[0].top - item.top) < 6);
      if (line) line.push(item);
      else lines.push([item]);
    }
    for (const line of lines) {
      const tops = line.map((item) => item.field);
      if (line.length > 1 && Math.max(...tops) - Math.min(...tops) > 2) {
        fieldRows.push(`${name(grid).slice(0, 70)}: fields start at ${tops.map(Math.round).join(", ")}`);
      }
    }
  }

  // A flush panel: its head, its first row and its table's first column start their words at one inset, measured as
  // drawn (the box's left edge plus its padding, from the panel's inner edge). A tick column has its own inset.
  const insets: string[] = [];
  for (const panel of Array.from(main.querySelectorAll<HTMLElement>(".adm-panel-flush"))) {
    if (!shown(panel)) continue;
    const edge = panel.getBoundingClientRect().left + parseFloat(getComputedStyle(panel).borderLeftWidth);
    const starts = new Map<string, number>();
    const note = (what: string, el: Element | null | undefined) => {
      if (el && shown(el)) starts.set(what, Math.round(el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft) - edge));
    };
    note("head", panel.querySelector(":scope > .adm-panel-head"));
    const row = panel.querySelector(":scope > .adm-row, :scope > ul > .adm-row, :scope > ol > .adm-row");
    // A row that is a link pads the link, not the row.
    note("row", row && row.firstElementChild?.matches("a") && parseFloat(getComputedStyle(row).paddingLeft) === 0 ? row.firstElementChild : row);
    for (const table of Array.from(panel.querySelectorAll(":scope > table, :scope > .overflow-x-auto > table"))) {
      if (!shown(table)) continue;
      note("table", table.querySelector("tbody > tr > :first-child:not([data-cell=tick])"));
      // Drawn as a table, every row's last cell ends its words at one line (a row with one more, hidden, cell did not).
      if (getComputedStyle(table).display !== "table") continue;
      const ends = new Set<number>();
      for (const tr of Array.from(table.querySelectorAll(":scope > thead > tr, :scope > tbody > tr"))) {
        const last = Array.from(tr.children).filter(shown).pop();
        if (last) ends.add(Math.round(last.getBoundingClientRect().right - parseFloat(getComputedStyle(last).paddingRight)));
      }
      if (ends.size > 1 && Math.max(...ends) - Math.min(...ends) > 1) {
        insets.push(`${name(panel).slice(0, 60)}: rows end at ${Array.from(ends).sort((x, y) => x - y).join(", ")} px`);
      }
    }
    const values = Array.from(starts.values());
    if (values.length > 1 && Math.max(...values) - Math.min(...values) > 1) {
      insets.push(`${name(panel).slice(0, 60)}: ${Array.from(starts, ([what, at]) => `${what} ${at} px`).join(", ")}`);
    }
  }

  // The top-bar title: every character inside what the bar shows of it, on one line or two.
  const heading = document.querySelector<HTMLElement>(".adm-topbar-title")!;
  const bar = document.querySelector<HTMLElement>(".adm-topbar")!.getBoundingClientRect();
  let whole = true;
  const centres: number[] = [];
  const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const holder = node.parentElement!;
    if (!(node.textContent ?? "").trim() || !shown(holder) || hidden(holder)) continue;
    for (let up: HTMLElement | null = holder; up && up !== heading.parentElement; up = up.parentElement) {
      const style = getComputedStyle(up);
      if (style.overflowX !== "visible" && up.scrollWidth > up.clientWidth + 1) whole = false;
      if (style.overflowY !== "visible" && up.scrollHeight > up.clientHeight + 2) whole = false;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const box of Array.from(range.getClientRects())) if (box.width > 1) centres.push(box.top + box.height / 2);
  }
  centres.sort((a, b) => a - b);
  const lineHeight = parseFloat(getComputedStyle(heading).lineHeight) || parseFloat(getComputedStyle(heading).fontSize) * 1.2;
  let lines = 0;
  let last = -Infinity;
  for (const centre of centres) {
    if (centre - last > lineHeight * 0.6) lines += 1;
    last = centre;
  }
  const box = heading.getBoundingClientRect();
  const title = {
    text: heading.innerText.replace(/\s+/g, " ").trim(),
    whole,
    lines,
    insideBar: box.top >= bar.top - 1 && box.bottom <= bar.bottom + 1 && box.right <= bar.right + 1,
  };

  return { cut, clamped, scrollers, headings, offCentre, fieldRows, insets, title };
}
