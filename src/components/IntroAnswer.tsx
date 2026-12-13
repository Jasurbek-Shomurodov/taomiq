"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "./icons";

/**
 * A page intro's direct answer (src/lib/direct-answer.ts) on the menu, programs, program, prices, calculator and
 * delivery pages (docs/plans/landing-conversion.md, slice 3). The 45–60 words were written for search and AI answers;
 * on a phone they filled the first screen before any content. Under md the paragraph shows its first three lines
 * (globals.css, .intro-answer) and a button opens the rest; from md it is unchanged and the button is not shown.
 *
 * The whole text is always in the paragraph, also in the server HTML: the clamp only hides it visually, so search
 * engines and screen readers read all of it. The button is a native button (Enter and Space), at least 44 px tall,
 * and says whether the text is open (aria-expanded). When the text fits in three lines anyway the button goes away.
 */
export function IntroAnswer({
  text,
  more,
  less,
  className = "",
}: {
  text: string;
  /** "Читать полностью" (t.answer.more). */
  more: string;
  /** "Свернуть" (t.answer.less). */
  less: string;
  /** The paragraph's own classes (margin, width, size, colour), as the page had them. */
  className?: string;
}) {
  const id = useId();
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  // Whether the closed paragraph cuts text off. Until measured (and without script) the button is offered.
  const [cut, setCut] = useState(true);

  useEffect(() => {
    const element = paragraph.current;
    if (!element || open) return;
    // Measured while closed only: an open paragraph never overflows. From md nothing is clamped, so nothing is cut.
    const observer = new ResizeObserver(() => setCut(element.scrollHeight > element.clientHeight + 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, [open]);

  return (
    <>
      <p ref={paragraph} id={id} className={`intro-answer ${className}`} data-open={open || undefined}>
        {text}
      </p>
      {(cut || open) && (
        <button
          type="button"
          className="intro-answer-toggle press"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          data-intro-toggle
        >
          {open ? less : more}
          <ChevronDown aria-hidden className="size-4 shrink-0" />
        </button>
      )}
    </>
  );
}
