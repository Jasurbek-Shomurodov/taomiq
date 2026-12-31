"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { expectAnswer } from "@/lib/feedback";

/** The brand's pill buttons, reshaped to the panel kit's 8 px button with its 14 px label. */
const KIT_BUTTON = "rounded-adm-btn px-4 py-0 text-sm";

/** After a held press is dropped, clicks this soon (ms) are the rest of a double-click, not an answer to the new day. */
const HELD_PRESS_QUIET_MS = 600;

/**
 * A button that asks before a change that cannot be undone. Nothing runs until the confirm button is pressed.
 *
 * - Inside a <form>: confirming submits that form (same action, same fields), as if its submit button was pressed.
 * - With `onConfirm`: confirming calls it instead.
 *
 * The dialog stays open while `pending` is true, with the confirm button disabled and showing `pendingLabel`, then
 * closes on its own; errors are shown by the caller as before. A second click on confirm never runs the action twice.
 * A refusal shakes: confirming tells the document's tap feedback (components/TapFeedback.tsx) to expect an answer, as
 * a submit does, so the caller's error message (role="alert") or invalid field shakes once when it appears, also for
 * an `onConfirm` that runs in a transition rather than a form.
 * Without `pending` (an instant, client-only `onConfirm`), it closes as soon as `onConfirm` returns.
 *
 * `shouldAsk`, checked when the trigger is pressed, skips the dialog and runs the action at once when it returns false
 * (for a change that would lose nothing). All texts come from the caller, in the admin's language.
 *
 * `children` go between the text and the buttons, for a choice made in the dialog (the Team screen's role chooser).
 * The dialog is rendered outside the form, so such controls keep their value in the caller's state and the caller
 * puts it into the form as a hidden field; `onOpen` lets the caller reset that state each time the dialog opens, and
 * `confirmDisabled` holds the confirm button until the choice is complete.
 *
 * `confirmHeld` is for a field that reads what was typed only when it is left (DateInput's `onEditingChange`): while it
 * is true the button is drawn and announced as disabled, and a press that begins then only makes the field read its
 * text. The person sees the day it holds, and confirming it takes a second press (not the second half of a double-click).
 */
export function ConfirmDialog({
  trigger,
  triggerClassName,
  disabled = false,
  title,
  description,
  children,
  confirmLabel,
  pendingLabel,
  cancelLabel,
  destructive = false,
  pending: pendingProp,
  onConfirm,
  shouldAsk,
  onOpen,
  confirmDisabled = false,
  confirmHeld = false,
}: {
  trigger: ReactNode;
  triggerClassName?: string;
  disabled?: boolean;
  title: ReactNode;
  description: ReactNode;
  confirmLabel: string;
  /** Shown on the confirm button while `pending`. */
  pendingLabel?: string;
  cancelLabel: string;
  destructive?: boolean;
  /** True while the confirmed action runs. Omit for an instant `onConfirm`. */
  pending?: boolean;
  onConfirm?: () => void;
  shouldAsk?: () => boolean;
  /** A choice inside the dialog, shown under the description. */
  children?: ReactNode;
  /** Called each time the dialog opens. */
  onOpen?: () => void;
  confirmDisabled?: boolean;
  confirmHeld?: boolean;
}) {
  // Without `pending` the action is instant: the dialog closes as soon as it has run.
  const isAsync = pendingProp !== undefined;
  const pending = pendingProp ?? false;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firedRef = useRef(false);
  // The press now on the confirm button began while it was held: pressing leaves the field, which reads its text and
  // lets the button go before the click arrives.
  const heldPressRef = useRef(false);
  // When a held press was last dropped (event.timeStamp); null until one is, so other dialogs never wait.
  const droppedAtRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  // Close once the confirmed action has finished (pending went true, then false).
  const [prevPending, setPrevPending] = useState(pending);
  if (pending !== prevPending) {
    setPrevPending(pending);
    if (!pending && confirmed) {
      setOpen(false);
      setConfirmed(false);
    }
  }

  const busy = pending || confirmed;

  function run() {
    expectAnswer();
    if (onConfirm) onConfirm();
    else triggerRef.current?.form?.requestSubmit();
  }

  function confirm() {
    // Guards a double click that lands before React re-renders the button as disabled.
    if (firedRef.current) return;
    firedRef.current = true;
    if (!isAsync) {
      run();
      setOpen(false);
      return;
    }
    setConfirmed(true);
    run();
  }

  function changeOpen(next: boolean) {
    // While the action runs, Escape and the overlay do nothing.
    if (!next && pending) return;
    if (next && shouldAsk && !shouldAsk()) {
      run();
      return;
    }
    if (next) {
      firedRef.current = false;
      setConfirmed(false);
      onOpen?.();
    }
    setOpen(next);
  }

  return (
    <AlertDialog open={open} onOpenChange={changeOpen}>
      <AlertDialogTrigger ref={triggerRef} disabled={disabled} aria-disabled={disabled || undefined} className={triggerClassName}>
        {trigger}
      </AlertDialogTrigger>
      {/* The panel kit's shapes and type: dialog radius 20, buttons 10, bold tight titles (admin.css, --adm-*). */}
      <AlertDialogContent
        onOverlayClick={() => changeOpen(false)}
        // A question with fields can be taller than a phone's screen: it scrolls inside, 16 px clear of the edges.
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-adm-dialog border border-adm-border bg-adm-surface text-adm-text"
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg font-bold tracking-display text-adm-text">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-adm-muted">{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending} className={`${KIT_BUTTON} border-adm-border text-adm-text`}>
            {cancelLabel}
          </AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={busy || confirmDisabled}
            aria-disabled={confirmHeld || undefined}
            onPointerDown={() => {
              heldPressRef.current = confirmHeld;
            }}
            onClick={(event) => {
              // detail 0: a key or assistive technology pressed it, with no pointer press before.
              if (confirmHeld || (event.detail !== 0 && heldPressRef.current)) {
                heldPressRef.current = false;
                droppedAtRef.current = event.timeStamp;
                // An iPhone keeps the field focused when a button is tapped: leave it here, so it reads its text.
                if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
                return;
              }
              if (droppedAtRef.current !== null && event.timeStamp - droppedAtRef.current < HELD_PRESS_QUIET_MS) return;
              confirm();
            }}
            className={`${KIT_BUTTON} aria-disabled:opacity-60 ${destructive ? "" : "bg-adm-accent text-adm-on-accent hover:bg-(--adm-accent-hover)"}`}
          >
            {busy ? (pendingLabel ?? confirmLabel) : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
