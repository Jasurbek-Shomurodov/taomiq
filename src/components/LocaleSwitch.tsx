"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import { htmlLang, localeLabel, localeName, locales, type Locale } from "@/i18n/config";
import { followLanguage, languageArrived, languageFollowed, LOCALE_TRANSITION } from "./locale-transition";

/**
 * The language links: the same page, with its query string, under each /{locale}. A change of language happens in
 * place (locale-transition.ts): the page is not scrolled to its top (`scroll={false}`), it does not play the
 * page-change fade (the transition type), and the new header's switch takes the focus the pressed link had. The phone
 * sheet keeps itself open across the change (MobileNav.tsx).
 */

export function LocaleSwitch({ current }: { current: Locale }) {
  const pathname = usePathname() ?? `/${current}`;
  const rest = pathname.split("/").slice(2).join("/");

  // Keep the query string (the chosen menu day, the plan picked for an order) when the language
  // changes. It is read just before a link is used, not during render: useSearchParams would need a
  // Suspense boundary in the header of every prerendered page, and the server HTML stays query-free.
  const [search, setSearch] = useState("");
  const syncSearch = () => setSearch(window.location.search);

  // The header is drawn anew in the new language, so the link that was pressed is gone with the old one: the same
  // link of this switch takes the focus, and a keyboard stays on the switch. The sheet's switch is focused by the
  // sheet, once it is open again.
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const links = row.current;
    if (!links || links.closest("dialog") || languageFollowed(current)?.sheet !== false) return;
    languageArrived();
    links.querySelector<HTMLElement>('a[aria-current="true"]')?.focus({ preventScroll: true });
  }, [current]);

  return (
    <div ref={row} className="flex items-center gap-0.5 text-sm">
      {locales.map((locale) => (
        <Link
          key={locale}
          href={`/${locale}${rest ? `/${rest}` : ""}${search}`}
          // Never prefetched: on a 404 these are the same unknown path in the other languages (404s too), and a
          // language change is rare enough that loading it on the tap is fine everywhere else.
          prefetch={false}
          // In place: the visitor stays at the same point of the page, and the page does not fade out and in.
          scroll={false}
          transitionTypes={[LOCALE_TRANSITION]}
          onPointerDown={syncSearch}
          onFocus={syncSearch}
          onClick={(event) => {
            // A plain click on another language: the change is on its way (a click with a modifier key opens a tab).
            const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
            if (plain && locale !== current) followLanguage(locale, event.currentTarget.closest("dialog") !== null);
          }}
          hrefLang={htmlLang[locale]}
          lang={htmlLang[locale]}
          aria-current={locale === current ? "true" : undefined}
          className={`press inline-flex min-h-11 min-w-10 items-center justify-center rounded-full px-2.5 ${
            locale === current ? "bg-secondary font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {/* The accessible name starts with the visible label ("Рус (Русский)"), so voice control finds it by what
              is on screen; the full name follows for screen readers. */}
          {localeLabel[locale]}
          <span className="sr-only"> ({localeName[locale]})</span>
        </Link>
      ))}
    </div>
  );
}
