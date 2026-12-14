"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import { ShellLocaleContext } from "../shell/ShellLocale";

/** How long the closing dialog takes to leave (--motion-exit, globals.css): the route goes back once it has. */
const EXIT_MS = 140;

const CloseDialog = createContext<(() => void) | null>(null);

/**
 * A route as a dialog over the page it was opened from: the modal side of an intercepting route
 * (`@modal/(.)…/page.tsx`), which renders the same form as the route's own full page. The dialog opens as soon as it
 * mounts and every way out goes back in history, so the URL, Back and Forward match what is on screen:
 *
 * - Escape, the close button in the header, a press on the scrim, and <DialogClose> (a form's Cancel) close it;
 *   once it has faded out the router goes back to the page under it.
 * - Native modal <dialog> (showModal): the browser traps focus, makes the page behind inert and handles Escape; focus
 *   goes back to the link that opened it.
 * - Phones (below sm): a bottom sheet that rises from the bottom edge, up to 92 % of the screen. From sm: a centred
 *   dialog that fades in and rises 12 px. Under reduced motion it simply appears and goes.
 * - The header (title, close button) stays put; the body scrolls inside the dialog on the page's canvas, so panels in
 *   it read as they do on the full page. A form puts its buttons in <DialogFooter>, which stays at the bottom edge.
 *
 * The close button's label comes from the panel's language (ShellLocaleContext).
 */
export function Dialog({
  title,
  children,
  width = "form",
}: {
  /** The heading in the header; it also names the dialog. */
  title: ReactNode;
  children: ReactNode;
  /** The dialog's width from sm: `form` (52 rem) or `narrow` (36 rem). */
  width?: "form" | "narrow";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOnScrim = useRef(false);
  const leaving = useRef(false);
  const router = useRouter();
  const locale = useContext(ShellLocaleContext);
  const titleId = useId();
  // Bumped each time the dialog goes away, so its content starts afresh the next time (see the effect).
  const [round, setRound] = useState(0);

  // Opens on mount, and again each time the route is shown anew: with Cache Components the router keeps a route it
  // left in a hidden <Activity>, which runs this effect's cleanup when it hides the dialog (Back, the save's move to
  // the list) and the effect again when it shows it. The cleanup closes a dialog that is still open, or the page
  // would stay inert under an invisible modal, without going back a second time; and it remounts the content, so a
  // form opened again starts empty or from the saved values instead of what was typed last time.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    leaving.current = false;
    if (!dialog.open) dialog.showModal();
    return () => {
      leaving.current = true;
      if (dialog.open) dialog.close();
      setRound((n) => n + 1);
    };
  }, []);

  /** Starts the close: the dialog fades or slides out (CSS below), then onClose goes back. */
  function close() {
    ref.current?.close();
  }

  function onClose() {
    // Escape (also the browser's own close, which cannot be refused), the button, the scrim and Cancel all end here.
    if (leaving.current) return;
    leaving.current = true;
    const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => router.back(), instant ? 0 : EXIT_MS);
  }

  return (
    <CloseDialog value={close}>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onClose={onClose}
        // A press that starts and ends on the dialog box itself, outside its content, is a press on the scrim. A text
        // selection dragged out of a field ends there too, so the start is checked as well.
        onPointerDown={(event) => {
          pressedOnScrim.current = event.target === event.currentTarget;
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && pressedOnScrim.current) close();
          pressedOnScrim.current = false;
        }}
        data-adm-dialog
        className={[
          // Phones: a sheet on the bottom edge. Closed, it is display: none like any dialog, so the off-screen start
          // is only ever the entry and exit state.
          "fixed inset-x-0 top-auto bottom-0 m-0 max-h-[92dvh] w-full max-w-none flex-col overflow-hidden p-0 open:flex",
          "rounded-t-adm-dialog border border-b-0 border-adm-border bg-adm-surface text-adm-text shadow-(--adm-shadow-pop) outline-none",
          "translate-y-full open:translate-y-0 starting:open:translate-y-full",
          // From sm: a centred dialog that fades in and rises 12 px.
          "sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[min(88dvh,64rem)] sm:w-[calc(100%-3rem)] sm:rounded-adm-dialog sm:border-b",
          width === "form" ? "sm:max-w-[52rem]" : "sm:max-w-[36rem]",
          "sm:translate-y-3 sm:opacity-0 sm:open:translate-y-0 sm:open:opacity-100 sm:starting:open:translate-y-3 sm:starting:open:opacity-0",
          // Enter calm and slow, leave fast; display and overlay wait for the exit so it can be seen.
          "transition-[translate,opacity,overlay,display] transition-discrete duration-(--motion-exit) ease-exit",
          "open:duration-(--motion-slow) open:ease-out-calm",
          // The scrim fades with it. ::backdrop may not inherit the panel's variables in older browsers: the fallback
          // is the light scrim.
          "backdrop:bg-transparent open:backdrop:bg-[var(--adm-scrim,rgb(38_32_22/45%))] starting:open:backdrop:bg-transparent",
          "backdrop:transition-[background-color,overlay,display] backdrop:transition-discrete backdrop:duration-(--motion-exit)",
          "open:backdrop:duration-(--motion-base)",
          "motion-reduce:transition-none motion-reduce:backdrop:transition-none",
        ].join(" ")}
      >
        <header className="flex flex-none items-center justify-between gap-3 border-b border-adm-border py-2 pr-2 pl-4 sm:py-3 sm:pr-3 sm:pl-6">
          <h2 id={titleId} className="adm-heading min-w-0 truncate">
            {title}
          </h2>
          <button
            type="button"
            onClick={close}
            aria-label={getAdminDictionary(locale).common.close}
            title={getAdminDictionary(locale).common.close}
            className="adm-btn adm-btn-ghost adm-btn-icon flex-none"
          >
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-adm-page px-4 pt-4 sm:px-6 sm:pt-5">
          <Fragment key={round}>{children}</Fragment>
        </div>
      </dialog>
    </CloseDialog>
  );
}

/** Closes the dialog it is in (then goes back), like the header's close button: a form's Cancel. */
export function DialogClose({ className = "adm-btn adm-btn-outline", children }: { className?: string; children: ReactNode }) {
  const close = useContext(CloseDialog);
  return (
    <button type="button" onClick={() => close?.()} className={className}>
      {children}
    </button>
  );
}

/**
 * A form's buttons in a dialog: the last thing in the body, held on the dialog's bottom edge while the body scrolls,
 * on the dialog's surface with a hairline above (and clear of a phone's home indicator).
 */
export function DialogFooter({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 mt-auto flex flex-wrap items-center justify-end gap-2 border-t border-adm-border bg-adm-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:px-6">
      {children}
    </div>
  );
}
