import { contacts } from "@/lib/contacts";

export const site = {
  name: "TAOMIQ",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://taomiq.uz",
  /** @deprecated Read contacts.telegram.url from src/lib/contacts.ts. Kept for files not yet switched over. */
  telegram: contacts.telegram.url,
};
