"use client";

import { ExternalLink, LoaderCircle, RefreshCw } from "lucide-react";
import { useId, useMemo, useRef, useState, useSyncExternalStore, useTransition, type InputHTMLAttributes, type ReactNode } from "react";
import { ConfirmDialog } from "@/app/admin/ConfirmDialog";
import { getAdminDictionary, type AdminDictionary } from "@/i18n/admin";
import { formatSum, numberLang, type Locale } from "@/i18n/config";
import { formatPhone } from "@/lib/admin/orders";
import { formatDateTime, formatDay } from "@/lib/dates";
import { noorCancel, noorCheck, noorDayRows, noorPrice, noorRecent, noorSend } from "@/lib/delivery/noor-actions";
import type { NoorDay, NoorDayRow } from "@/lib/delivery/noor-day";
import {
  EMPTY_NOOR_POINT,
  NOOR_LIMITS,
  NOOR_PAYMENT_TYPES,
  checkNoorInput,
  isNoorId,
  isNoorTestVendorId,
  noorTestVendorId,
  splitLatLng,
  type NoorActionResult,
  type NoorErrors,
  type NoorEval,
  type NoorField,
  type NoorFormInput,
  type NoorListedOrder,
  type NoorOrder,
  type NoorOrderList,
  type NoorPaymentType,
  type NoorPointInput,
  type NoorServer,
} from "@/lib/delivery/noor-rules";
import { noorStage, noorStageOpen, type NoorStageGroup } from "@/lib/delivery/noor-stages";
import { Badge, type Tone } from "../../../kit/Badge";
import { DateInput } from "../../../kit/DateInput";
import { Notice } from "../../../kit/Notice";
import { Panel } from "../../../kit/Panel";

/*
 * The Noor test sender's form (docs/plans/noor-delivery.md, slice 1a). Kept in this browser's localStorage: the
 * kitchen's pickup point (no customer data) and the Noor ids of the orders sent from here, never a customer's name,
 * phone, address or point. Everything else lives in the page's state and goes to the server actions, which check it
 * again.
 */

const PICKUP_KEY = "taomiq.noor.pickup";
const SENT_KEY = "taomiq.noor.sent";
const SENT_MAX = 20;

// ---------- the browser's storage ----------

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode or a full store: the value lives until the page is left.
  }
  for (const listener of listeners) listener();
}

/** One stored value, read after hydration (null on the server and in the first paint). */
function useStored(key: string): string | null {
  return useSyncExternalStore(subscribe, () => readStored(key), () => null);
}

function parsePickup(raw: string | null): NoorPointInput {
  try {
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (!value || typeof value !== "object") return EMPTY_NOOR_POINT;
    const point = value as Record<string, unknown>;
    const text = (key: keyof NoorPointInput) => (typeof point[key] === "string" ? (point[key] as string) : "");
    return { name: text("name"), phone: text("phone"), address: text("address"), lat: text("lat"), lng: text("lng"), comment: text("comment") };
  } catch {
    return EMPTY_NOOR_POINT;
  }
}

type SentEntry = { id: number; displayId: number | null; sentAt: string; server: NoorServer };

function parseSent(raw: string | null): SentEntry[] {
  try {
    const value: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(value)) return [];
    return value
      .filter((entry): entry is SentEntry => {
        const e = entry as Partial<SentEntry> | null;
        return Boolean(e) && isNoorId(e!.id) && typeof e!.sentAt === "string" && (e!.server === "test" || e!.server === "production");
      })
      .map((e) => ({ id: e.id, displayId: isNoorId(e.displayId) ? e.displayId : null, sentAt: e.sentAt, server: e.server }))
      .slice(0, SENT_MAX);
  } catch {
    return [];
  }
}

// ---------- shared bits ----------

const GROUP_TONE: Record<NoorStageGroup, Tone> = {
  waiting: "info",
  searching: "caution",
  assigned: "accent",
  picked_up: "accent",
  delivered: "positive",
  cancelled: "neutral",
  failed: "negative",
};

function StageBadge({ stage, t }: { stage: number | null; t: AdminDictionary }) {
  if (stage === null) return <span>—</span>;
  const known = noorStage(stage);
  return (
    <Badge status tone={known ? GROUP_TONE[known.group] : "neutral"}>
      {known ? t.noor.stages[known.key] : t.noor.stageUnknown(stage)}
    </Badge>
  );
}

/** Noor's UTC timestamp in Tashkent time; Noor's text as it came when it is not a timestamp. */
function moment(value: string | null, locale: Locale): string {
  if (!value) return "—";
  return Number.isNaN(Date.parse(value)) ? value : formatDateTime(value, locale);
}

const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

function Field({ label, error, hint, children }: { label: ReactNode; error?: string | null; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="adm-label">
      {label}
      {children}
      {hint && <span className="adm-caption font-normal">{hint}</span>}
      {error && (
        <span role="alert" className="text-[16px] font-medium text-adm-negative">
          {error}
        </span>
      )}
    </label>
  );
}

/** Label: value lines of a result. */
function Facts({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_minmax(0,1fr)]">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="text-sm text-adm-muted">{row.label}</dt>
          <dd className="min-w-0 font-medium tabular-nums text-adm-text [overflow-wrap:anywhere] max-sm:mb-1">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Noor's order: status, ids, price, courier, ETA, tracking link and reason, as far as Noor sent them. */
function OrderFacts({ order, t, locale }: { order: NoorOrder; t: AdminDictionary; locale: Locale }) {
  const n = t.noor;
  const rows: { label: string; value: ReactNode }[] = [
    { label: n.stage, value: <StageBadge stage={order.stage} t={t} /> },
    { label: n.noorId, value: order.id },
    { label: n.displayId, value: order.displayId ?? "—" },
    { label: n.price, value: order.price === null ? "—" : `${formatSum(order.price)} ${t.common.currency}` },
    {
      label: n.courier,
      value: order.courier ? (
        <span className="grid">
          <span>{order.courier.name || "—"}</span>
          {order.courier.phone && (
            <a href={telHref(order.courier.phone)} className="text-adm-accent-ink underline-offset-4 hover:underline">
              {formatPhone(order.courier.phone)}
            </a>
          )}
        </span>
      ) : (
        n.noCourier
      ),
    },
  ];
  if (order.time) rows.push({ label: n.scheduled, value: moment(order.time, locale) });
  if (order.eta) rows.push({ label: n.eta, value: moment(order.eta, locale) });
  if (order.link) {
    rows.push({
      label: n.tracking,
      value: (
        <a
          href={order.link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-adm-accent-ink underline-offset-4 hover:underline"
        >
          {n.openTracking}
          <ExternalLink aria-hidden="true" className="size-4" />
        </a>
      ),
    });
  }
  if (order.reason) rows.push({ label: n.reason, value: order.reason });
  return <Facts rows={rows} />;
}

// ---------- the form ----------

type Mode = "order" | "manual";

export function NoorTester({
  locale,
  server,
  initialDay,
  today,
  tomorrow,
  min,
  max,
}: {
  locale: Locale;
  server: NoorServer;
  /** Tomorrow's deliveries with a map point, or why they could not be read. */
  initialDay: NoorActionResult<NoorDay>;
  /** Tashkent's today and tomorrow, and the days the delivery sheet can show. */
  today: string;
  tomorrow: string;
  min: string;
  max: string;
}) {
  const t = getAdminDictionary(locale);
  const n = t.noor;
  const id = useId();

  // What this browser keeps, read after hydration; what was changed here wins, so the fields and the list still work
  // when storage is blocked (writes are best-effort).
  const storedPickup = useStored(PICKUP_KEY);
  const [pickupEdited, setPickupEdited] = useState<NoorPointInput | null>(null);
  const pickup = pickupEdited ?? parsePickup(storedPickup);
  const sentRaw = useStored(SENT_KEY);
  const storedSent = useMemo(() => parseSent(sentRaw), [sentRaw]);
  const [sentEdited, setSentEdited] = useState<SentEntry[] | null>(null);
  const sent = sentEdited ?? storedSent;
  // This form's id at Noor: made on the first price or send and kept across retries, so a retry after a lost answer
  // is the same order to Noor. A new destination or time, or a successful send, starts a new one.
  const vendorId = useRef<string | null>(null);
  // The day whose rows were asked for last: an answer for an earlier pick is dropped.
  const lastDay = useRef(tomorrow);

  const [mode, setMode] = useState<Mode>("order");
  const [day, setDay] = useState(tomorrow);
  const [dayRows, setDayRows] = useState(initialDay);
  const [rowId, setRowId] = useState("");
  const [destination, setDestination] = useState<NoorPointInput>(EMPTY_NOOR_POINT);
  const [orderNumber, setOrderNumber] = useState("");
  const [when, setWhen] = useState<"now" | "at">("at");
  const [whenDay, setWhenDay] = useState(tomorrow);
  const [whenTime, setWhenTime] = useState("08:00");
  const [payment, setPayment] = useState<NoorPaymentType>("BALANCE");

  const [errors, setErrors] = useState<NoorErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [priced, setPriced] = useState<NoorEval | null>(null);
  const [created, setCreated] = useState<NoorOrder | null>(null);
  const [loadingDay, startDay] = useTransition();
  const [pricing, startPrice] = useTransition();
  const [sending, startSend] = useTransition();
  const busy = pricing || sending;

  /** The form as it is now, with this form's vendor id (made here when there is none yet). Event handlers only. */
  function formInput(): NoorFormInput {
    const number = orderNumber === "" ? null : Number(orderNumber);
    if (!vendorId.current || !isNoorTestVendorId(vendorId.current, number)) vendorId.current = noorTestVendorId(number, new Date());
    return { pickup, destination, orderNumber, vendorId: vendorId.current, when, day: whenDay, time: whenTime, payment };
  }

  function newOrder() {
    vendorId.current = null;
  }

  function saveSent(list: SentEntry[]) {
    setSentEdited(list);
    writeStored(SENT_KEY, JSON.stringify(list));
  }

  /** An order found at Noor joins this browser's list, as if sent from here (its Noor numbers only). */
  function addToList(order: NoorListedOrder) {
    const sentAt = order.createdAt && !Number.isNaN(Date.parse(order.createdAt)) ? new Date(order.createdAt).toISOString() : new Date().toISOString();
    const entry: SentEntry = { id: order.id, displayId: order.displayId, sentAt, server };
    saveSent([entry, ...sent.filter((e) => e.id !== entry.id)].slice(0, SENT_MAX));
  }

  /** Anything changed: the price on screen no longer fits, and the field's problem is gone. */
  function changed(field?: NoorField) {
    setPriced(null);
    setError(null);
    if (field && errors[field]) {
      setErrors((current) => {
        const next = { ...current };
        delete next[field];
        return next;
      });
    }
  }

  function editPickup(key: keyof NoorPointInput, value: string) {
    const pair = key === "lat" ? splitLatLng(value) : null;
    const next = pair ? { ...pickup, ...pair } : { ...pickup, [key]: value };
    setPickupEdited(next);
    writeStored(PICKUP_KEY, JSON.stringify(next));
    changed(`pickup_${key === "lat" || key === "lng" ? "point" : key}`);
  }

  function editDestination(key: keyof NoorPointInput, value: string) {
    const pair = key === "lat" ? splitLatLng(value) : null;
    setDestination((current) => (pair ? { ...current, ...pair } : { ...current, [key]: value }));
    newOrder();
    changed(`destination_${key === "lat" || key === "lng" ? "point" : key}`);
  }

  function chooseDay(next: string) {
    setDay(next);
    setRowId("");
    lastDay.current = next;
    startDay(async () => {
      let answer: NoorActionResult<NoorDay>;
      try {
        answer = await noorDayRows(next);
      } catch {
        answer = { ok: false, error: n.errors.failed };
      }
      // Another day was picked meanwhile: its own answer is the one to show.
      if (lastDay.current === next) setDayRows(answer);
    });
  }

  function chooseRow(row: NoorDayRow | undefined) {
    setRowId(row?.id ?? "");
    if (!row) return;
    setDestination({ name: row.name, phone: row.phone, address: row.address, lat: row.lat, lng: row.lng, comment: row.comment });
    setOrderNumber(String(row.number));
    newOrder();
    // A delivery of that day goes at the start of the morning range by default.
    setWhen("at");
    setWhenDay(day);
    setErrors({});
    changed();
  }

  function chooseMode(next: Mode) {
    setMode(next);
    setRowId("");
    setOrderNumber("");
    newOrder();
    changed();
  }

  /** The form's own check first: nothing goes to the server while a field is wrong. */
  function checked(input: NoorFormInput): boolean {
    const found = checkNoorInput(input, new Date()).errors;
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setError(n.errors.fields);
      return false;
    }
    return true;
  }

  function fail(result: { error: string; fields?: NoorErrors }) {
    setError(result.error);
    if (result.fields) setErrors(result.fields);
  }

  function price() {
    setCreated(null);
    const input = formInput();
    if (!checked(input)) return;
    startPrice(async () => {
      try {
        const result = await noorPrice(input);
        if (result.ok) {
          setPriced(result.data);
          setError(null);
        } else fail(result);
      } catch {
        setError(n.errors.failed);
      }
    });
  }

  function send() {
    const input = formInput();
    if (!checked(input)) return;
    startSend(async () => {
      try {
        const result = await noorSend(input);
        if (!result.ok) return fail(result);
        newOrder();
        setCreated(result.data);
        setPriced(null);
        setError(null);
        const entry: SentEntry = { id: result.data.id, displayId: result.data.displayId, sentAt: new Date().toISOString(), server };
        saveSent([entry, ...sent.filter((e) => e.id !== entry.id)].slice(0, SENT_MAX));
      } catch {
        // Our own server's answer was lost: the order may exist at Noor. The vendor id stays for a retry.
        setError(n.errors.maybe_created);
      }
    });
  }

  const problem = (field: NoorField) => (errors[field] ? n.problems[errors[field]!] : null);
  const rows = dayRows.ok ? dayRows.data.rows : [];

  return (
    <>
      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <Panel title={n.pickup} description={n.pickupLead}>
          <PointFields
            prefix={`${id}-pickup`}
            point={pickup}
            onEdit={editPickup}
            problem={(key) => problem(`pickup_${key}`)}
            nameLabel={n.contact}
            disabled={busy}
            t={t}
          />
        </Panel>

        <Panel title={n.destination}>
          <div className="grid gap-4">
            <div role="group" aria-label={n.destinationMode} className="adm-segmented">
              {(["order", "manual"] as const).map((option) => (
                <button key={option} type="button" aria-pressed={mode === option} onClick={() => chooseMode(option)} disabled={busy}>
                  {option === "order" ? n.fromOrder : n.byHand}
                </button>
              ))}
            </div>

            {mode === "order" && (
              <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
                <div className="adm-label">
                  <span id={`${id}-day`}>{n.day}</span>
                  <DateInput
                    value={day}
                    onValueChange={(next) => {
                      if (next && next !== day) chooseDay(next);
                    }}
                    min={min}
                    max={max}
                    disabled={busy}
                    aria-label={n.day}
                    className="sm:w-48"
                  />
                </div>
                <Field label={n.order}>
                  <select
                    value={rowId}
                    onChange={(event) => chooseRow(rows.find((row) => row.id === event.currentTarget.value))}
                    disabled={busy || loadingDay || !dayRows.ok || rows.length === 0}
                    aria-busy={loadingDay || undefined}
                    className="adm-input font-normal"
                  >
                    <option value="">{loadingDay ? n.loadingRows : n.chooseOrder}</option>
                    {rows.map((row) => (
                      <option key={row.id} value={row.id}>
                        {n.rowLabel(row.number, row.name, row.window)}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="grid gap-2 sm:col-span-2">
                  {loadingDay && (
                    <p className="adm-caption inline-flex items-center gap-2" role="status">
                      <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                      {n.loadingRows}
                    </p>
                  )}
                  {!loadingDay && !dayRows.ok && <Notice tone="negative">{dayRows.error}</Notice>}
                  {!loadingDay && dayRows.ok && rows.length === 0 && (
                    <p className="adm-caption">{n.noRows(formatDay(dayRows.data.day, locale))}</p>
                  )}
                  {!loadingDay && dayRows.ok && dayRows.data.withoutPoint > 0 && (
                    <p className="adm-caption">{n.withoutPoint(dayRows.data.withoutPoint)}</p>
                  )}
                </div>
              </div>
            )}

            <PointFields
              prefix={`${id}-destination`}
              point={destination}
              onEdit={editDestination}
              problem={(key) => problem(`destination_${key}`)}
              nameLabel={n.name}
              disabled={busy}
              t={t}
            />
          </div>
        </Panel>
      </div>

      <Panel title={n.when}>
        <div className="grid gap-5">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
            <div className="grid gap-1.5">
              <span className="text-sm font-semibold text-adm-text" id={`${id}-when`}>
                {n.when}
              </span>
              <div role="group" aria-labelledby={`${id}-when`} className="adm-segmented">
                {(["now", "at"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={when === option}
                    disabled={busy}
                    onClick={() => {
                      setWhen(option);
                      newOrder();
                      changed("when");
                    }}
                  >
                    {option === "now" ? n.now : n.at}
                  </button>
                ))}
              </div>
            </div>
            {when === "at" && (
              <>
                <div className="adm-label">
                  <span>{n.date}</span>
                  <DateInput
                    value={whenDay}
                    onValueChange={(next) => {
                      setWhenDay(next);
                      newOrder();
                      changed("when");
                    }}
                    min={today}
                    disabled={busy}
                    aria-label={n.date}
                    aria-invalid={Boolean(errors.when) || undefined}
                    className="w-48"
                  />
                </div>
                <label className="adm-label w-36">
                  {n.time}
                  <input
                    type="time"
                    value={whenTime}
                    onChange={(event) => {
                      setWhenTime(event.currentTarget.value);
                      newOrder();
                      changed("when");
                    }}
                    disabled={busy}
                    aria-invalid={Boolean(errors.when) || undefined}
                    className="adm-input tabular-nums"
                  />
                </label>
              </>
            )}
            <div className="grid gap-1.5">
              <span className="text-sm font-semibold text-adm-text" id={`${id}-payment`}>
                {n.payment}
              </span>
              <div role="group" aria-labelledby={`${id}-payment`} className="adm-segmented">
                {NOOR_PAYMENT_TYPES.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={payment === option}
                    disabled={busy}
                    onClick={() => {
                      setPayment(option);
                      changed("payment");
                    }}
                  >
                    {n.payments[option]}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {problem("when") && (
            <p role="alert" className="-mt-2 text-[16px] font-medium text-adm-negative">
              {problem("when")}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="adm-btn adm-btn-outline" onClick={price} disabled={busy} aria-busy={pricing || undefined}>
              {pricing && <LoaderCircle aria-hidden="true" className="animate-spin" />}
              {pricing ? n.pricing : n.getPrice}
            </button>
            <ConfirmDialog
              trigger={
                <>
                  {sending && <LoaderCircle aria-hidden="true" className="animate-spin" />}
                  {sending ? n.sending : n.send}
                </>
              }
              triggerClassName="adm-btn adm-btn-primary"
              disabled={busy}
              shouldAsk={() => Object.keys(checkNoorInput(formInput(), new Date()).errors).length === 0}
              title={n.sendTitle}
              description={n.sendText[server]}
              confirmLabel={n.send}
              pendingLabel={n.sending}
              cancelLabel={t.common.cancel}
              pending={sending}
              onConfirm={send}
            />
          </div>

          {error && <Notice tone="negative">{error}</Notice>}

          {priced && (
            <section aria-label={n.priceTitle} className="grid gap-3 border-t border-(--adm-hairline) pt-4">
              <h3 className="text-sm font-semibold text-adm-text">{n.priceTitle}</h3>
              <Facts
                rows={[
                  { label: n.price, value: priced.price === null ? "—" : `${formatSum(priced.price)} ${t.common.currency}` },
                  {
                    label: n.distance,
                    value:
                      priced.distance === null
                        ? "—"
                        : n.km(new Intl.NumberFormat(numberLang[locale], { maximumFractionDigits: 1 }).format(priced.distance / 1000)),
                  },
                  { label: n.etaPickup, value: moment(priced.etaPickup, locale) },
                  { label: n.etaDelivery, value: moment(priced.etaDelivery, locale) },
                ]}
              />
              {priced.outOfZone.length > 0 ? (
                <Notice tone="caution">{n.outOfZone(priced.outOfZone.join(", "))}</Notice>
              ) : (
                <p className="adm-caption">{n.inZone}</p>
              )}
            </section>
          )}

          {created && (
            <section aria-label={n.sentTitle} className="grid gap-3 border-t border-(--adm-hairline) pt-4">
              <Notice tone="positive">{n.sentTitle}</Notice>
              <OrderFacts order={created} t={t} locale={locale} />
            </section>
          )}
        </div>
      </Panel>

      <Panel flush title={n.sentList} description={n.sentLead}>
        {sent.length === 0 ? (
          <p className="adm-caption px-4 py-4 sm:px-5">{n.sentEmpty}</p>
        ) : (
          <ul>
            {sent.map((entry) => (
              <SentRow
                key={entry.id}
                entry={entry}
                current={server}
                t={t}
                locale={locale}
                onForget={() => saveSent(sent.filter((e) => e.id !== entry.id))}
              />
            ))}
          </ul>
        )}
      </Panel>

      <RecentOrders
        server={server}
        t={t}
        locale={locale}
        inList={(orderId) => sent.some((e) => e.id === orderId && e.server === server)}
        onAdd={addToList}
      />
    </>
  );
}

/** Name, phone, address, map point and note of one end of the trip. */
function PointFields({
  prefix,
  point,
  onEdit,
  problem,
  nameLabel,
  disabled,
  t,
}: {
  prefix: string;
  point: NoorPointInput;
  onEdit: (key: keyof NoorPointInput, value: string) => void;
  problem: (key: "name" | "phone" | "address" | "point" | "comment") => string | null;
  nameLabel: string;
  disabled: boolean;
  t: AdminDictionary;
}) {
  const n = t.noor;
  const input = (key: keyof NoorPointInput, extra: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input
      id={`${prefix}-${key}`}
      value={point[key]}
      onChange={(event) => onEdit(key, event.currentTarget.value)}
      disabled={disabled}
      autoComplete="off"
      className="adm-input font-normal"
      {...extra}
    />
  );
  const pointProblem = problem("point");
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={nameLabel} error={problem("name")}>
          {input("name", { maxLength: NOOR_LIMITS.name, "aria-invalid": Boolean(problem("name")) || undefined })}
        </Field>
        <Field label={n.phone} error={problem("phone")}>
          {input("phone", {
            type: "tel",
            inputMode: "tel",
            placeholder: "+998 90 123-45-67",
            "aria-invalid": Boolean(problem("phone")) || undefined,
          })}
        </Field>
      </div>
      <Field label={n.address} error={problem("address")}>
        {input("address", { maxLength: NOOR_LIMITS.address, "aria-invalid": Boolean(problem("address")) || undefined })}
      </Field>
      <div className="grid gap-1.5">
        <div className="grid grid-cols-2 gap-4">
          <Field label={n.lat}>
            {input("lat", { inputMode: "decimal", placeholder: "41.311081", "aria-invalid": Boolean(pointProblem) || undefined })}
          </Field>
          <Field label={n.lng}>
            {input("lng", { inputMode: "decimal", placeholder: "69.240562", "aria-invalid": Boolean(pointProblem) || undefined })}
          </Field>
        </div>
        <span className="adm-caption">{n.pointHint}</span>
        {pointProblem && (
          <span role="alert" className="text-[16px] font-medium text-adm-negative">
            {pointProblem}
          </span>
        )}
      </div>
      <Field label={n.comment} error={problem("comment")}>
        {input("comment", { maxLength: NOOR_LIMITS.comment })}
      </Field>
    </div>
  );
}

/**
 * "Check status" and "Cancel at Noor" for one order at Noor: the order as last checked, the message to show, and the
 * cancel reason typed. A cancel that went through checks the order again.
 */
function useOrderControls(id: number, server: NoorServer, t: AdminDictionary) {
  const n = t.noor;
  const [order, setOrder] = useState<NoorOrder | null>(null);
  const [message, setMessage] = useState<{ tone: "positive" | "negative"; text: string } | null>(null);
  const [reason, setReason] = useState(n.cancelReasonDefault);
  const [checking, startCheck] = useTransition();
  const [cancelling, startCancel] = useTransition();

  async function refresh() {
    try {
      const result = await noorCheck(id, server);
      if (result.ok) setOrder(result.data);
      else setMessage({ tone: "negative", text: result.error });
    } catch {
      setMessage({ tone: "negative", text: n.errors.failed });
    }
  }

  function check() {
    setMessage(null);
    startCheck(refresh);
  }

  function cancel() {
    setMessage(null);
    startCancel(async () => {
      try {
        const result = await noorCancel(id, reason, server);
        if (!result.ok) return setMessage({ tone: "negative", text: result.error });
        setMessage({ tone: "positive", text: n.cancelSent });
        await refresh();
      } catch {
        setMessage({ tone: "negative", text: n.errors.failed });
      }
    });
  }

  return { order, message, reason, setReason, checking, cancelling, busy: checking || cancelling, check, cancel };
}

type OrderControls = ReturnType<typeof useOrderControls>;

function CheckButton({ controls, disabled, t }: { controls: OrderControls; disabled?: boolean; t: AdminDictionary }) {
  const n = t.noor;
  return (
    <button
      type="button"
      className="adm-btn adm-btn-outline adm-btn-sm"
      onClick={controls.check}
      disabled={controls.busy || disabled}
      aria-busy={controls.checking || undefined}
    >
      {controls.checking && <LoaderCircle aria-hidden="true" className="animate-spin" />}
      {controls.checking ? n.checking : n.check}
    </button>
  );
}

/** "Cancel at Noor" with its dialog, which asks for the reason. */
function CancelButton({ controls, label, t }: { controls: OrderControls; label: string; t: AdminDictionary }) {
  const n = t.noor;
  const reasonId = useId();
  const { reason, setReason, cancelling } = controls;
  return (
    <ConfirmDialog
      trigger={
        <>
          {cancelling && <LoaderCircle aria-hidden="true" className="animate-spin" />}
          {cancelling ? n.cancelling : n.cancel}
        </>
      }
      triggerClassName="adm-btn adm-btn-ghost adm-btn-danger adm-btn-sm"
      disabled={controls.busy}
      title={n.cancelTitle(label)}
      description={n.cancelText}
      confirmLabel={n.cancel}
      pendingLabel={n.cancelling}
      cancelLabel={n.keep}
      destructive
      pending={cancelling}
      onConfirm={controls.cancel}
      onOpen={() => setReason(n.cancelReasonDefault)}
      confirmDisabled={reason.trim() === "" || reason.trim().length > NOOR_LIMITS.reason}
    >
      <label htmlFor={reasonId} className="adm-label">
        {n.cancelReason}
        <input
          id={reasonId}
          value={reason}
          onChange={(event) => setReason(event.currentTarget.value)}
          maxLength={NOOR_LIMITS.reason}
          autoComplete="off"
          className="adm-input font-normal"
        />
      </label>
    </ConfirmDialog>
  );
}

/** One order sent from this browser: its Noor numbers, "Check status" and "Cancel at Noor". */
function SentRow({
  entry,
  current,
  t,
  locale,
  onForget,
}: {
  entry: SentEntry;
  /** The server connected now: an order sent to the other one cannot be checked or cancelled from here. */
  current: NoorServer;
  t: AdminDictionary;
  locale: Locale;
  onForget: () => void;
}) {
  const n = t.noor;
  const controls = useOrderControls(entry.id, entry.server, t);
  const { order, message, busy } = controls;
  const label = `#${entry.displayId ?? entry.id}`;
  const elsewhere = entry.server !== current;

  // Before a check the stage is unknown: cancelling is offered; Noor refuses a cancel it does not allow.
  const canCancel = !elsewhere && (order === null || noorStageOpen(order.stage));

  return (
    <li className="adm-row grid gap-3 px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="grid gap-0.5">
          <span className="font-semibold tabular-nums text-adm-text">
            {label} <span className="font-normal text-adm-muted">· {n.server[entry.server]}</span>
          </span>
          <span className="adm-caption">{n.sentAt(formatDateTime(entry.sentAt, locale))}</span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <CheckButton controls={controls} disabled={elsewhere} t={t} />
          {canCancel && <CancelButton controls={controls} label={label} t={t} />}
          <button type="button" className="adm-btn adm-btn-ghost adm-btn-sm" onClick={onForget} disabled={busy}>
            {n.forget}
          </button>
        </span>
      </div>
      {elsewhere && <p className="adm-caption">{n.otherServerNote(n.server[entry.server])}</p>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {order && <OrderFacts order={order} t={t} locale={locale} />}
    </li>
  );
}

// ---------- recent orders at Noor ----------

/**
 * "Recent orders at Noor": the latest orders Noor has for the connected server, loaded on "Refresh" (never on its own),
 * with numbers, our ids, stages, times and prices only. An open one can be checked, cancelled or added to this
 * browser's list.
 */
function RecentOrders({
  server,
  t,
  locale,
  inList,
  onAdd,
}: {
  server: NoorServer;
  t: AdminDictionary;
  locale: Locale;
  inList: (id: number) => boolean;
  onAdd: (order: NoorListedOrder) => void;
}) {
  const n = t.noor;
  const [recent, setRecent] = useState<NoorActionResult<NoorOrderList> | null>(null);
  const [loading, startLoad] = useTransition();

  function load() {
    startLoad(async () => {
      try {
        setRecent(await noorRecent(server));
      } catch {
        setRecent({ ok: false, error: n.errors.failed });
      }
    });
  }

  const list = recent?.ok ? recent.data : null;

  return (
    <Panel
      flush
      title={n.recentTitle}
      description={n.recentLead}
      actions={
        <button type="button" className="adm-btn adm-btn-outline adm-btn-sm" onClick={load} disabled={loading} aria-busy={loading || undefined}>
          {loading ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <RefreshCw aria-hidden="true" />}
          {loading ? n.refreshing : n.refresh}
        </button>
      }
    >
      {recent === null && !loading && <p className="adm-caption px-4 py-4 sm:px-5">{n.recentIdle}</p>}
      {recent === null && loading && (
        <p className="adm-caption inline-flex items-center gap-2 px-4 py-4 sm:px-5" role="status">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          {n.refreshing}
        </p>
      )}
      {recent && !recent.ok && (
        <div className="px-4 py-4 sm:px-5">
          <Notice tone="negative">{recent.error}</Notice>
        </div>
      )}
      {list && list.orders.length === 0 && <p className="adm-caption px-4 py-4 sm:px-5">{n.recentEmpty}</p>}
      {list && list.orders.length > 0 && (
        <ul aria-busy={loading || undefined}>
          {list.orders.map((order) => (
            <RecentRow key={order.id} order={order} server={server} t={t} locale={locale} added={inList(order.id)} onAdd={() => onAdd(order)} />
          ))}
        </ul>
      )}
      {list && (list.skipped > 0 || (list.count !== null && list.count > list.orders.length)) && (
        <p className="adm-caption border-t border-(--adm-hairline) px-4 py-3 sm:px-5">
          {list.count !== null && list.count > list.orders.length && n.recentShown(list.orders.length, list.count)}
          {list.skipped > 0 && ` ${n.recentSkipped(list.skipped)}`}
        </p>
      )}
    </Panel>
  );
}

function RecentRow({
  order: listed,
  server,
  t,
  locale,
  added,
  onAdd,
}: {
  order: NoorListedOrder;
  server: NoorServer;
  t: AdminDictionary;
  locale: Locale;
  added: boolean;
  onAdd: () => void;
}) {
  const n = t.noor;
  const controls = useOrderControls(listed.id, server, t);
  const { order, message } = controls;
  const label = `#${listed.displayId ?? listed.id}`;
  // A check here is newer than the list.
  const stage = order ? order.stage : listed.stage;
  const price = order ? order.price : listed.price;
  const open = noorStageOpen(stage);

  return (
    <li className="adm-row grid gap-3 px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <span className="grid min-w-0 gap-1">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold tabular-nums text-adm-text">{label}</span>
            <StageBadge stage={stage} t={t} />
          </span>
          <span className="adm-caption tabular-nums [overflow-wrap:anywhere]">
            {n.noorId}: {listed.id}
            {listed.vendorId && ` · ${n.vendorOrderId}: ${listed.vendorId}`}
          </span>
          <span className="adm-caption tabular-nums">
            {n.created}: {moment(listed.createdAt, locale)}
            {listed.time && ` · ${n.scheduled}: ${moment(listed.time, locale)}`}
            {price !== null && ` · ${formatSum(price)} ${t.common.currency}`}
          </span>
        </span>
        {open && (
          <span className="flex flex-wrap items-center gap-2">
            <CheckButton controls={controls} t={t} />
            <CancelButton controls={controls} label={label} t={t} />
            {added ? (
              <span className="adm-caption">{n.inList}</span>
            ) : (
              <button type="button" className="adm-btn adm-btn-ghost adm-btn-sm" onClick={onAdd}>
                {n.addToList}
              </button>
            )}
          </span>
        )}
      </div>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {order && <OrderFacts order={order} t={t} locale={locale} />}
    </li>
  );
}
