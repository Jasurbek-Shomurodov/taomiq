"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { STEP_G } from "@/lib/admin/menu-board";

/** A press held this long starts repeating, every REPEAT_MS. */
const HOLD_MS = 400;
const REPEAT_MS = 90;
/** Shift with ↑ / ↓ moves this many grams. */
const BIG_STEP_G = 25;

/** Marks a grams field, so Enter finds the next one in its program card (data-grams-scope). */
const FIELD = "data-grams-field";

/**
 * One level's grams in one meal on the day board (docs/plans/menu-editing-ease.md, item 1): the field between − and +
 * (5 g a press; held, it repeats), ↑ / ↓ in the field for ±5 g and Shift for ±25 g, and Enter to the next level's field
 * in the same program card (never the form's submit). `onStep` gets the change in grams and works from the board's
 * latest value, so a held button never steps from a stale one; `onDone` ends the run of edits that undo takes as one.
 */
export function GramsField({
  value,
  label,
  lessLabel,
  moreLabel,
  keysHint,
  unit,
  onChange,
  onStep,
  onDone,
}: {
  value: string;
  /** The field's accessible name. */
  label: string;
  lessLabel: string;
  moreLabel: string;
  /** The field's title: the keys it takes. */
  keysHint: string;
  unit: string;
  onChange: (text: string) => void;
  onStep: (delta: number) => void;
  onDone: () => void;
}) {
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const size = event.shiftKey ? BIG_STEP_G : STEP_G;
      onStep(event.key === "ArrowUp" ? size : -size);
      return;
    }
    if (event.key === "Enter") {
      // Never the form's submit: on to the next level's field in this program, the last one keeps the focus.
      event.preventDefault();
      onDone();
      const scope = event.currentTarget.closest("[data-grams-scope]");
      if (!scope) return;
      const fields = Array.from(scope.querySelectorAll<HTMLInputElement>(`input[${FIELD}]`));
      const next = fields[fields.indexOf(event.currentTarget) + 1];
      if (next) {
        next.focus();
        next.select();
      }
    }
  }

  return (
    <span className="flex shrink-0 items-center gap-1">
      <StepButton label={lessLabel} delta={-STEP_G} onStep={onStep} onDone={onDone}>
        <Minus aria-hidden="true" />
      </StepButton>
      <span className="relative w-[4.75rem] shrink-0">
        <input
          {...{ [FIELD]: "" }}
          aria-label={label}
          title={keysHint}
          type="text"
          inputMode="numeric"
          enterKeyHint="next"
          autoComplete="off"
          placeholder="—"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onBlur={onDone}
          className="adm-input adm-input-compact w-full pr-7 text-right font-semibold tabular-nums"
        />
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-sm text-adm-muted">
          {unit}
        </span>
      </span>
      <StepButton label={moreLabel} delta={STEP_G} onStep={onStep} onDone={onDone}>
        <Plus aria-hidden="true" />
      </StepButton>
    </span>
  );
}

/** − or +: a press steps once at once; held, it repeats until the pointer lets go or leaves. */
function StepButton({
  label,
  delta,
  onStep,
  onDone,
  children,
}: {
  label: string;
  delta: number;
  onStep: (delta: number) => void;
  onDone: () => void;
  children: ReactNode;
}) {
  const timer = useRef<number | null>(null);
  const stepRef = useRef(onStep);
  useEffect(() => {
    stepRef.current = onStep;
  });
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  function stop() {
    if (timer.current === null) return;
    window.clearTimeout(timer.current);
    timer.current = null;
  }
  function repeat() {
    stepRef.current(delta);
    timer.current = window.setTimeout(repeat, REPEAT_MS);
  }

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0) return;
        stop();
        onStep(delta);
        timer.current = window.setTimeout(repeat, HOLD_MS);
      }}
      onPointerUp={() => {
        stop();
        onDone();
      }}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      // The keyboard's Enter or Space (detail 0); a pointer press already stepped on pointer down.
      onClick={(event) => {
        if (event.detail === 0) onStep(delta);
      }}
      onContextMenu={(event) => event.preventDefault()}
      className="adm-btn adm-btn-outline adm-btn-sm adm-btn-icon shrink-0 touch-manipulation select-none [-webkit-touch-callout:none]"
    >
      {children}
    </button>
  );
}
