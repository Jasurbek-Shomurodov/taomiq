"use client";

import { useEffect, useLayoutEffect, useRef, type ComponentProps } from "react";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The back office's multi-line field: as tall as its text, so nothing is cut off and nothing scrolls inside the
 * field. It starts at `rows` lines and grows with every line typed, pasted or filled in by a button; it grows again
 * when its column gets narrower. Spelling marks, auto-correction and auto-capitals are off: the text is dish names,
 * addresses and notes in three languages, which the keyboard "fixes" wrongly.
 */
export function AutoTextarea({ className = "adm-input", rows = 2, onInput, ...props }: ComponentProps<"textarea">) {
  const ref = useRef<HTMLTextAreaElement>(null);

  function fit() {
    const field = ref.current;
    if (!field) return;
    field.style.height = "auto";
    // Not on screen (a closed dialog): it has no size to measure; the observer below fits it when it appears.
    if (field.clientWidth === 0) return;
    // scrollHeight leaves the borders out; the height set here includes them (border-box).
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  }

  // After every render: a controlled value changed by a button reports no input event.
  useIsomorphicLayoutEffect(fit);

  // A narrower column wraps the text into more lines.
  useEffect(() => {
    const field = ref.current;
    if (!field || typeof ResizeObserver === "undefined") return;
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (field.clientWidth === width) return;
      width = field.clientWidth;
      fit();
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, []);

  return (
    <textarea
      ref={ref}
      rows={rows}
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      {...props}
      className={`adm-autogrow ${className}`}
      onInput={(event) => {
        fit();
        onInput?.(event);
      }}
    />
  );
}
