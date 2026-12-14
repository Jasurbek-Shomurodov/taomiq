import type { Metadata } from "next";
import { Inter, Manrope, Noto_Serif_Display } from "next/font/google";
import "../globals.css";
import "./admin.css";
import { TapFeedback } from "@/components/TapFeedback";
import { ThemeScript } from "./shell/theme";

const serif = Noto_Serif_Display({
  variable: "--font-noto-serif-display",
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500"], // the TQ monogram is an SVG path (components/Logo.tsx)
  display: "swap",
});
// The back office's text is Inter (docs/plans/admin-ux-pass.md, slice 8; the brand foundation leaves the body font open
// between Manrope and Inter): the variable font, so every weight is one file per subset. admin.css points the admin
// scope's --font-sans at it; the customer site keeps Manrope (src/app/[locale]/layout.tsx).
// `subsets` only picks the files that are preloaded: every subset's @font-face is in the CSS, so a letter outside
// them loads its file on demand. Preloaded: latin (Uzbek Latin, ʻ U+02BB included, English, digits) and cyrillic
// (Russian). latin-ext (85 KB) and cyrillic-ext (a name typed in Uzbek Cyrillic: қ ғ ҳ) are not: no label needs them.
const sans = Inter({ variable: "--font-inter", subsets: ["latin", "cyrillic"], display: "swap" });
// The lockup's wordmark stays in the brand's Manrope, as on the customer site (admin.css, .adm-logo). The same call
// as the public layout's, so the two share one set of @font-face rules: the build keeps the public layout's fonts in
// the stylesheet it shares with the back office (globals.css), and a different call here would state them twice.
const wordmark = Manrope({ variable: "--font-manrope", subsets: ["latin", "cyrillic"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "TAOMIQ Admin", template: "%s · TAOMIQ Admin" },
  robots: { index: false, follow: false },
};

export default function AdminRootLayout({ children }: LayoutProps<"/admin">) {
  return (
    // suppressHydrationWarning: inline scripts set data-* attributes on <html> before the first paint (the theme,
    // shell/theme.tsx; the folded sidebar, shell/rail.tsx), which React would otherwise report as a mismatch.
    <html lang="ru" className={`${serif.variable} ${sans.variable} ${wordmark.variable} antialiased`} suppressHydrationWarning>
      <head>
        {/* Light or dark from the admin_theme cookie, else the system theme, before anything is painted. */}
        <ThemeScript />
      </head>
      {/* .admin scopes the back-office kit tokens (--adm-* in globals.css). */}
      <body className="admin min-h-dvh">
        {children}
        {/* Tap feedback, as on the public site (docs/plans/tap-feedback.md). Renders nothing. */}
        <TapFeedback />
      </body>
    </html>
  );
}
