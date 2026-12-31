"use client";

import { useActionState, useId, useRef, useState } from "react";
import { getAdminDictionary, type AdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { formatDate } from "@/lib/dates";
import { saveOrderNote, setOrderStatus, type FormState } from "@/lib/admin/actions";
import { changePaymentMethod } from "@/lib/admin/order-actions";
import {
  CANCEL_REASON_MAX,
  CANCEL_REASON_MIN,
  NEXT_STATUS,
  PAYMENT_METHODS,
  STAFF_NOTE_MAX,
  canCancel,
  hasNextStatus,
  isCancelReason,
  type OrderStatus,
  type PaymentMethod,
} from "@/lib/admin/orders";
import { lateStart, startDayProblem, type LateStart } from "@/lib/admin/late-payment";
import type { DayRange } from "@/lib/order/days";
import { ConfirmDialog } from "@/app/admin/ConfirmDialog";
import { AutoTextarea } from "@/app/admin/kit/AutoTextarea";
import { DateInput } from "@/app/admin/kit/DateInput";
import { SaveButton } from "@/app/admin/kit/SaveButton";
import { useDirtyForm } from "@/app/admin/kit/useDirtyForm";
import { orderWords, type OrderView } from "@/lib/admin/order-words";

function Result({ state }: { state: FormState }) {
  if (state.ok) return <p role="status" className="text-sm text-adm-positive">{state.ok}</p>;
  if (state.error) return <p role="alert" className="text-sm text-adm-negative">{state.error}</p>;
  return null;
}

/**
 * The three payment methods, one 44 px row each. Rendered inside a confirmation dialog, which sits outside the form:
 * the value lives in the caller's state and reaches the form as a hidden field (as the Team screen's role chooser).
 */
function MethodChoice({
  value,
  onChange,
  disabled,
  t,
}: {
  value: PaymentMethod | null;
  onChange: (method: PaymentMethod) => void;
  disabled: boolean;
  t: AdminDictionary;
}) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="grid gap-2">
      <legend className="mb-2 text-sm font-semibold text-adm-text">{t.order.methodLegend}</legend>
      {PAYMENT_METHODS.map((method) => (
        <label
          key={method}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-adm-btn border border-adm-border px-3 py-2.5 has-checked:border-adm-accent has-checked:bg-adm-accent-tint has-disabled:cursor-default"
        >
          <input
            type="radio"
            name={name}
            value={method}
            checked={value === method}
            onChange={() => onChange(method)}
            className="size-4 shrink-0 accent-adm-accent"
          />
          <span className="text-sm font-semibold text-adm-text">{t.finance.methods[method]}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** What the paid question needs to tell whether the order's start date has passed (lateStart). */
export type PaymentStart = {
  start_date: string;
  weekdays_only: boolean;
  /** The order's active pauses. */
  pauses: DayRange[];
  cutoffHour: number;
  /** When the server read them (ms). */
  readAt: number;
};

/**
 * The new start date of an order paid too late (migration 0056): why it is asked, and the field with a
 * suggested day filled in. In the paid question's dialog, so its value lives in the caller's state like the method's.
 */
function LateStartField({
  was,
  late,
  value,
  onChange,
  onEditingChange,
  problem,
  disabled,
  locale,
  t,
}: {
  was: string;
  late: LateStart;
  value: string;
  onChange: (day: string) => void;
  onEditingChange: (editing: boolean) => void;
  problem: ReturnType<typeof startDayProblem>;
  disabled: boolean;
  locale: Locale;
  t: AdminDictionary;
}) {
  const id = useId();
  const words = t.order.lateStart;
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-semibold text-adm-text">
        {words.label}
      </label>
      <DateInput
        id={id}
        value={value}
        onValueChange={onChange}
        onEditingChange={onEditingChange}
        min={late.earliest}
        max={late.latest}
        required
        disabled={disabled}
        aria-invalid={problem !== null}
        aria-describedby={`${id}-why ${id}-problem`}
      />
      <p id={`${id}-problem`} aria-live="polite" className="text-sm text-adm-negative empty:hidden">
        {problem && words.problems[problem]}
      </p>
      <p id={`${id}-why`} className="text-sm text-adm-muted">
        {words.why(formatDate(was, locale))}
      </p>
    </div>
  );
}

/**
 * The status column: the one forward step and Cancel. Marking an order paid asks how it was paid, and for a new start
 * date when its own has passed; completing it asks once more; cancelling asks for the reason, and its confirm button
 * names the action. Other steps go at once. On a request's page the words name the request ("Cancel request").
 */
export function StatusControls({
  id,
  status,
  total,
  start,
  view,
  locale,
}: {
  id: string;
  status: OrderStatus;
  start: PaymentStart;
  /** The order's total, formatted, for the mark-paid question. */
  total: string;
  view: OrderView;
  locale: Locale;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(setOrderStatus, {});
  const dictionary = getAdminDictionary(locale);
  const t: AdminDictionary = { ...dictionary, order: orderWords(dictionary, view).order };
  const next = hasNextStatus(status) ? { to: NEXT_STATUS[status], action: t.orders.nextAction[status] } : null;
  const cancellable = canCancel(status);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  // Set each time the paid question opens: the new start date it must ask for, or null when the order's own is fine.
  const [late, setLate] = useState<LateStart | null>(null);
  const [startDate, setStartDate] = useState("");
  // Typed text the date field has not read yet: confirming waits, so the day sent is always the day shown.
  const [startEditing, setStartEditing] = useState(false);
  const startProblem = late && startDayProblem(startDate, start.weekdays_only, start.pauses);
  const [reason, setReason] = useState("");
  // The status the person saw when they opened the paid, complete or cancel question: the move applies only from it. A server
  // render while the dialog is open (someone else moved the order) must not carry the answer over to the new status.
  // The plain next-step button needs no copy: its label and `from` change together with the status.
  const [askedFrom, setAskedFrom] = useState(status);
  const reasonId = useId();
  const reasonHintId = useId();

  return (
    <section className="adm-panel">
      <h2 className="adm-heading">{t.order.status}</h2>
      {!next && !cancellable ? (
        <p className="adm-muted mt-3">{t.order.closed}</p>
      ) : (
        <div className="mt-3 grid gap-2">
          {next && next.to === "paid" && (
            <form action={action}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="from" value={askedFrom} />
              <input type="hidden" name="to" value="paid" />
              <input type="hidden" name="payment_method" value={method ?? ""} />
              {late && <input type="hidden" name="start_date" value={startDate} />}
              <ConfirmDialog
                trigger={pending ? t.common.saving : next.action}
                triggerClassName="adm-btn adm-btn-primary w-full"
                disabled={pending}
                title={t.order.markPaidTitle}
                description={t.order.markPaidText(total)}
                confirmLabel={next.action}
                pendingLabel={t.common.saving}
                cancelLabel={t.common.cancel}
                pending={pending}
                onOpen={() => {
                  setMethod(null);
                  setAskedFrom(status);
                  // As of now, not of when the page was read: it may have been open past midnight. A computer
                  // whose clock is behind the server's keeps the server's time.
                  const now = new Date(Math.max(Date.now(), start.readAt));
                  const next = lateStart(start, start.pauses, now, start.cutoffHour);
                  setLate(next);
                  setStartDate(next?.suggested ?? "");
                  setStartEditing(false);
                }}
                confirmHeld={late !== null && startEditing}
                // Not on the day while its text is unread: the button must take the press that reads it (confirmHeld).
                confirmDisabled={
                  method === null || (late !== null && !startEditing && (startDate === "" || startProblem !== null))
                }
              >
                {late && (
                  <LateStartField
                    was={start.start_date}
                    late={late}
                    value={startDate}
                    onChange={setStartDate}
                    onEditingChange={setStartEditing}
                    problem={startProblem}
                    disabled={pending}
                    locale={locale}
                    t={t}
                  />
                )}
                <MethodChoice value={method} onChange={setMethod} disabled={pending} t={t} />
              </ConfirmDialog>
            </form>
          )}
          {next && next.to === "completed" && (
            <form action={action}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="from" value={askedFrom} />
              <input type="hidden" name="to" value="completed" />
              <ConfirmDialog
                trigger={pending ? t.common.saving : next.action}
                triggerClassName="adm-btn adm-btn-primary w-full"
                disabled={pending}
                title={t.order.completeTitle}
                description={t.order.completeText}
                confirmLabel={next.action}
                pendingLabel={t.common.saving}
                cancelLabel={t.common.cancel}
                pending={pending}
                onOpen={() => setAskedFrom(status)}
              />
            </form>
          )}
          {next && next.to !== "paid" && next.to !== "completed" && (
            <form action={action}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="from" value={status} />
              <input type="hidden" name="to" value={next.to} />
              <button type="submit" disabled={pending} aria-busy={pending || undefined} className="adm-btn adm-btn-primary w-full">
                {pending ? t.common.saving : next.action}
              </button>
            </form>
          )}
          {cancellable && (
            <form action={action}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="from" value={askedFrom} />
              <input type="hidden" name="to" value="cancelled" />
              <input type="hidden" name="cancel_reason" value={reason} />
              <ConfirmDialog
                trigger={t.order.cancel}
                triggerClassName="adm-btn adm-btn-outline adm-btn-danger w-full"
                disabled={pending}
                title={t.order.cancelTitle}
                description={t.order.cancelText}
                confirmLabel={t.order.cancel}
                pendingLabel={t.common.saving}
                cancelLabel={t.order.cancelKeep}
                destructive
                pending={pending}
                onOpen={() => {
                  setReason("");
                  setAskedFrom(status);
                }}
                confirmDisabled={!isCancelReason(reason)}
              >
                <label htmlFor={reasonId} className="adm-label">
                  {t.order.cancelReason}
                  <AutoTextarea
                    id={reasonId}
                    rows={3}
                    maxLength={CANCEL_REASON_MAX}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    disabled={pending}
                    placeholder={t.order.cancelReasonPlaceholder}
                    aria-describedby={reasonHintId}
                    className="adm-input font-normal"
                  />
                  <span id={reasonHintId} className="adm-caption font-normal">
                    {t.order.cancelReasonHint(CANCEL_REASON_MIN)}
                  </span>
                </label>
              </ConfirmDialog>
            </form>
          )}
        </div>
      )}
      <div className="mt-3" aria-live="polite">
        <Result state={state} />
      </div>
    </section>
  );
}

/**
 * The payment method of a paid (delivering, completed) order and the button that sets or changes it. The change asks
 * which method in a dialog; the database records it in the order's history.
 */
export function PaymentMethodControl({
  id,
  method,
  locale,
}: {
  id: string;
  method: PaymentMethod | null;
  locale: Locale;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(changePaymentMethod, {});
  const t = getAdminDictionary(locale);
  const [choice, setChoice] = useState<PaymentMethod | null>(method);
  // The method the person saw when they opened the question: the change applies only from it (as StatusControls).
  const [askedFrom, setAskedFrom] = useState(method);

  return (
    <div className="grid gap-1">
      <form action={action} className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="from" value={askedFrom ?? ""} />
        <input type="hidden" name="payment_method" value={choice ?? ""} />
        <span className={method ? "text-adm-text" : "text-adm-muted"}>
          {method ? t.finance.methods[method] : t.order.noPaymentMethod}
        </span>
        <ConfirmDialog
          trigger={method ? t.order.changeMethod : t.order.setMethod}
          triggerClassName="adm-btn adm-btn-outline adm-btn-sm"
          disabled={pending}
          title={t.order.changeMethodTitle}
          description={t.order.changeMethodText}
          confirmLabel={t.common.save}
          pendingLabel={t.common.saving}
          cancelLabel={t.common.cancel}
          pending={pending}
          onOpen={() => {
            setChoice(method);
            setAskedFrom(method);
          }}
          confirmDisabled={choice === null || choice === askedFrom}
        >
          <MethodChoice value={choice} onChange={setChoice} disabled={pending} t={t} />
        </ConfirmDialog>
      </form>
      <div aria-live="polite">
        <Result state={state} />
      </div>
    </div>
  );
}

export function NoteForm({ id, note, view, locale }: { id: string; note: string; view: OrderView; locale: Locale }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveOrderNote, {});
  const t = getAdminDictionary(locale);
  // Controlled, so the text survives React's form reset when saving fails.
  const [value, setValue] = useState(note);
  // Save only when the note differs from the saved one; the form stays after a save, so it is read again then.
  const formRef = useRef<HTMLFormElement>(null);
  const { dirty } = useDirtyForm(formRef, { saved: state.ok ? state : null });

  return (
    <form ref={formRef} action={action} className="adm-panel">
      <input type="hidden" name="id" value={id} />
      {/* Which page sent it: a request's answers name the request. */}
      <input type="hidden" name="view" value={view} />
      <label htmlFor="staff_note" className="adm-heading block">
        {t.order.note}
      </label>
      <AutoTextarea
        id="staff_note"
        name="staff_note"
        rows={5}
        maxLength={STAFF_NOTE_MAX}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={t.order.notePlaceholder}
        className="adm-input mt-3"
      />
      <p className="adm-caption mt-1">{t.order.noteHidden}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <SaveButton dirty={dirty} pending={pending} label={t.common.save} pendingLabel={t.common.saving} />
        <Result state={state} />
      </div>
    </form>
  );
}
