/**
 * TAOMIQ's public contact and social details: the one place the site reads them from.
 *
 * An empty value means "we don't have it yet": the site hides that link or line instead of showing a placeholder.
 * Fill a value in here and every page, the footer, structured data and llms.txt pick it up.
 */

type Social = {
  /** The account name without "@", e.g. "taom_iq". */
  handle: string;
  /** The full https link to the account. */
  url: string;
};

export const contacts = {
  telegram: { handle: "taom_iq", url: "https://t.me/taom_iq" } satisfies Social,
  /** Not set up yet. */
  instagram: { handle: "", url: "" } satisfies Social,
  /** Not set up yet. */
  youtube: { handle: "", url: "" } satisfies Social,
  /** Public phone in +998XXXXXXXXX form. None yet. */
  phone: "",
  /** Public email. None yet. */
  email: "",
} as const;

export type SocialKey = "telegram" | "instagram" | "youtube";

/** The social accounts that exist, in display order, with their label. */
export const socialLinks: { key: SocialKey; label: string; handle: string; url: string }[] = (
  [
    ["telegram", "Telegram"],
    ["instagram", "Instagram"],
    ["youtube", "YouTube"],
  ] as const
)
  .map(([key, label]) => ({ key, label, ...contacts[key] }))
  .filter((s) => s.url !== "");
