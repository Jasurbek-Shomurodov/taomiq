import "server-only";
import { cookies } from "next/headers";
import { storedLocale, type Locale } from "@/i18n/config";
import { defaultAdminLocale } from "@/i18n/admin";

/**
 * The back-office language. Signed in, it is staff.locale (it follows the person across devices; see
 * requireStaff()). Before sign-in (login and setup pages) it comes from this cookie, which the language
 * switch and a successful sign-in keep equal to the person's choice on this device.
 */
export const ADMIN_LOCALE_COOKIE = "admin_locale";

export const ADMIN_LOCALE_COOKIE_OPTIONS = {
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
  sameSite: "lax",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
} as const;

export async function cookieLocale(): Promise<Locale> {
  const value = (await cookies()).get(ADMIN_LOCALE_COOKIE)?.value ?? "";
  return storedLocale(value) ?? defaultAdminLocale;
}

/**
 * After a successful sign-in (password or Google): the saved language wins over the login page's, so remember
 * the staff member's staff.locale on this device for the next login page. Ignores anything that is not a locale.
 */
export async function rememberStaffLocale(value: unknown): Promise<void> {
  const locale = storedLocale(value);
  if (locale) {
    (await cookies()).set(ADMIN_LOCALE_COOKIE, locale, ADMIN_LOCALE_COOKIE_OPTIONS);
  }
}
