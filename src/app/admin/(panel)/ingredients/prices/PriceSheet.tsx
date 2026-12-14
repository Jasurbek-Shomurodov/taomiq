"use client";

import { CircleCheck, TriangleAlert, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, type Locale } from "@/i18n/config";
import { savePrices } from "@/lib/admin/ingredient-actions";
import { PRICE_SHEET_MAX, formatChangeDay, readPrice, type PriceChange } from "@/lib/admin/ingredients";
import type { IngredientIconKey, IngredientIconTone } from "@/lib/ingredient-icons";
import { EmptyState } from "../../../kit/EmptyState";
import { IngredientIconChip } from "../../../kit/IconPicker";
import { Panel } from "../../../kit/Panel";
import { TopBarActions } from "../../../shell/TopBarSlot";

/** One ingredient in use, as the sheet needs it; the server page builds these. */
export type PriceRow = {
  id: string;
  title: string;
  subtitle: string;
  categoryId: string;
  icon: IngredientIconKey;
  iconTone: IngredientIconTone;
  /** The unit's short label ("кг"). */
  unit: string;
  /** The saved usual price, whole UZS per unit; null when there is none. */
  price: number | null;
  /** When the price last really changed (an ISO timestamp); null when it never has or the read failed. */
  changedAt: string | null;
};

export type PriceGroup = { id: string; name: string; icon: IngredientIconKey; iconTone: IngredientIconTone };

const shown = (price: number | null) => (price === null ? "" : formatSum(price));

type Message = { tone: "positive" | "negative"; text: string };

/**
 * The price sheet: the ingredients in use grouped by category, one price field per ingredient ("сум / кг"). Tab and
 * Enter move down the column; a changed row is tinted and marked; one Save (in the top bar and in the bar that stays
 * at the bottom of the screen) writes every change at once, or nothing. A refused save keeps everything typed and
 * marks the rows the database refused. While anything is unsaved, every same-site link asks first and closing or
 * reloading the tab gets the browser's own question.
 *
 * All / Without price filters by the saved price, so a row does not disappear while its price is being typed.
 */
export function PriceSheet({
  rows,
  groups,
  initialMissing,
  locale,
}: {
  rows: PriceRow[];
  groups: PriceGroup[];
  initialMissing: boolean;
  locale: Locale;
}) {
  const router = useRouter();
  const t = getAdminDictionary(locale);
  const ti = t.ingredients;
  const tp = ti.prices;

  // What the database holds (updated after a save) and what is typed now.
  const [saved, setSaved] = useState<Record<string, number | null>>(() =>
    Object.fromEntries(rows.map((row) => [row.id, row.price])),
  );
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map((row) => [row.id, shown(row.price)])),
  );
  // When each price last changed: from the server, and "now" for the rows a save here changed.
  const [changedAt, setChangedAt] = useState<Record<string, string | null>>(() =>
    Object.fromEntries(rows.map((row) => [row.id, row.changedAt])),
  );
  const [missing, setMissing] = useState(initialMissing);
  const [refused, setRefused] = useState<Set<string>>(() => new Set());
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, startTransition] = useTransition();
  const sheetRef = useRef<HTMLDivElement>(null);

  const parsed = (id: string) => readPrice(values[id] ?? "");
  const invalid = rows.filter((row) => parsed(row.id) === "invalid").map((row) => row.id);
  const changed: PriceChange[] = [];
  for (const row of rows) {
    const price = parsed(row.id);
    if (price !== "invalid" && price !== (saved[row.id] ?? null)) changed.push({ id: row.id, price });
  }
  const dirty = changed.length > 0 || invalid.length > 0;

  const noPrice = rows.filter((row) => (saved[row.id] ?? null) === null).length;
  const visible = missing ? rows.filter((row) => (saved[row.id] ?? null) === null) : rows;
  const byGroup = new Map<string, PriceRow[]>();
  for (const row of visible) byGroup.set(row.categoryId, [...(byGroup.get(row.categoryId) ?? []), row]);
  const known = new Set(groups.map((group) => group.id));
  const orphans = visible.filter((row) => !known.has(row.categoryId));
  const visibleGroups = [
    ...groups.filter((group) => byGroup.has(group.id)).map((group) => ({ ...group, rows: byGroup.get(group.id) ?? [] })),
    ...(orphans.length
      ? [{ id: "", name: "—", icon: "basket" as const, iconTone: "neutral" as const, rows: orphans }]
      : []),
  ];

  // ---------- leaving with unsaved prices ----------
  const [target, setTarget] = useState<string | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!dirty) return;
    // Capture phase on the document, ahead of next/link: a plain left click on a same-site link to another address.
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if ((anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      returnFocus.current = anchor;
      setTarget(`${url.pathname}${url.search}${url.hash}`);
    }
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty]);

  function leave() {
    if (!target) return;
    const href = target;
    setTarget(null);
    // The person chose to drop the changes: nothing is unsaved any more, so the guard lets this navigation through.
    setValues(Object.fromEntries(rows.map((row) => [row.id, shown(saved[row.id] ?? null)])));
    router.push(href);
  }

  /** All or only the ingredients without a saved price; kept in the address (no server round trip). */
  function setFilter(next: boolean) {
    setMissing(next);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("price", "missing");
    else url.searchParams.delete("price");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }

  // ---------- editing ----------
  function setValue(id: string, value: string) {
    setValues((previous) => ({ ...previous, [id]: value }));
    if (refused.has(id)) {
      const next = new Set(refused);
      next.delete(id);
      setRefused(next);
    }
    if (message?.tone === "positive") setMessage(null);
  }

  /** A valid price is shown with its thousands spaced ("12 500") once the field is left. */
  function tidy(id: string) {
    const price = parsed(id);
    if (typeof price === "number") setValues((previous) => ({ ...previous, [id]: formatSum(price) }));
  }

  /** Enter goes to the next price, as Tab does (the phone keyboard's "next" key sends Enter). */
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const fields = Array.from(sheetRef.current?.querySelectorAll<HTMLInputElement>("input[data-price]") ?? []);
    const next = fields[fields.indexOf(event.currentTarget) + 1];
    if (next) next.focus();
    else event.currentTarget.blur();
  }

  function discard() {
    setValues(Object.fromEntries(rows.map((row) => [row.id, shown(saved[row.id] ?? null)])));
    setRefused(new Set());
    setMessage(null);
  }

  function focusRow(id: string) {
    sheetRef.current?.querySelector<HTMLInputElement>(`input[data-price="${id}"]`)?.focus();
  }

  function save() {
    if (pending) return;
    if (invalid.length > 0) {
      setMessage({ tone: "negative", text: tp.invalid });
      focusRow(invalid[0]);
      return;
    }
    if (changed.length === 0) return;
    if (changed.length > PRICE_SHEET_MAX) {
      setMessage({ tone: "negative", text: tp.tooMany(PRICE_SHEET_MAX) });
      return;
    }
    const sent = changed;
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof savePrices>>;
      try {
        result = await savePrices(sent);
      } catch {
        result = { error: tp.failed };
      }
      if (result.error) {
        setRefused(new Set(result.invalid ?? []));
        setMessage({ tone: "negative", text: result.error });
        if (result.invalid?.[0]) focusRow(result.invalid[0]);
        return;
      }
      const applied = Object.fromEntries(sent.map((change) => [change.id, change.price]));
      setSaved((previous) => ({ ...previous, ...applied }));
      const now = new Date().toISOString();
      setChangedAt((previous) => ({
        ...previous,
        ...Object.fromEntries(
          sent.filter((change) => change.price !== (saved[change.id] ?? null)).map((change) => [change.id, now]),
        ),
      }));
      setValues((previous) => ({
        ...previous,
        ...Object.fromEntries(sent.map((change) => [change.id, shown(change.price)])),
      }));
      setRefused(new Set());
      setMessage({ tone: "positive", text: tp.saved(result.changed ?? sent.length) });
    });
  }

  const saveButton = (variant: string) => (
    <button
      type="button"
      onClick={save}
      disabled={pending || !dirty}
      aria-busy={pending || undefined}
      className={`adm-btn ${variant}`}
    >
      {pending ? tp.saving : tp.save}
      {!pending && changed.length > 0 && <span className="adm-count tabular-nums">{changed.length}</span>}
    </button>
  );

  return (
    <>
      {/* On a phone the bar's title needs the room: Save is in the bottom bar, which shows once something changed. */}
      <TopBarActions>{saveButton("adm-btn-primary max-sm:hidden")}</TopBarActions>

      {rows.length > 0 && (
        <div role="group" aria-label={tp.filterAria} className="adm-segmented w-fit">
          <button type="button" aria-pressed={!missing} onClick={() => setFilter(false)}>
            {ti.nutrition.filterAll}
            <span className="adm-count">{rows.length}</span>
          </button>
          <button type="button" aria-pressed={missing} onClick={() => setFilter(true)}>
            {ti.filterNoPrice}
            <span className="adm-count">{noPrice}</span>
          </button>
        </div>
      )}

      <div ref={sheetRef} className="grid gap-5">
        {rows.length === 0 ? (
          <Panel>
            <EmptyState icon={CircleCheck}>{tp.empty}</EmptyState>
          </Panel>
        ) : visible.length === 0 ? (
          <Panel>
            <EmptyState
              icon={CircleCheck}
              action={
                <button type="button" onClick={() => setFilter(false)} className="adm-btn adm-btn-outline">
                  {ti.nutrition.filterAll}
                </button>
              }
            >
              {tp.emptyMissing}
            </EmptyState>
          </Panel>
        ) : (
          visibleGroups.map((group) => (
            <Panel
              key={group.id || "none"}
              flush
              title={
                <span className="flex items-center gap-2.5">
                  <IngredientIconChip icon={group.icon} tone={group.iconTone} />
                  <span className="min-w-0">{group.name}</span>
                  <span className="adm-count tabular-nums">{group.rows.length}</span>
                </span>
              }
            >
              <ul>
                {group.rows.map((row) => {
                  const price = parsed(row.id);
                  const bad = price === "invalid" || refused.has(row.id);
                  const isChanged = price !== "invalid" && price !== (saved[row.id] ?? null);
                  const errorId = `price-error-${row.id}`;
                  const lastChanged = changedAt[row.id] ? formatChangeDay(changedAt[row.id] ?? "", locale) : "";
                  return (
                    // The names are shown whole (docs/plans/admin-ux-pass.md, A1): on a phone they take the row beside the
                    // icon and the price field sits under them, from their left edge; from sm up it is one line again.
                    <li
                      key={row.id}
                      data-changed={isChanged || undefined}
                      className={`adm-row grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:flex sm:px-5 sm:py-2 ${isChanged ? "bg-adm-warm-tint" : ""}`}
                    >
                      <IngredientIconChip icon={row.icon} tone={row.iconTone} size="sm" />
                      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                        <p className="font-semibold text-adm-text">{row.title}</p>
                        <p className="text-[16px] text-adm-muted">
                          {isChanged ? (
                            <span className="font-medium text-adm-warm-ink">{tp.changedMark}</span>
                          ) : (
                            <>
                              {row.subtitle}
                              {lastChanged && (
                                <span data-testid="price-changed-at">
                                  {row.subtitle ? " · " : ""}
                                  {tp.lastChanged(lastChanged)}
                                </span>
                              )}
                            </>
                          )}
                        </p>
                        {bad && (
                          <p id={errorId} className="text-[16px] font-medium text-adm-negative">
                            {tp.rowInvalid}
                          </p>
                        )}
                      </div>
                      <label className="col-start-2 flex min-w-0 items-center gap-2 sm:shrink-0">
                        <input
                          data-price={row.id}
                          value={values[row.id] ?? ""}
                          onChange={(event) => setValue(row.id, event.target.value)}
                          onBlur={() => tidy(row.id)}
                          onKeyDown={onKeyDown}
                          inputMode="numeric"
                          enterKeyHint="next"
                          autoComplete="off"
                          maxLength={20}
                          aria-label={tp.fieldLabel(row.title, row.unit)}
                          aria-invalid={bad || undefined}
                          aria-describedby={bad ? errorId : undefined}
                          className="adm-input min-h-11 min-w-0 flex-1 text-right font-normal tabular-nums sm:w-36 sm:flex-none"
                        />
                        <span aria-hidden="true" className="text-[16px] leading-tight text-adm-muted max-sm:min-w-[6.5rem] max-sm:whitespace-nowrap sm:w-14">
                          {tp.perUnit(row.unit)}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          ))
        )}
      </div>

      {(dirty || message) && (
        <div className="adm-panel sticky bottom-3 z-10 flex flex-wrap items-center gap-3 shadow-[var(--adm-shadow-lift)]">
          <div className="min-w-0 flex-1" aria-live="polite">
            {message ? (
              <p
                role={message.tone === "negative" ? "alert" : undefined}
                className={`flex items-start gap-2 text-sm font-medium ${message.tone === "negative" ? "text-adm-negative" : "text-adm-positive"}`}
              >
                {message.tone === "negative" ? (
                  <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                )}
                {message.text}
              </p>
            ) : (
              <p className="text-sm font-medium tabular-nums text-adm-text">{tp.unsaved(changed.length + invalid.length)}</p>
            )}
          </div>
          {dirty && (
            <button type="button" onClick={discard} disabled={pending} className="adm-btn adm-btn-ghost adm-btn-sm">
              <Undo2 aria-hidden="true" />
              <span className="max-sm:sr-only">{tp.discard}</span>
            </button>
          )}
          {dirty && saveButton("adm-btn-outline max-sm:hidden")}
          {dirty && saveButton("adm-btn-primary sm:hidden")}
        </div>
      )}

      <AlertDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      >
        <AlertDialogContent
          onOverlayClick={() => setTarget(null)}
          finalFocus={() => {
            const el = returnFocus.current;
            return el && el.isConnected && el.getClientRects().length > 0 ? el : true;
          }}
          className="rounded-adm-dialog border border-adm-border bg-adm-surface text-adm-text"
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="font-sans text-lg font-semibold text-adm-text">{tp.leaveTitle}</AlertDialogTitle>
            <AlertDialogDescription className="text-adm-muted">{tp.leaveText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-adm-btn border-adm-border px-4 py-0 text-sm text-adm-text">
              {tp.stay}
            </AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={leave} className="rounded-adm-btn px-4 py-0 text-sm">
              {tp.leave}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
