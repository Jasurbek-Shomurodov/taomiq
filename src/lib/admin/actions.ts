"use server";

import { refresh, updateTag } from "next/cache";
import { cookies } from "next/headers";
import { RedirectType, redirect } from "next/navigation";
import { getAdminDictionary } from "@/i18n/admin";
import { isLocale } from "@/i18n/config";
import { CATALOG_TAG } from "@/lib/data/catalog";
import { checkLengthRanges } from "@/lib/data/length-ranges";
import { lengthRangeMessage } from "./length-range-words";
import { notifySiteChange } from "@/lib/indexnow/ping";
import { isSupabaseConfigured, supabaseUrl } from "@/lib/supabase/env";
import { createSessionClient } from "@/lib/supabase/server";
import { scheduleTelegramDrain } from "@/lib/telegram/drain";
import { TURNSTILE_FIELD } from "@/lib/turnstile/shared";
import { recordAccessRequest } from "./access";
import { requireLengthDiscountsAccess, requireOrdersAccess, requireOwner, requireStaff } from "./auth";
import { isCalendarDay } from "./finance/month";
import { adminGoogleCallbackUrl, isAdminGoogleLoginOn } from "./google";
import { latePaymentErrorOf } from "./late-payment";
import { ADMIN_LOCALE_COOKIE, ADMIN_LOCALE_COOKIE_OPTIONS, cookieLocale, rememberStaffLocale } from "./locale";
import {
  CANCEL_REASON_MAX,
  CANCEL_REASON_MIN,
  STAFF_NOTE_MAX,
  canMove,
  formatDay,
  isCancelReason,
  isOrderStatus,
  isPaymentMethod,
  REQUEST_STATUS,
  type OrderStatus,
  type PaymentMethod,
} from "./orders";
import { isOrderView, orderWords } from "./order-words";
import { isGrantableRole } from "./roles";

export type FormState = { error?: string; ok?: string };

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
// Spaces (also no-break ones, as a money field groups thousands: "245 000") are not part of a number.
const num = (form: FormData, key: string) => Number(String(form.get(key) ?? "").replace(/\s/g, "").replace(",", "."));

// ---------- session ----------

export async function signIn(_prev: FormState, form: FormData): Promise<FormState> {
  const t = getAdminDictionary(await cookieLocale());
  if (!isSupabaseConfigured) return { error: t.login.notConfigured };
  const supabase = await createSessionClient();
  const captchaToken = text(form, TURNSTILE_FIELD);
  const { data, error } = await supabase.auth.signInWithPassword({
    email: text(form, "email"),
    password: String(form.get("password") ?? ""),
    // Turnstile token from the form, checked by Supabase itself once its CAPTCHA protection is on (ignored
    // until then). Not checked here as well: a token can be redeemed only once.
    options: captchaToken ? { captchaToken } : undefined,
  });
  if (error) return { error: error.code === "captcha_failed" ? t.login.captcha : t.login.wrongCredentials };

  const { data: staff, error: staffError } = await supabase
    .from("staff")
    .select("locale")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (staffError) {
    // Access cannot be confirmed: no session stays behind (same as the Google callback).
    console.error("admin: staff check after password sign-in failed", staffError.code, staffError.message);
    await supabase.auth.signOut({ scope: "local" });
    return { error: t.login.failed };
  }
  if (!staff) {
    // Not staff: recorded for the owner to approve (once per account), and no session stays behind.
    const outcome = await recordAccessRequest(data.user);
    await supabase.auth.signOut({ scope: "local" });
    redirect(outcome === "requested" ? "/login?error=requested" : "/login?error=not-staff");
  }
  await rememberStaffLocale(staff.locale);
  redirect("/");
}

/**
 * "Sign in with Google" on the back-office login. Supabase prepares the Google URL (PKCE: the code verifier goes
 * into a cookie on the admin host) and Google returns to the admin host's /auth/callback
 * (src/app/admin/auth/callback), which finishes the sign-in and checks the staff table. Google never grants access
 * by itself: a Google account with no staff row is signed out again there.
 */
export async function signInWithGoogle(): Promise<void> {
  if (!isAdminGoogleLoginOn()) redirect("/login");
  const supabase = await createSessionClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: adminGoogleCallbackUrl(), queryParams: { prompt: "select_account" } },
  });
  if (error || !data.url) {
    console.error("admin: Google sign-in start failed", error?.code, error?.message);
    redirect("/login?error=google");
  }
  redirect(data.url);
}

export async function signOut() {
  const supabase = await createSessionClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/**
 * The back-office language switch. Always remembered on this device (cookie, for the login page);
 * when someone is signed in, also saved on their own staff row so it follows them to other devices.
 * The database lets a staff member update only the locale column of their own row (migration 0005).
 */
export async function setAdminLocale(form: FormData): Promise<void> {
  const locale = text(form, "locale");
  if (!isLocale(locale)) return;
  (await cookies()).set(ADMIN_LOCALE_COOKIE, locale, ADMIN_LOCALE_COOKIE_OPTIONS);

  if (isSupabaseConfigured) {
    const supabase = await createSessionClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { error } = await supabase.from("staff").update({ locale }).eq("user_id", user.id);
      if (error) console.error("admin locale save failed", error.message);
    }
  }
  refresh();
}

// ---------- dishes ----------

/**
 * Adds (no id) or saves a dish. "Calculate from the tech card" (nutrition_from_card, migration 0033) is written only when
 * the form carries it (nutrition_mode=1), so a form loaded before the switch existed never turns it off. With the switch
 * on, the database sets the four values per 100 g to the card's while the card can be calculated (whatever is sent);
 * until then it keeps what is sent, so the four numbers are still required. On an existing dish the switch is written
 * only when it was changed in this form (nutrition_from_card_was carries it as the form loaded it), so a form left open
 * while someone else changed the switch does not silently turn it back.
 */
export async function saveDish(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, staff } = await requireStaff();
  const t = getAdminDictionary(staff.locale);
  const id = text(form, "id");

  const fromCard = form.get("nutrition_from_card") === "on";
  const fromCardWas = form.get("nutrition_from_card_was");
  const writeFromCard =
    form.get("nutrition_mode") === "1" &&
    // A new dish always takes the form's value; a form without the loaded value (older than it) as before.
    (!id || (fromCardWas !== "1" && fromCardWas !== "0") || (fromCardWas === "1") !== fromCard);

  const row = {
    name_ru: text(form, "name_ru"),
    name_uz: text(form, "name_uz"),
    // Optional: empty means the English site shows the Russian name (src/lib/data/localized.ts).
    name_en: text(form, "name_en"),
    photo_url: text(form, "photo_url") || null,
    default_weight_g: Math.round(num(form, "default_weight_g")),
    kcal_100: num(form, "kcal_100"),
    protein_100: num(form, "protein_100"),
    fat_100: num(form, "fat_100"),
    carbs_100: num(form, "carbs_100"),
    ingredients_ru: text(form, "ingredients_ru"),
    ingredients_uz: text(form, "ingredients_uz"),
    ingredients_en: text(form, "ingredients_en"),
    // Each code once. The checkboxes offer the fixed list (src/lib/allergens.ts) and keep any older code the dish had.
    allergens: [...new Set(form.getAll("allergens").map(String))].filter((code) => /^[a-z_]{1,32}$/.test(code)),
    verified: form.get("verified") === "on",
    active: form.get("active") === "on",
    ...(writeFromCard ? { nutrition_from_card: fromCard } : {}),
    updated_at: new Date().toISOString(),
  };

  if (!row.name_ru || !row.name_uz) return { error: t.dish.namesRequired };
  if (!(row.default_weight_g > 0)) return { error: t.dish.weightRequired };
  for (const key of ["kcal_100", "protein_100", "fat_100", "carbs_100"] as const) {
    if (!Number.isFinite(row[key]) || row[key] < 0) return { error: t.dish.nutritionNumbers };
  }

  const { error } = id
    ? await supabase.from("dishes").update(row).eq("id", id)
    : await supabase.from("dishes").insert(row);
  if (error) {
    // dishes_archived_not_active (0023): an archived dish cannot be switched on.
    if (error.code === "23514" && error.message.includes("dishes_archived_not_active")) {
      return { error: t.dishArchive.restoreFirst };
    }
    return { error: t.common.saveFailed(error.message) };
  }

  updateTag(CATALOG_TAG);
  notifySiteChange({ kind: "dish" });
  // The owner group's change notice (migration 0042), after the response.
  scheduleTelegramDrain();
  redirect("/dishes");
}

/**
 * Archives (archive=1) or restores a dish (docs/plans/zarkebab-feature-port.md, slice 7): dishes are archived, not
 * deleted, so old menus, orders and tech cards keep them. The database refuses to archive a dish that is on the 30-day
 * menu (dish_on_menu, detail: how many places) and switches an archived dish off for the site (migration 0023); a
 * restored dish stays switched off until someone turns it on again.
 */
export async function setDishArchived(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, staff } = await requireStaff();
  const t = getAdminDictionary(staff.locale);
  const id = text(form, "id");
  const archive = text(form, "archive") === "1";
  if (!UUID_RE.test(id)) return { error: t.dishArchive.notFound };

  const { data, error } = await supabase
    .from("dishes")
    .update({ archived_at: archive ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id");
  if (error) {
    if (error.message.includes("dish_on_menu")) {
      const places = Number(error.details);
      return { error: t.dishArchive.onMenu(Number.isSafeInteger(places) ? places : 0) };
    }
    console.error("dishes: archive failed", error.code);
    return { error: t.dishArchive.failed };
  }
  if (!data?.length) return { error: t.dishArchive.notFound };

  updateTag(CATALOG_TAG);
  notifySiteChange({ kind: "dish" });
  refresh();
  scheduleTelegramDrain();
  return { ok: archive ? t.dishArchive.archived : t.dishArchive.restored };
}

// ---------- programs and prices ----------

const PROGRAM_PHOTO_BUCKET = "program-photos";

/**
 * The start of every public URL in the program-photos bucket of this project, built the way supabase-js builds
 * it (getPublicUrl), so a trailing slash in the environment value does not matter. Empty without a project URL.
 */
function programPhotoPrefix(): string {
  const base = supabaseUrl.trim();
  if (!base) return "";
  try {
    return new URL(`storage/v1/object/public/${PROGRAM_PHOTO_BUCKET}/`, base.endsWith("/") ? base : `${base}/`).href;
  } catch {
    return "";
  }
}

/**
 * The object name of a program photo URL, or null when the URL is not a file in this project's program-photos
 * bucket. PhotoField (src/app/admin/kit/PhotoField.tsx) names files `<uuid>.jpg`, at the bucket's top level.
 */
function programPhotoObject(url: string): string | null {
  const prefix = programPhotoPrefix();
  if (!prefix || !url.startsWith(prefix)) return null;
  const objectName = url.slice(prefix.length);
  return /^[A-Za-z0-9][A-Za-z0-9_-]*\.jpg$/.test(objectName) ? objectName : null;
}

export async function saveProgram(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, staff } = await requireOwner();
  const t = getAdminDictionary(staff.locale);
  const id = text(form, "id");

  // The public site renders this URL, so only a file uploaded to this project's bucket is accepted.
  const photoUrl = text(form, "photo_url");
  if (photoUrl && !programPhotoObject(photoUrl)) return { error: t.programs.photoInvalid };

  // The photo the form was loaded with. A form left open elsewhere may be stale, so the photo is written only when
  // this save changes it, and only if the row still holds the photo the form started from: otherwise a stale form
  // would put an old, already removed file back and remove the current one.
  const loadedPhoto = text(form, "photo_url_prev");
  const photoChanged = photoUrl !== loadedPhoto;

  const fields = {
    tagline_ru: text(form, "tagline_ru"),
    tagline_uz: text(form, "tagline_uz"),
    description_ru: text(form, "description_ru"),
    description_uz: text(form, "description_uz"),
    // Optional: empty means the English site shows the Russian text (src/lib/data/localized.ts).
    tagline_en: text(form, "tagline_en"),
    description_en: text(form, "description_en"),
    active: form.get("active") === "on",
  };
  let update = supabase
    .from("programs")
    .update(photoChanged ? { ...fields, photo_url: photoUrl || null } : fields)
    .eq("id", id);
  if (photoChanged) update = loadedPhoto ? update.eq("photo_url", loadedPhoto) : update.is("photo_url", null);
  const { data: updated, error } = await update.select("id, slug");
  if (error) return { error: t.common.saveFailed(error.message) };
  if (photoChanged && updated.length === 0) return { error: t.programs.photoStale };

  for (const variantId of form.getAll("variant_id").map(String)) {
    const price = Math.round(num(form, `price_${variantId}`));
    // Meals are changed with the level's own Edit since migration 0046 (lib/admin/levels.ts, which re-fits the menu);
    // a form that still sends them (one loaded before) keeps writing them.
    const mealsSent = form.get(`meals_${variantId}`) !== null;
    const meals = Math.round(num(form, `meals_${variantId}`));
    if (!(price >= 0) || (mealsSent && !(meals >= 1))) return { error: t.programs.priceMeals };
    const { error: variantError } = await supabase
      .from("program_variants")
      .update({ price_per_day: price, ...(mealsSent ? { meals_per_day: meals } : {}), active: form.get(`active_${variantId}`) === "on" })
      .eq("id", variantId);
    if (variantError) {
      // Migration 0046: a level on the site needs a price; an archived level (archived in another window) stays off.
      if (variantError.message.includes("program_variants_active_priced")) return { error: t.levels.needsPriceToShow };
      if (variantError.message.includes("program_variants_archived_hidden")) return { error: t.levels.archivedLevel };
      return { error: t.common.saveFailed(variantError.message) };
    }
  }

  updateTag(CATALOG_TAG);
  notifySiteChange({ kind: "program", slug: updated?.[0]?.slug ?? null });
  scheduleTelegramDrain();

  // The row now points at the new photo (or none) and the site's catalogue cache is refreshed: remove the file
  // it replaced. Only when the row update went through, and only a file of this bucket. Skipped when a price
  // fails above, so the cached site never points at a removed file; that file and a failed removal stay as an
  // orphan (accepted, docs/plans/program-photos.md) and do not fail the save.
  const oldObject = photoChanged && loadedPhoto ? programPhotoObject(loadedPhoto) : null;
  if (oldObject && updated && updated.length > 0) {
    const { error: removeError } = await supabase.storage.from(PROGRAM_PHOTO_BUCKET).remove([oldObject]);
    if (removeError) console.error("admin: removing the replaced program photo failed", oldObject, removeError.message);
  }

  return { ok: t.common.saved };
}

/**
 * The length discounts card (docs/plans/any-length-orders.md, slice 3): owners and managers save the whole list of
 * ranges at once. The fields come as parallel lists in the rows' order (`from`, `to`, `discount`, `trial` "1"/"0"),
 * are checked as the card checks them (checkLengthRanges) and go to public.save_length_discounts (migration 0054),
 * which checks them again and replaces the table in one transaction: a half-saved list is impossible.
 */
export async function saveDurations(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, staff } = await requireLengthDiscountsAccess();
  const t = getAdminDictionary(staff.locale);
  const list = (key: string) => form.getAll(key).map((value) => String(value));
  const from = list("from");
  const to = list("to");
  const discount = list("discount");
  const trial = list("trial");
  if (to.length !== from.length || discount.length !== from.length || trial.length !== from.length) {
    return { error: t.programs.rangesRefused };
  }
  const checked = checkLengthRanges(
    from.map((value, i) => ({ from: value, to: to[i], discount: discount[i], trial: trial[i] === "1" })),
  );
  if (!checked.ok) return { error: lengthRangeMessage(checked.problem, t) };

  const { error } = await supabase.rpc("save_length_discounts", { p_rows: checked.ranges });
  if (error) {
    // The same rules as checkLengthRanges, so these only follow a change made meanwhile in another window.
    if (/length_ranges_overlap|durations_no_overlap|bad_length_ranges/.test(error.message)) {
      return { error: t.programs.rangesRefused };
    }
    return { error: t.common.saveFailed(error.message) };
  }
  updateTag(CATALOG_TAG);
  notifySiteChange({ kind: "durations" });
  scheduleTelegramDrain();
  return { ok: t.common.saved };
}

// ---------- orders (owners and managers) ----------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Moves an order one step along new → confirmed → paid → active → completed, or cancels an open one.
 * The update only applies if the order is still in the status the page showed, so a stale tab or a
 * double click never skips a step. Marking it paid needs the payment method (`payment_method`), cancelling needs
 * a reason (`cancel_reason`); the database holds the same rules (private.check_order_status_fields, 0018) and records
 * the move in the order's history.
 *
 * An order whose start date has passed is marked paid only with a new one (`start_date`): both are written in one step
 * by public.staff_mark_order_paid (migration 0056), as staff may not write the date themselves. Without the field the
 * plain update below is refused by the same rule (start_date_passed).
 */
export async function setOrderStatus(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, staff } = await requireOrdersAccess();
  const t = getAdminDictionary(staff.locale);
  const id = text(form, "id");
  const from = text(form, "from");
  const to = text(form, "to");
  if (!UUID_RE.test(id) || !isOrderStatus(from) || !isOrderStatus(to) || !canMove(from, to)) {
    return { error: t.order.badTransition };
  }
  // A request (status "new") is moved on its own page, whose answers name the request.
  const words = orderWords(t, from === REQUEST_STATUS ? "request" : "order").order;

  const update: { status: OrderStatus; payment_method?: PaymentMethod; cancel_reason?: string } = { status: to };
  if (to === "paid") {
    const method = text(form, "payment_method");
    if (!isPaymentMethod(method)) return { error: t.order.methodRequired };
    update.payment_method = method;
    const startDate = text(form, "start_date");
    if (startDate) return markPaidFrom(id, method, startDate);
  }
  if (to === "cancelled") {
    const reason = text(form, "cancel_reason");
    if (!isCancelReason(reason)) return { error: t.order.reasonRequired(CANCEL_REASON_MIN, CANCEL_REASON_MAX) };
    update.cancel_reason = reason;
  }

  const { data, error } = await supabase
    .from("orders")
    .update(update)
    .eq("id", id)
    .eq("status", from)
    .select("id");
  if (error) {
    // check_order_status() in the database enforces the same rule as canMove().
    if (error.message.includes("invalid_transition")) return { error: t.order.badTransition };
    if (error.message.includes("payment_method_required")) return { error: t.order.methodRequired };
    if (error.message.includes("cancel_reason_required")) {
      return { error: t.order.reasonRequired(CANCEL_REASON_MIN, CANCEL_REASON_MAX) };
    }
    const late = latePaymentErrorOf(error.message);
    if (late) {
      // The start date passed while the page was open: it is read again and asks for a new one.
      refresh();
      return { error: t.order.lateStart.errors[late] };
    }
    console.error("orders: status change failed", error.code);
    return { error: t.common.saveFailed(error.code || "—") };
  }

  // A move to paid or cancelled queues an owner-group message (migration 0026): delivered after the response.
  scheduleTelegramDrain();
  refresh();
  if (!data?.length) return { error: words.statusChanged };
  return { ok: t.order.statusSet(t.orders.statuses[to]) };
}

/** Marks an order awaiting payment paid and moves its passed start date, in one step (setOrderStatus above). */
async function markPaidFrom(id: string, method: PaymentMethod, startDate: string): Promise<FormState> {
  const { supabase, staff } = await requireOrdersAccess();
  const t = getAdminDictionary(staff.locale);
  if (!isCalendarDay(startDate)) return { error: t.order.lateStart.errors.invalid_date };

  const { error } = await supabase.rpc("staff_mark_order_paid", {
    p_id: id,
    p_payment_method: method,
    p_start_date: startDate,
  });
  if (error) {
    const late = latePaymentErrorOf(error.message);
    // Someone else moved the order meanwhile, or the days moved on: the page shows it as it is now.
    if (late || error.message.includes("invalid_transition")) refresh();
    if (late) return { error: t.order.lateStart.errors[late] };
    if (error.message.includes("invalid_transition")) return { error: t.order.statusChanged };
    if (error.message.includes("payment_method_required")) return { error: t.order.methodRequired };
    if (error.message.includes("not_found")) return { error: t.order.notFound };
    if (error.code === "42501") return { error: t.orderForm.errors.notAllowed };
    console.error("orders: staff_mark_order_paid failed", error.code);
    return { error: t.common.saveFailed(error.code || "—") };
  }

  scheduleTelegramDrain();
  refresh();
  return { ok: t.order.lateStart.saved(t.orders.statuses.paid, formatDay(startDate, staff.locale)) };
}

export async function saveOrderNote(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, staff } = await requireOrdersAccess();
  const t = getAdminDictionary(staff.locale);
  const id = text(form, "id");
  const note = text(form, "staff_note");
  // The page that sent it (a request's or an order's), for the not-found answer's word.
  const view = text(form, "view");
  const words = orderWords(t, isOrderView(view) ? view : "order").order;
  if (!UUID_RE.test(id)) return { error: words.notFound };
  if (note.length > STAFF_NOTE_MAX) return { error: t.order.noteTooLong(STAFF_NOTE_MAX) };

  const { data, error } = await supabase.from("orders").update({ staff_note: note }).eq("id", id).select("id");
  if (error) return { error: t.common.saveFailed(error.message) };
  if (!data?.length) return { error: words.notFound };

  refresh();
  return { ok: t.order.noteSaved };
}

// ---------- team (owner only) ----------

/**
 * Approve, decline and remove go through the functions of migration 0008, which check the owner again and fix the
 * granted role to admin; a role change (and a manager approval) goes through set_staff_role (0011), which checks the
 * owner too and never touches an owner. A request that was already handled (another tab), or a member who can no
 * longer be changed, comes back as P0002: the page is refreshed and says so. Errors are logged with codes only; the
 * rows hold personal data.
 *
 * Every success ends on a fresh, plain /team (redirect, replacing the history entry), so a "the role could not be
 * set" notice from an earlier approval (/team?error=role&user=…) never outlives the next change. The row a success
 * touched leaves the page or is mounted anew (team/page.tsx keys member rows by role), so no earlier error line
 * stays beside it either.
 */
const TEAM_PATH = "/team";
type TeamFn = "approve_staff_request" | "decline_staff_request" | "remove_staff" | "set_staff_role";
type AdminDict = ReturnType<typeof getAdminDictionary>;
type OwnerClient = Awaited<ReturnType<typeof requireOwner>>["supabase"];

/** The owner's session, their texts and the account the form is about (null when the id is not a uuid). */
async function teamSession(form: FormData): Promise<{ supabase: OwnerClient; t: AdminDict; userId: string | null }> {
  const { supabase, staff } = await requireOwner();
  const userId = text(form, "user_id");
  return { supabase, t: getAdminDictionary(staff.locale), userId: UUID_RE.test(userId) ? userId : null };
}

/** One team function call: null when it worked, else the error code. */
async function teamRpc(supabase: OwnerClient, fn: TeamFn, args: Record<string, string>): Promise<string | null> {
  const { error } = await supabase.rpc(fn, args);
  if (!error) return null;
  console.error(`team: ${fn} failed`, error.code, error.message);
  return error.code || "unknown";
}

async function teamCall(
  form: FormData,
  fn: "approve_staff_request" | "decline_staff_request" | "remove_staff",
  gone: (t: AdminDict) => string,
): Promise<FormState> {
  const { supabase, t, userId } = await teamSession(form);
  if (!userId) return { error: gone(t) };

  const code = await teamRpc(supabase, fn, { p_user_id: userId });
  if (code === "P0002") {
    refresh();
    return { error: gone(t) };
  }
  if (code !== null) return { error: t.team.failed };
  scheduleTelegramDrain();
  redirect(TEAM_PATH, RedirectType.replace);
}

/**
 * Lets a waiting (or declined) account in with the role the owner picked (admin or manager). approve_staff_request
 * always grants admin; a manager is one more call, set_staff_role. If that second call fails, the person is in as an
 * admin: their request row (and with it its error line) is gone from the page, so the page itself says so. The
 * address carries only their user id (a uuid, never the email); the page finds the email in the team list it loads.
 */
export async function approveAccess(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, t, userId } = await teamSession(form);
  if (!userId) return { error: t.team.gone };
  // A page loaded before roles could be picked sends none: it meant admin, the only role then.
  const role = text(form, "role") || "admin";
  if (!isGrantableRole(role)) return { error: t.team.failed };

  const code = await teamRpc(supabase, "approve_staff_request", { p_user_id: userId });
  if (code === "P0002") {
    refresh();
    return { error: t.team.gone };
  }
  if (code !== null) return { error: t.team.failed };
  scheduleTelegramDrain();

  if (role !== "admin" && (await teamRpc(supabase, "set_staff_role", { p_user_id: userId, p_role: role })) !== null) {
    redirect(`${TEAM_PATH}?${new URLSearchParams({ error: "role", user: userId })}`, RedirectType.replace);
  }
  redirect(TEAM_PATH, RedirectType.replace);
}

/**
 * Switches a team member between admin and manager. On success: a fresh /team, where the badge shows the new role
 * and the member's controls are mounted anew (keyed by role), so an earlier error line beside them is gone.
 */
export async function changeStaffRole(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, t, userId } = await teamSession(form);
  if (!userId) return { error: t.team.roleGone };
  const role = text(form, "role");
  if (!isGrantableRole(role)) return { error: t.team.failed };

  const code = await teamRpc(supabase, "set_staff_role", { p_user_id: userId, p_role: role });
  if (code === "P0002") {
    refresh();
    return { error: t.team.roleGone };
  }
  if (code !== null) return { error: t.team.failed };
  scheduleTelegramDrain();
  redirect(TEAM_PATH, RedirectType.replace);
}

export async function declineAccess(_prev: FormState, form: FormData): Promise<FormState> {
  return teamCall(form, "decline_staff_request", (t) => t.team.gone);
}

export async function removeStaff(_prev: FormState, form: FormData): Promise<FormState> {
  return teamCall(form, "remove_staff", (t) => t.team.notRemovable);
}
