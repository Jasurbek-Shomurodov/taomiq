"use client";

import { ChevronDown } from "lucide-react";
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import { ShellLocaleContext } from "../shell/ShellLocale";

/**
 * A page's intro paragraph (docs/plans/admin-ux-pass.md, P5). From md up it is the paragraph the page always had. On
 * phones the same three to five lines stood above the content on every visit, so there it shows two lines and, when
 * that cuts text off, a toggle at the end of the second line opens the rest ("Ещё" / "Свернуть"): the public site's
 * folded intros (components/IntroAnswer.tsx), in the panel's look (admin.css, .adm-intro).
 *
 * The whole text is always in the paragraph, also in the server HTML: the clamp only hides it from sight, so a screen
 * reader reads all of it. The toggle is a native button that says whether the text is open (aria-expanded). Until the
 * paragraph is measured (and without scripts) the toggle is offered; when the text fits in two lines it goes away.
 * The words come from the shell's language, so a page passes only its text and the paragraph's own classes.
 */
export function PageIntro({
  children,
  className = "adm-muted",
}: {
  children: ReactNode;
  /** The paragraph's classes, as the page had them (adm-muted or adm-caption, a margin, adm-no-print). */
  className?: string;
}) {
  const t = getAdminDictionary(useContext(ShellLocaleContext)).shell.intro;
  const id = useId();
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  // Whether the closed paragraph cuts text off. From md up nothing is clamped, so nothing is cut.
  const [cut, setCut] = useState(true);

  useEffect(() => {
    const element = paragraph.current;
    if (!element || open) return;
    // Measured while closed only: an open paragraph never overflows.
    const observer = new ResizeObserver(() => setCut(element.scrollHeight > element.clientHeight + 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, [open]);

  return (
    <div className="adm-intro" data-cut={cut || undefined}>
      <p ref={paragraph} id={id} className={`adm-intro-text ${className}`} data-open={open || undefined}>
        {children}
      </p>
      {(cut || open) && (
        <button
          type="button"
          className="adm-intro-toggle adm-no-print"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {open ? t.less : t.more}
          <ChevronDown aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
