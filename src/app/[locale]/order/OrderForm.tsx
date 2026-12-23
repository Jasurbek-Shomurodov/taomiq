"use client";

import { ArrowLeft, ArrowRight } from "@/components/icons";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import {
  ViewTransition,
  addTransitionType,
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { DealBadge } from "@/components/DealBadge";
import { IngredientStrip, type StripIngredient } from "@/components/IngredientStrip";
import { RollingNumber } from "@/components/motion/RollingNumber";
import { Turnstile } from "@/components/Turnstile";
import type { Dictionary } from "@/i18n";
import { formatSum, plural, type Locale } from "@/i18n/config";
import { formatDate, formatDay } from "@/lib/dates";
import {
  ALLERGEN_KEYS,
  allergenName,
  composeExclusions,
  exclusionPrefix,
  normalizeTags,
  type AllergenKey,
} from "@/lib/allergens";
import { track } from "@/lib/analytics/client";
import { activePromotions, bestPromotion, promotionCovers, promotionLine, promotionRule, type Promotion } from "@/lib/data/promotions";
import { lengthDiscountLine, lengthRulesText, pctText } from "@/lib/data/length-words";
import { lengthMarkup, pricePerDay, type Duration } from "@/lib/data/types";
import { haptic, invalidFeedback } from "@/lib/feedback";
import { tashkentToday } from "@/lib/order/days";
import { submitOrder, type OrderGeneralError, type OrderState } from "@/lib/order/actions";
import {
  clearDraft,
  parseDraft,
  readDraftRaw,
  readFreshDraft,
  resolveDraft,
  writeDraft,
  type DraftChoices,
} from "@/lib/order/draft";
import {
  FIELD_STEP,
  LIMITS,
  ORDER_DAYS_MAX,
  ORDER_DAYS_MIN,
  ORDER_FIELDS,
  ORDER_STEPS,
  addDays,
  firstDeliveryDate,
  firstErrorField,
  formatPhone,
  fullPhone,
  isOrderDays,
  isUzMobile,
  isWeekend,
  parseOrderDays,
  phoneFromInput,
  validateOrder,
  weekday,
  type FieldErrors,
  type OrderField,
  type OrderStep,
} from "@/lib/order/rules";
import { LocationShare, type SharedLocation } from "./LocationShare";
import { StepProgress } from "./StepProgress";

export type OrderProgram = {
  /** programs.id: the promotions name the programs they cover by it. */
  id: string;
  slug: string;
  name: string;
  tagColor: string;
  tagline: string;
  variants: { id: string; kcal: number; meals: number; price: number }[];
};

/**
 * Fields filled in on the server for a signed-in customer: their saved delivery details (migration 0030), or an earlier
 * order of theirs (?repeat=). Undefined fields keep the form's own defaults.
 */
export type OrderPrefill = {
  days?: number;
  weekdaysOnly?: boolean;
  address?: string;
  window?: string;
  comment?: string;
  /** The free text only; the allergens are in exclusionTags (taken apart from a repeated order with parseExclusions). */
  exclusions?: string;
  exclusionTags?: readonly string[];
};

type Props = {
  locale: Locale;
  t: Dictionary["order"];
  /** The allergen chips' words (title, swap rule, traces line). */
  ta: Dictionary["allergens"];
  programs: OrderProgram[];
  durations: Duration[];
  windows: string[];
  cutoffHour: number;
  earliest: string;
  latest: string;
  initialProgram: string;
  initialVariant: string;
  source: Record<string, string>;
  telegramUrl: string;
  /** Pre-filled from the signed-in customer's profile; empty when signed out. Phone: the 9 digits after +998. */
  initialName?: string;
  initialPhone?: string;
  /** Turnstile site key, "" when the bot check is off (src/lib/turnstile/config.ts). */
  turnstileKey: string;
  /** "The trial costs the same per day as a week", under the durations; "" when that is not so (trialAtWeekPrice). */
  trialNote?: string;
  /** The Tashkent day the page was rendered on ("YYYY-MM-DD"): the promotions' days are compared with it. */
  today?: string;
  /**
   * The promotions the public may see, not ended (docs/plans/promotions.md): the form checks their days against the
   * clock and prices each program and length with the best one, as the database charges it.
   */
  promotions?: readonly Promotion[];
  /**
   * Their words in the page's language (dictionary `durations`): the summary's line, the rule under the lengths, and
   * the screen readers' name of a struck-through price.
   */
  promoWords?: { promoLine: string; promoRule: string; promoRuleUntil: string; regularPrice: string };
  /**
   * Orders of any length 1..60 with length discounts (dictionary `durations`, docs/plans/any-length-orders.md): the rule
   * under the lengths, the summary's discount line and its base price.
   */
  lengthWords?: {
    anyLength: string;
    lengthRules: string;
    lengthRule: string;
    dayForms: readonly string[];
    lengthLine: string;
    basePrice: string;
  };
  prefill?: OrderPrefill;
  /** Signed in: the "Save for next time" checkbox is shown (unticked). */
  canSaveDelivery?: boolean;
  /**
   * Customer sign-in is on (isAccountEnabled): the line by the order button says pauses are made in the account;
   * otherwise by a message to the manager, as the home page's "included" list says.
   */
  pauseInAccount?: boolean;
  /** One line above the form: where a repeated order's fields came from, or why one could not be used. */
  notice?: string;
  /**
   * The page was opened without ?program=, ?repeat= or a valid ?days=: the plan choices saved on this device
   * (src/lib/order/draft.ts) may be offered back ("Continue your order?"). A link that picks the plan always wins over
   * a saved draft.
   */
  resumable?: boolean;
  /**
   * Per level id, the strip of its most used products under the level chips (components/IngredientStrip.tsx), names
   * already in the page's language; a level without a list has no entry and no strip.
   */
  ingredientStrips?: Record<string, StripIngredient[]>;
  /** The strip's words (title, link, the row's name). */
  ti?: Pick<Dictionary["ingredients"], "title" | "stripAll" | "stripRegion">;
};

/** The order length chosen at first: a week, else the shortest tier that is not a trial, else the first. */
function defaultDays(durations: Duration[]): number {
  return (durations.find((d) => d.days === 7) ?? durations.find((d) => !d.is_trial) ?? durations[0]).days;
}

/** A length typed in the "Other" field: digits only, at most two. */
const daysDigits = (text: string) => text.replace(/\D/g, "").slice(0, 2);

/** The defaults without promotions. */
const NO_PROMOTIONS: readonly Promotion[] = [];
const NO_PROMO_WORDS = { promoLine: "", promoRule: "", promoRuleUntil: "", regularPrice: "" };
const NO_LENGTH_WORDS = { anyLength: "", lengthRules: "", lengthRule: "", dayForms: [], lengthLine: "", basePrice: "" };

/** The clock, for the promotions' first and last days: checked every minute while the form is open. */
function subscribeMinute(onChange: () => void) {
  const timer = window.setInterval(onChange, 60_000);
  return () => window.clearInterval(timer);
}

/** How many start dates are offered as chips. */
const DATE_CHOICES = 21;

/** A send without an answer this long shows "Still sending…" under the button. */
const STILL_SENDING_MS = 8000;

/**
 * What the form shows: the server's answer, or "offline" when the browser is offline (nothing is sent) or the request
 * failed on the way (the order may or may not be saved; the next tap sends the same request id, so it can't be doubled).
 */
type FormState = Omit<OrderState, "error"> & { error?: OrderGeneralError | "offline" };

/** The phone field's caret after `count` digits of the formatted number ("90 1|23 45 67" after 3). */
function caretAfterDigits(formatted: string, count: number): number {
  if (count <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (/\d/.test(formatted[i]) && ++seen === count) return i + 1;
  }
  return formatted.length;
}

const fieldId = (field: OrderField) => `order-${field}`;

/** The saved draft changes in another tab: offer what it holds now. */
function subscribeDraft(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/** Host of an external page that sent the visitor here, if any. */
function externalReferrer(): string {
  try {
    const url = new URL(document.referrer);
    return url.host && url.host !== window.location.host ? url.host : "";
  } catch {
    return "";
  }
}

/**
 * A random v4 UUID: the order's request id. crypto.randomUUID needs a secure context (https or localhost); a phone
 * testing the dev server over the LAN falls back to getRandomValues.
 */
function newRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function focusField(field: OrderField | undefined) {
  if (!field) return;
  const element = document.getElementById(fieldId(field));
  // Focus without the browser's own jump, then one smooth scroll that puts the field mid-screen (above the bar).
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({ block: "center", behavior: "smooth" });
  // The site's one invalid-submit signal (src/lib/feedback.ts, docs/plans/tap-feedback.md): the field (the text box,
  // the phone frame, the consent row or the choice group) shakes once and the phone gives the error pulse. Called
  // here, not left to the document observer, because the phone steps' Next is not a submit and a field on another
  // step is not on screen until its step is.
  invalidFeedback(element);
}

/**
 * Phones (below md) show one section at a time. The other sections stay rendered, only hidden with
 * display: none (`max-md:hidden`), so their inputs keep their values and are still part of the FormData the
 * submit sends; `noValidate` means the browser never tries to validate or focus a hidden input. Read only in
 * event handlers and effects, never during render: server and client both render step 1 first.
 */
const isStepped = () => !window.matchMedia("(min-width: 48rem)").matches;

/*
 * The step lives in component state only, never in the URL or the browser history: the page's Back button goes
 * to the previous step, the browser's Back leaves the page (the page is kept, so Forward returns to the same step
 * with every answer). History entries were tried and dropped: kept pages (<Activity>), reloads and Next's own
 * history writes made the browser's Back on this form sometimes a dead tap.
 */
const LAST_STEP = (ORDER_STEPS - 1) as OrderStep;
const stepHeadingId = (step: OrderStep) => `order-step-${step + 1}`;
/** After a step change the bar's button ignores taps this long, so a quick second tap never lands on the next one. */
const SETTLE_MS = 400;

/** The errors of one step's fields, or of every other step's. */
function errorsOf(errors: FieldErrors, step: OrderStep, keep: boolean): FieldErrors {
  const result: FieldErrors = {};
  for (const field of ORDER_FIELDS) {
    if (errors[field] && (FIELD_STEP[field] === step) === keep) result[field] = errors[field];
  }
  return result;
}

/**
 * After an order went through, the server redirects to the success page while this page is kept (hidden) for
 * back/forward. The kept form would still hold the name, phone, address and consent, one tap from a second order,
 * so the form body is replaced by a fresh one (new key): Back from the success page shows an empty form at step 1,
 * with the URL's program and level chosen again.
 */
export function OrderForm(props: Props) {
  const [round, setRound] = useState(0);
  // Analytics: the step last sent as order_step_viewed. Kept here, across rounds: the fresh form after an order is
  // only seen through Back, which is a page shown again, not a step viewed, so its step 1 counts as already sent.
  const viewedStepRef = useRef<OrderStep | null>(null);
  const placed = useCallback(() => {
    viewedStepRef.current = 0;
    // The order is placed: the saved plan choices are done with (the success page clears them too).
    clearDraft();
    setRound((n) => n + 1);
  }, []);
  // The fresh form after an order starts empty, as before: no prefill, no repeat line and no "continue your order".
  const fresh = round === 0 ? {} : { prefill: undefined, notice: "", resumable: false };
  return <OrderFormBody key={round} {...props} {...fresh} onPlaced={placed} viewedStepRef={viewedStepRef} />;
}

function OrderFormBody({
  locale,
  t,
  ta,
  programs,
  durations,
  windows,
  cutoffHour,
  earliest,
  latest,
  initialProgram,
  initialVariant,
  source,
  telegramUrl,
  initialName = "",
  initialPhone = "",
  turnstileKey,
  trialNote = "",
  today = "",
  promotions = NO_PROMOTIONS,
  promoWords = NO_PROMO_WORDS,
  lengthWords = NO_LENGTH_WORDS,
  prefill,
  canSaveDelivery = false,
  pauseInAccount = false,
  notice = "",
  resumable = false,
  ingredientStrips,
  ti,
  onPlaced,
  viewedStepRef,
}: Props & { onPlaced: () => void; viewedStepRef: RefObject<OrderStep | null> }) {
  // A send that got no answer from the action: still in flight, or lost on the way (no connection, a dropped request,
  // a proxy's error page). The order may be saved then, so a correction after it needs a new request id (changed()).
  const unanswered = useRef(false);
  /**
   * The order action, wrapped so a network failure becomes a calm message instead of the page's error screen (an action
   * that throws would replace the whole form, and every answer with it). Offline: nothing is sent. The redirect to the
   * success page is Next's own throw and passes through.
   */
  const send = async (previous: FormState, formData: FormData): Promise<FormState> => {
    if (navigator.onLine === false) return { error: "offline" };
    unanswered.current = true;
    try {
      const answer = await submitOrder(previous as OrderState, formData);
      unanswered.current = false;
      return answer;
    } catch (error) {
      unstable_rethrow(error);
      // TypeError: fetch failed (no connection, or it dropped). Anything else is an answer that was not the action's.
      return { error: error instanceof TypeError ? "offline" : "failed" };
    }
  };
  const [state, formAction, pending] = useActionState<FormState, FormData>(send, {});
  // "Still sending…" after STILL_SENDING_MS: each send has a number, and the timer marks only its own send as slow.
  const [sendCount, setSendCount] = useState(0);
  const [slowSend, setSlowSend] = useState(-1);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setSlowSend(sendCount), STILL_SENDING_MS);
    return () => window.clearTimeout(timer);
  }, [pending, sendCount]);
  const slow = pending && slowSend === sendCount;

  // Every field is controlled, so nothing typed is lost when the server returns an error.
  const [programSlug, setProgramSlug] = useState(initialProgram);
  const [variantId, setVariantId] = useState(initialVariant);
  // The length (docs/plans/any-length-orders.md): one of the tier chips (`picked`), or any 1..60 typed under "Other"
  // (`custom`, `daysText`). A prefilled length that is not a chip opens "Other" with it.
  const isChip = (n: number) => durations.some((d) => d.days === n);
  const prefillDays = prefill?.days;
  const initialDays = isOrderDays(prefillDays) ? prefillDays : defaultDays(durations);
  const [picked, setPicked] = useState(() => (isChip(initialDays) ? initialDays : defaultDays(durations)));
  const [custom, setCustom] = useState(() => !isChip(initialDays));
  const [daysText, setDaysText] = useState(String(initialDays));
  /** The order's length; null while the "Other" field holds no length 1..60. */
  const days: number | null = custom ? parseOrderDays(daysText) : picked;
  /** Puts a length in the form: its chip, or "Other" with it typed in. */
  const setLength = (n: number) => {
    setDaysText(String(n));
    if (isChip(n)) {
      setCustom(false);
      setPicked(n);
    } else {
      setCustom(true);
    }
  };
  const [weekdaysOnly, setWeekdaysOnly] = useState(prefill?.weekdaysOnly ?? false);
  // Allowed start dates. The server sends a fresh range when the cutoff passed while the page was open.
  const [range, setRange] = useState({ earliest, latest });
  // The earliest allowed date; a repeated weekdays-only order moves a weekend to the next Monday.
  const [startDate, setStartDate] = useState(() => {
    const first = firstDeliveryDate(earliest, prefill?.weekdaysOnly ?? false);
    return first <= latest ? first : earliest;
  });
  const defaultWindow = windows[1] ?? windows[0] ?? "";
  const [address, setAddress] = useState(prefill?.address ?? "");
  // "Share my location": an optional point beside the address, in this state only (never the draft, a URL or analytics),
  // and never prefilled: saved delivery details and repeated orders carry no point.
  const [location, setLocation] = useState<SharedLocation | null>(null);
  const [deliveryWindow, setDeliveryWindow] = useState(
    prefill?.window && windows.includes(prefill.window) ? prefill.window : defaultWindow,
  );
  const [comment, setComment] = useState(prefill?.comment ?? "");
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);
  // "Anything to leave out?": the allergen chips, and the free text for anything else. The order's exclusions text is
  // both together (composeExclusions); the server builds it again from the same fields.
  const [allergens, setAllergens] = useState<AllergenKey[]>(() => normalizeTags(prefill?.exclusionTags ?? []));
  const [exclusions, setExclusions] = useState(prefill?.exclusions ?? "");
  const exclusionsText = composeExclusions(allergens, exclusions, locale);
  const [consent, setConsent] = useState(false);
  // "Save for next time" (signed in only): off until the customer ticks it (consent to keep the address).
  const [saveDelivery, setSaveDelivery] = useState(false);
  // The address and note were filled in for the customer: "Clear" empties them while there is something to clear.
  const deliveryPrefilled = Boolean(prefill?.address || prefill?.comment);

  // Resume an unfinished order (src/lib/order/draft.ts): the plan choices are saved on this device once the visitor
  // changes one (never the name, phone, address, comment or free-text exclusions), and a draft from an earlier visit
  // is offered back above the form. Server and hydration render no offer (null snapshot); it appears right after.
  const draftDirty = useRef(false);
  const [offerClosed, setOfferClosed] = useState(false);
  const storedDraft = useSyncExternalStore(subscribeDraft, readFreshDraft, () => null);
  /** A plan choice changed by the visitor: from now on the choices are saved, and the offer is withdrawn. */
  const remember = () => {
    draftDirty.current = true;
    setOfferClosed(true);
  };

  // One order per tap (migration 0027): one request id for this form round, made at the first send and sent again on
  // every retry, so a second tap after a lost answer gets the saved order's number instead of a second order. A placed
  // order starts a new round (a new body, see OrderForm), and with it a new id.
  const requestId = useRef("");

  // Set when a valid order is sent; cleared by any answer from the server. If the page is hidden while it is still
  // set, the action redirected to the success page: the order is placed, so the kept form starts over.
  const sent = useRef(false);
  /**
   * Any change to the order. After a send that got no answer yet, the next send is a different order (the customer
   * corrected something), so it gets a new request id: a retry with the old id would return the first order and
   * silently drop the correction.
   */
  const changed = () => {
    if (sent.current || unanswered.current) requestId.current = "";
  };

  // Client-side check results; null after a check that passed (then the server's answer is shown).
  const [clientErrors, setClientErrors] = useState<FieldErrors | null>(null);
  // Fields edited since the last submit: their old error is hidden.
  const [touched, setTouched] = useState<ReadonlySet<OrderField>>(new Set());
  const touch = (field: OrderField) => {
    changed();
    setTouched((prev) => (prev.has(field) ? prev : new Set(prev).add(field)));
  };

  const alertRef = useRef<HTMLDivElement>(null);

  // Phones: which section is on screen. Every width renders 0 first; from md all sections show and this is unused.
  const [step, setStep] = useState<OrderStep>(0);
  const columnRef = useRef<HTMLDivElement>(null);
  // True for SETTLE_MS after a step change: the bar's button is disabled, Next and submit do nothing.
  const [settling, setSettling] = useState(false);
  const settleTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(settleTimer.current), []);
  // Set by a step change (never on arrival), so focus moves only after one.
  const moved = useRef(false);
  // The invalid field to focus once its step is on screen, instead of the step heading.
  const focusAfter = useRef<OrderField | null>(null);

  // New answer from the server with a fresh date range: move the selection to the first allowed date.
  // (Adjusting state while rendering, so the chips and summary update in the same render.)
  const [handledState, setHandledState] = useState(state);
  if (state !== handledState) {
    setHandledState(state);
    if (state.startRange) {
      const next = state.startRange;
      setRange(next);
      setStartDate((current) => {
        const candidate = firstDeliveryDate(current < next.earliest ? next.earliest : current, weekdaysOnly);
        return candidate <= next.latest ? candidate : next.earliest;
      });
    }
  }

  const program = programs.find((p) => p.slug === programSlug) ?? programs[0];
  const variant = program.variants.find((v) => v.id === variantId) ?? program.variants[0];
  // The promotions of today in Tashkent: a form left open past midnight stops (or starts) showing one as the database
  // stops (or starts) charging it. The server's day first (no hydration mismatch), then the clock.
  const todayNow = useSyncExternalStore(subscribeMinute, () => tashkentToday(new Date()), () => today);
  const running = activePromotions(promotions, todayNow);
  /** The percent off a length of the chosen program (0: none). */
  const pctOf = (d: Duration) => bestPromotion(running, { programId: program.id, days: d.days })?.pct ?? 0;
  // Priced as the database charges it (private.order_quote, migrations 0045, 0053): the level's price, the length's
  // tier discount, then the best promotion. Without a length yet (an empty "Other" field), the level's price.
  const applied = days !== null ? bestPromotion(running, { programId: program.id, days }) : null;
  const dealPct = applied?.pct ?? 0;
  const perDay = pricePerDay(variant.price, days !== null ? lengthMarkup(durations, days) : 0, dealPct);
  /** "Length discount, 7–13 days" and its percent, when the length has one. */
  const lengthLine = days !== null ? lengthDiscountLine(durations, days, lengthWords, locale) : null;
  // The rules under the lengths: each promotion of this program, then "the trial costs the same as a week" unless a
  // promotion covers the trial (then it would be wrong).
  const programPromotions = running.filter((p) => durations.some((d) => promotionCovers(p, { programId: program.id, days: d.days })));
  const trialDuration = durations.find((d) => d.is_trial);
  const daysRules = [
    ...(lengthWords.anyLength ? [lengthRulesText(durations, lengthWords, locale)] : []),
    ...programPromotions.map((p) => promotionRule(p, locale, promoWords)),
    ...(trialNote && !(trialDuration && pctOf(trialDuration) > 0) ? [trialNote] : []),
  ];
  const total = perDay * (days ?? 0);

  const choices: DraftChoices = {
    program: program.slug,
    variantId: variant.id,
    kcal: variant.kcal,
    days: days ?? picked,
    weekdaysOnly,
    startDate,
    window: deliveryWindow,
    allergens,
  };
  const choicesKey = JSON.stringify(choices);

  // Saved as the visitor goes, once they changed a plan choice (or continued a draft); only the fields of DraftChoices.
  const saveChoices = useEffectEvent(() => writeDraft(choices));
  useEffect(() => {
    if (draftDirty.current) saveChoices();
  }, [choicesKey]);

  // A draft past its week (or unreadable) is removed, not kept around.
  useEffect(() => {
    if (readDraftRaw() !== null && readFreshDraft() === null) clearDraft();
  }, []);

  // The saved draft fitted to today's form; offered on step 1 only, and only when it differs from what is chosen.
  const offered = (() => {
    if (!resumable || offerClosed || step !== 0) return null;
    const draft = parseDraft(storedDraft);
    if (!draft) return null;
    const fitted = resolveDraft(
      draft,
      { programs, windows, ...range },
      { days: defaultDays(durations), window: defaultWindow },
    );
    return fitted && JSON.stringify(fitted) !== choicesKey ? fitted : null;
  })();

  /** "Continue": the saved choices back in the form (a start date no longer allowed became the earliest one). */
  function resumeDraft(draft: DraftChoices) {
    changed();
    draftDirty.current = true;
    setOfferClosed(true);
    setProgramSlug(draft.program);
    setVariantId(draft.variantId);
    setLength(draft.days);
    setWeekdaysOnly(draft.weekdaysOnly);
    setStartDate(draft.startDate);
    setDeliveryWindow(draft.window);
    setAllergens(draft.allergens);
    document.getElementById(stepHeadingId(0))?.focus({ preventScroll: true });
  }

  /** "Start over": the saved choices are removed and the form stays as it is. */
  function discardDraft() {
    clearDraft();
    setOfferClosed(true);
    document.getElementById(stepHeadingId(0))?.focus({ preventScroll: true });
  }

  // The chosen start date's chip is scrolled into the strip when it changes off-screen (a resumed draft, a weekend moved
  // to Monday, the cutoff moving the date) or when its step comes up. Sideways only: the page itself never moves.
  const datesStrip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = datesStrip.current;
    const chip = strip?.querySelector("input:checked")?.closest("label");
    if (!strip || !chip) return;
    const box = strip.getBoundingClientRect();
    const at = chip.getBoundingClientRect();
    if (box.width === 0 || (at.left >= box.left && at.right <= box.right)) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    strip.scrollBy({ left: at.left - box.left - 8, behavior: reduce ? "auto" : "smooth" });
  }, [startDate, range, step]);

  const dates: string[] = [];
  for (let i = 0; i < DATE_CHOICES; i++) {
    const date = addDays(range.earliest, i);
    if (date > range.latest) break;
    dates.push(date);
  }

  const errors: FieldErrors = pending ? {} : (clientErrors ?? state.fields ?? {});
  const errorText = (field: OrderField): string | null => {
    const code = errors[field];
    if (!code || touched.has(field)) return null;
    if (code === "too_long") return t.errors.tooLong;
    // The cutoff passed while the form was open: the date was moved to the new earliest one (see handledState); say which.
    if (field === "start" && !clientErrors && state.startRange) {
      return t.errors.startMoved.replace("{date}", formatDay(startDate, locale));
    }
    return field in t.errors ? t.errors[field as keyof typeof t.errors] : null;
  };
  const invalid = (field: OrderField) => Boolean(errorText(field));
  const describedBy = (field: OrderField, hint?: string) =>
    [hint, invalid(field) ? `${fieldId(field)}-error` : null].filter(Boolean).join(" ") || undefined;

  const generalError = pending ? null : state.demo ? t.general.demo : state.error ? t.general[state.error] : null;

  /**
   * Puts another step on screen: back to the top of the form, then the new section fades in and rises 12 px. The
   * bar's button is disabled for SETTLE_MS, so a fast second tap on Next never lands on the next step's button.
   */
  function show(next: OrderStep, field?: OrderField) {
    const column = columnRef.current;
    if (column && column.getBoundingClientRect().top < 64) column.scrollIntoView({ block: "start", behavior: "instant" });
    focusAfter.current = field ?? null;
    moved.current = true;
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => setSettling(false), SETTLE_MS);
    // One commit: the new step and the resting button appear together. Until then the old button is still the
    // same element, and a second tap on it only asks for the same step again.
    startTransition(() => {
      addTransitionType("order-step");
      setSettling(true);
      setStep(next);
    });
  }

  /** Focuses an invalid field; on a phone, first brings up the step that holds it. */
  function reveal(field: OrderField | undefined) {
    if (!field) return;
    if (FIELD_STEP[field] === step || !isStepped()) focusField(field);
    else show(FIELD_STEP[field], field);
  }

  // Analytics: each step put on screen on a phone (1, 2, 3, and again after the form's Back), or the single page once
  // from md (the step never changes there). Effects run again when Next.js shows this kept page again (browser
  // Back); the step has not changed then, so nothing is sent.
  useEffect(() => {
    if (viewedStepRef.current === step) return;
    viewedStepRef.current = step;
    const stepped = isStepped();
    if (!stepped && step !== 0) return;
    track("order_step_viewed", { step: (step + 1) as 1 | 2 | 3, layout: stepped ? "steps" : "single", locale });
  }, [step, locale, viewedStepRef]);

  // After a step change, keyboard and screen-reader users land on the new step's heading ("Step 2 of 3: Delivery"),
  // or on the invalid field that caused the change.
  useEffect(() => {
    if (!moved.current) return;
    const field = focusAfter.current;
    focusAfter.current = null;
    if (field) return focusField(field);
    // The new step starts on screen: a shorter step that left the page scrolled past its heading is brought back.
    const column = columnRef.current;
    if (column && column.getBoundingClientRect().top < 0) column.scrollIntoView({ block: "start", behavior: "instant" });
    // Someone quick already tapped a field of the new step (this runs once the step's cross-fade is done): keep it.
    const active = document.activeElement;
    const typing =
      (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) &&
      active.type !== "hidden" &&
      active.offsetParent !== null;
    if (!typing) document.getElementById(stepHeadingId(step))?.focus({ preventScroll: true });
  }, [step]);

  const onHide = useEffectEvent(() => {
    if (!sent.current) return;
    // The order went through (the success page is taking over): the phone's success pulse.
    haptic("success");
    onPlaced();
  });
  useLayoutEffect(() => () => onHide(), []);

  // Analytics: the answer last sent as order_failed. The effect below runs again when the kept page is shown again;
  // each answer is sent once.
  const trackedAnswer = useRef<FormState | null>(null);

  // Move focus to whatever the server answered (on a phone, on the step that holds the first invalid field).
  const onAnswer = useEffectEvent((answer: FormState) => {
    sent.current = false;
    if ((answer.fields || answer.error) && trackedAnswer.current !== answer) {
      trackedAnswer.current = answer;
      const reason = answer.fields
        ? "field-error"
        : answer.error === "captcha"
          ? "turnstile"
          : answer.error === "offline"
            ? "network"
            : "server";
      track("order_failed", { reason, locale });
    }
    const field = answer.fields ? firstErrorField(answer.fields) : undefined;
    if (field) reveal(field);
    else if (answer.error || answer.demo) {
      alertRef.current?.focus();
      alertRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  });
  useEffect(() => {
    onAnswer(state);
  }, [state]);

  /** "Clear": the filled-in address, time and courier note give way to an empty address field (focused). */
  function clearDelivery() {
    changed();
    setAddress("");
    setLocation(null);
    setComment("");
    setDeliveryWindow(defaultWindow);
    setTouched((prev) => new Set([...prev, "address", "window", "comment"]));
    document.getElementById(fieldId("address"))?.focus();
  }

  function check(): FieldErrors {
    return validateOrder(
      {
        variantId: variant.id,
        days: days ?? 0,
        weekdaysOnly,
        startDate,
        address,
        window: deliveryWindow,
        comment,
        name,
        phone: fullPhone(phone),
        exclusions: exclusionsText,
        consent,
      },
      {
        variantIds: programs.flatMap((p) => p.variants.map((v) => v.id)),
        windows,
        ...range,
      },
    );
  }

  /**
   * Phones' Next (its own type="button", never a submit): checks only this step's fields (the same validateOrder
   * result, filtered by FIELD_STEP). With an error it stays, shows it and focuses the field; otherwise the next step
   * comes up. Errors already shown for the other steps (from the server or an earlier submit) are kept.
   */
  function next() {
    if (settling || pending || step >= LAST_STEP) return;
    const shown = clientErrors ?? state.fields ?? {};
    const found = errorsOf(check(), step, true);
    const others = errorsOf(shown, step, false);
    const field = firstErrorField(found);
    if (field) {
      setTouched((prev) => new Set([...prev].filter((f) => FIELD_STEP[f] !== step)));
      setClientErrors({ ...others, ...found });
      focusField(field);
      return;
    }
    if (clientErrors || state.fields) setClientErrors(others);
    show((step + 1) as OrderStep);
  }

  /** Phones' Back button: the previous step, every answer kept. */
  function back() {
    if (step > 0 && !settling) show((step - 1) as OrderStep);
  }

  /**
   * Enter (the keyboard's Return / Next) never sends the order early. In a text field it moves on: plan notes →
   * address → courier note → name → phone, and on a phone the step's last field brings up the next step (with its
   * check). In the phone field it ticks nothing: it goes to the consent box, or sends once consent is given. On a
   * choice card, phones go to the next step as before. Shift+Enter in the address still makes a new line.
   */
  function onKeyDown(event: React.KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.shiftKey) return;
    const target = event.target;
    const stepped = isStepped();
    if (target instanceof HTMLInputElement && target.type === "radio") {
      if (step >= LAST_STEP || !stepped) return;
      event.preventDefault();
      next();
      return;
    }
    const isText =
      target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && target.type !== "checkbox");
    if (!isText) return;
    event.preventDefault();
    const focus = (field: OrderField) => document.getElementById(fieldId(field))?.focus();
    switch (target.id) {
      case fieldId("exclusions"):
        if (stepped) next();
        else focus("address");
        return;
      case fieldId("address"):
        focus("comment");
        return;
      case fieldId("comment"):
        if (stepped) next();
        else focus("name");
        return;
      case fieldId("name"):
        focus("phone");
        return;
      case fieldId("phone"):
        if (consent) event.currentTarget.requestSubmit();
        else focus("consent");
        return;
    }
  }

  // The phone field shows "90 123 45 67"; the state (and the hidden field sent) holds the 9 digits. The caret is put
  // back after the same number of digits once the grouped value is in the field.
  const phoneInput = useRef<HTMLInputElement>(null);
  const phoneCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = phoneCaret.current;
    const input = phoneInput.current;
    if (at === null || !input) return;
    phoneCaret.current = null;
    if (document.activeElement === input) input.setSelectionRange(at, at);
  });

  function setPhoneDigits(digits: string, caretDigits: number) {
    setPhone(digits);
    phoneCaret.current = caretAfterDigits(formatPhone(digits), caretDigits);
    touch("phone");
  }

  /** Typing, autofill or a paste the browser put in: keep the 9 digits after +998, grouped. */
  function onPhoneChange(event: React.ChangeEvent<HTMLInputElement>) {
    const raw = event.target.value;
    const rawDigits = raw.replace(/\D/g, "");
    let digits = phoneFromInput(raw);
    // The caret stays after the same digits, unless a +998 was dropped or digits past the 9th were cut (then: the end).
    let caret = digits === rawDigits ? raw.slice(0, event.target.selectionStart ?? raw.length).replace(/\D/g, "").length : digits.length;
    // Backspace or Delete took only a space: the digit beside it goes instead, as in a plain number.
    if (digits === phone && raw.length < formatPhone(phone).length) {
      const kind = (event.nativeEvent as InputEvent).inputType;
      if (kind === "deleteContentBackward" && caret > 0) {
        digits = phone.slice(0, caret - 1) + phone.slice(caret);
        caret -= 1;
      } else if (kind === "deleteContentForward") {
        digits = phone.slice(0, caret) + phone.slice(caret + 1);
      }
    }
    setPhoneDigits(digits, caret);
  }

  /** A whole number pasted ("+998 90 123-45-67", "998901234567", "901234567") replaces the field, wherever the caret is. */
  function onPhonePaste(event: React.ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text");
    if (text.replace(/\D/g, "").length < 9) return;
    event.preventDefault();
    const digits = phoneFromInput(text);
    setPhoneDigits(digits, digits.length);
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || settling) return;
    // Phones send only from step 3 (its own Order button, or Enter there). Steps 1–2 have no submit button on screen.
    if (step < LAST_STEP && isStepped()) return;
    const formData = new FormData(event.currentTarget);
    setTouched(new Set());

    const found = check();
    if (Object.keys(found).length > 0) {
      setClientErrors(found);
      reveal(firstErrorField(found));
      return;
    }
    setClientErrors(null);

    if (!formData.get("ref")) {
      const referrer = externalReferrer();
      if (referrer) formData.set("ref", referrer);
    }
    requestId.current ||= newRequestId();
    formData.set("request_id", requestId.current);
    sent.current = true;
    setSendCount((n) => n + 1);
    // Describes the order only: never the name, phone, address or comment.
    track("order_submitted", {
      program: program.slug,
      kcal: variant.kcal,
      days: days ?? 0,
      weekdays_only: weekdaysOnly,
      locale,
    });
    startTransition(() => formAction(formData));
  }

  function dateLabel(iso: string) {
    return {
      day: t.weekdayNames[weekday(iso)],
      date: formatDate(iso, locale, { year: false }),
    };
  }
  const daysWord = (n: number) => plural(n, t.dayForms, locale);

  const summaryLine = `${program.name} · ${variant.kcal} ${t.kcal}`;
  // The phone's first two digits are not a known mobile operator code: a hint under the field, nothing blocked.
  const codeHint = phone.length >= 2 && !isUzMobile(fullPhone(`${phone.slice(0, 2)}0000000`));
  // "7 kun · 1 785 000 soʻm": the order's length and its total, under the price per day.
  // Kept this short so the bar never truncates the total on a narrow phone (weekdays-only is in the summary card).
  // The prices roll to their new digits when the program, level, length or promotion changes (docs/plans/
  // warm-wide-motion.md, slice 8); the first figures stand still (enter={false}).
  const totalLine = (
    <>
      {days === null ? (
        "—"
      ) : (
        <>
          {days} {daysWord(days)} · <RollingNumber value={total} enter={false} /> {t.currency}
        </>
      )}
    </>
  );
  const stepLabel = (s: OrderStep) => t.step.replace("{n}", String(s + 1)).replace("{total}", String(ORDER_STEPS));
  // "Talk to a person" on every step (spec §4): under each step heading on phones, once under the summary from md.
  const help = <HelpLink text={t.help} link={t.helpLink} href={telegramUrl} />;
  // Next to the order button: payment, pauses and a person to ask. Only what is true today (no online payment yet).
  const reassureLines = [t.reassure.pay, pauseInAccount ? t.reassure.pauseAccount : t.reassure.pauseMessage];
  const reassure = (
    <Reassurance lines={reassureLines} help={<HelpLink text={t.help} link={t.helpLink} href={telegramUrl} />} />
  );

  return (
    // method="post": a tap before the script has loaded must never send the fields as a GET query string (name and
    // phone in the address bar, logs and referrers). After hydration onSubmit always prevents the native submit.
    <form
      method="post"
      onSubmit={onSubmit}
      onKeyDown={onKeyDown}
      noValidate
      // No scroll anchoring: a step swap on phones made Chrome jump the page to keep some lower element in place,
      // which left the next step's heading and first field above the screen.
      className="container-page grid gap-8 pt-8 [overflow-anchor:none] md:grid-cols-[minmax(0,1fr)_20rem] md:pb-16 md:pt-12 lg:gap-12"
    >
      <input type="hidden" name="locale" value={locale} />
      {Object.entries(source).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      {/* Honeypot: hidden from people and screen readers, filled only by bots. */}
      <div className="absolute -left-[9999px] h-px w-px overflow-hidden" aria-hidden>
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>

      {/* scroll-mt: a step change scrolls the step header to just under the sticky 56 px header. */}
      <div ref={columnRef} className="grid min-w-0 scroll-mt-16 gap-6 md:gap-12">
        {offered && (
          <ResumeBar
            t={t}
            line={[
              programs.find((p) => p.slug === offered.program)?.name ?? offered.program,
              `${offered.kcal} ${t.kcal}`,
              `${offered.days} ${daysWord(offered.days)}${offered.weekdaysOnly ? ` · ${t.weekdaysShort}` : ""}`,
            ].join(" · ")}
            onContinue={() => resumeDraft(offered)}
            onStartOver={discardDraft}
          />
        )}
        {notice && (
          <p role="status" className="rounded-(--radius-card) bg-info-tint px-4 py-3 text-sm text-foreground" data-order-notice>
            {notice}
          </p>
        )}
        {/* Phones only: where you are, and the way back. From md every section shows and there are no steps. */}
        <div className="md:hidden">
          <StepProgress current={step} total={ORDER_STEPS} label={stepLabel(step)}>
            {step > 0 && (
              <button
                type="button"
                onClick={back}
                disabled={settling}
                className="press -mr-2 inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-foreground"
              >
                <ArrowLeft aria-hidden className="size-4" />
                {t.back}
              </button>
            )}
          </StepProgress>
        </div>

        {/* A step change (phones) cross-fades the sections: the old one leaves in 160 ms, the new one fades in and
            rises 12 px (globals.css, .order-step). Only for that transition type; nothing animates from md. */}
        <ViewTransition name="order-steps" update={{ "order-step": "order-step", default: "none" }} default="none">
          <div className="grid min-w-0 gap-12">
            {/* 01 · Plan */}
            <Section step={0} current={step} number="01" title={t.sections.plan} stepLabel={stepLabel(0)} help={help}>
              <fieldset
                id={fieldId("plan")}
                tabIndex={-1}
                aria-invalid={invalid("plan") || undefined}
                aria-describedby={describedBy("plan")}
                className="min-w-0 outline-none"
              >
                <legend className="label text-muted-foreground">{t.program}</legend>
                {/* Three across, except beside the summary on a tablet (768 to 1023 px): the form's column is 376 px
                    there and a third of it cut a program's name ("BALANC"), so two across. */}
                <div className="mt-3 grid gap-3 sm:grid-cols-3 md:max-lg:grid-cols-2">
                  {programs.map((p) => (
                    <Choice
                      key={p.slug}
                      name="program"
                      value={p.slug}
                      checked={p.slug === program.slug}
                      onChange={() => {
                        setProgramSlug(p.slug);
                        setVariantId(p.variants[0].id);
                        touch("plan");
                        remember();
                      }}
                    >
                      <span className="block h-1 w-8 rounded-full" style={{ background: p.tagColor }} aria-hidden />
                      <span className="mt-3 block text-2xl font-bold leading-none tracking-tight">{p.name}</span>
                      <span className="mt-1.5 block text-sm opacity-75">{p.tagline}</span>
                    </Choice>
                  ))}
                </div>

                <p className="label mt-6 text-muted-foreground" id="order-level-label">
                  {t.level}
                </p>
                <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-labelledby="order-level-label">
                  {program.variants.map((v) => (
                    <Choice
                      key={v.id}
                      name="variant_id"
                      value={v.id}
                      checked={v.id === variant.id}
                      onChange={() => {
                        setVariantId(v.id);
                        touch("plan");
                        remember();
                      }}
                      compact
                    >
                      <span className="block font-semibold tabular-nums">
                        {v.kcal} {t.kcal}
                      </span>
                      <span className="block text-xs opacity-70">
                        {v.meals} {t.meals}
                      </span>
                    </Choice>
                  ))}
                </div>
                <FieldError id={fieldId("plan")} text={errorText("plan")} />
                {ti && (
                  <IngredientStrip
                    items={ingredientStrips?.[variant.id] ?? []}
                    title={ti.title}
                    regionLabel={ti.stripRegion.replace("{level}", `${program.name} ${variant.kcal} ${t.kcal}`)}
                    allLabel={ti.stripAll}
                    allAriaLabel={`${ti.stripAll}: ${program.name} ${variant.kcal} ${t.kcal}`}
                    href={`/${locale}/programs/${program.slug}?kcal=${variant.kcal}#ingredients`}
                    className="mt-5"
                  />
                )}
              </fieldset>

              <fieldset
                id={fieldId("duration")}
                tabIndex={-1}
                aria-invalid={invalid("duration") || undefined}
                aria-describedby={describedBy("duration", "order-days-note")}
                className="outline-none"
              >
                <legend className="label text-muted-foreground">{t.duration}</legend>
                {/* Four across only where each card has room for "230 000 в день": from md to xl the summary column takes it. */}
                <div className="mt-3 grid grid-cols-2 gap-3 sm:max-md:grid-cols-4 xl:grid-cols-4">
                  {durations.map((d) => (
                    <Choice
                      key={d.days}
                      name="days"
                      value={String(d.days)}
                      checked={!custom && d.days === picked}
                      onChange={() => {
                        setLength(d.days);
                        touch("duration");
                        remember();
                      }}
                    >
                      {/* A warm-tint tag with warm ink: its own surface, so it reads the same on the white card and the chosen (ink) one. */}
                      {d.is_trial && (
                        <span className="label mb-1 mr-1.5 inline-block rounded-full bg-warm-tint px-2 py-0.5 text-warm-ink">{t.trial}</span>
                      )}
                      {pctOf(d) > 0 && <DealBadge pct={pctOf(d)} className="mb-1" />}
                      <span className="block text-2xl font-bold leading-tight tracking-tight tabular-nums">
                        {d.days} <span className="text-base font-semibold tracking-normal">{daysWord(d.days)}</span>
                      </span>
                      <span className="mt-1 block text-xs tabular-nums opacity-75">
                        {pctOf(d) > 0 && (
                          <s className="mr-1" data-regular-price>
                            <span className="sr-only">{promoWords.regularPrice}: </span>
                            {formatSum(pricePerDay(variant.price, d.markup_pct))}
                          </s>
                        )}
                        <span className="whitespace-nowrap">
                          <RollingNumber value={pricePerDay(variant.price, d.markup_pct, pctOf(d))} enter={false} /> {t.perDay}
                        </span>
                      </span>
                    </Choice>
                  ))}
                  {/* Any other length, 1..60 days (docs/plans/any-length-orders.md): the radio carries the typed number. */}
                  <Choice
                    name="days"
                    value={custom && days !== null ? String(days) : ""}
                    checked={custom}
                    compact
                    className="col-span-2 sm:max-md:col-span-4 xl:col-span-4"
                    onChange={() => {
                      setCustom(true);
                      setDaysText(String(days ?? picked));
                      touch("duration");
                      remember();
                      // The field appears under the chip with this render: focus it once it is there.
                      window.requestAnimationFrame(() => document.getElementById("order-days-input")?.focus());
                    }}
                  >
                    <span className="font-semibold">{t.otherDays}</span>
                    <span className="ml-2 text-sm opacity-70">{t.otherDaysHint}</span>
                  </Choice>
                </div>
                {custom && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <label htmlFor="order-days-input" className="text-sm font-medium text-foreground">
                      {t.daysInput}
                    </label>
                    <span className="flex items-center gap-2">
                      <StepDays
                        label={t.daysLess}
                        disabled={days !== null && days <= ORDER_DAYS_MIN}
                        onClick={() => {
                          setDaysText(String(Math.max(ORDER_DAYS_MIN, (days ?? picked) - 1)));
                          touch("duration");
                          remember();
                        }}
                      >
                        −
                      </StepDays>
                      <input
                        id="order-days-input"
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={2}
                        value={daysText}
                        onChange={(event) => {
                          setDaysText(daysDigits(event.target.value));
                          touch("duration");
                          remember();
                        }}
                        aria-invalid={invalid("duration") || undefined}
                        aria-describedby="order-days-note"
                        className="field w-20 text-center text-lg font-semibold tabular-nums"
                      />
                      <StepDays
                        label={t.daysMore}
                        disabled={days !== null && days >= ORDER_DAYS_MAX}
                        onClick={() => {
                          setDaysText(String(Math.min(ORDER_DAYS_MAX, (days ?? picked) + 1)));
                          touch("duration");
                          remember();
                        }}
                      >
                        +
                      </StepDays>
                    </span>
                    {days !== null && (
                      <span className="text-sm text-muted-foreground tabular-nums" data-order-custom-price>
                        <RollingNumber value={perDay} enter={false} /> {t.currency} {t.perDay}
                      </span>
                    )}
                  </div>
                )}
                <p id="order-days-note" className="mt-2 text-sm text-muted-foreground">
                  {t.daysNote}
                  {daysRules.map((rule) => ` ${rule}`).join("")}
                </p>
                <FieldError id={fieldId("duration")} text={errorText("duration")} />
              </fieldset>

              <fieldset>
                <legend className="label text-muted-foreground">{t.schedule}</legend>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {(
                    [
                      ["everyday", false, t.everyDay, t.everyDayHint],
                      ["weekdays", true, t.weekdays, t.weekdaysHint],
                    ] as const
                  ).map(([value, isWeekdays, title, hint]) => (
                    <Choice
                      key={value}
                      name="schedule"
                      value={value}
                      checked={weekdaysOnly === isWeekdays}
                      onChange={() => {
                        changed();
                        remember();
                        setWeekdaysOnly(isWeekdays);
                        // A weekend start date moves to the next Monday.
                        setStartDate((current) => {
                          const next = firstDeliveryDate(current, isWeekdays);
                          return next <= range.latest ? next : current;
                        });
                      }}
                    >
                      <span className="block font-semibold">{title}</span>
                      <span className="block text-sm opacity-70">{hint}</span>
                    </Choice>
                  ))}
                </div>
              </fieldset>

              <fieldset
                id={fieldId("start")}
                tabIndex={-1}
                aria-invalid={invalid("start") || undefined}
                aria-describedby={describedBy("start", "order-start-hint")}
                className="min-w-0 outline-none"
              >
                <legend className="label text-muted-foreground">{t.start}</legend>
                <div ref={datesStrip} className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-2">
                  {dates.map((iso) => {
                    const label = dateLabel(iso);
                    const disabled = weekdaysOnly && isWeekend(iso);
                    return (
                      <Choice
                        key={iso}
                        name="start_date"
                        value={iso}
                        checked={iso === startDate}
                        disabled={disabled}
                        onChange={() => {
                          setStartDate(iso);
                          touch("start");
                          remember();
                        }}
                        compact
                        className="w-16 shrink-0 text-center"
                      >
                        <span className="block text-xs opacity-70">{label.day}</span>
                        <span className="block text-sm font-semibold tabular-nums">{label.date}</span>
                      </Choice>
                    );
                  })}
                </div>
                <p id="order-start-hint" className="mt-1 rounded-(--radius-control) bg-info-tint px-3 py-2 text-sm text-foreground">
                  {t.startHint.replace("{hour}", String(cutoffHour))}
                </p>
                <FieldError id={fieldId("start")} text={errorText("start")} />
              </fieldset>

              {/* Anything to leave out: the allergen chips (any number), then anything else in words. */}
              <div className="grid gap-5">
                <fieldset aria-describedby="order-exclusions-hint">
                  <legend className="label text-muted-foreground">
                    {ta.title} <span className="normal-case tracking-normal">· {t.optional}</span>
                  </legend>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {ALLERGEN_KEYS.map((key) => {
                      const on = allergens.includes(key);
                      return (
                        <Choice
                          key={key}
                          type="checkbox"
                          name="allergens"
                          value={key}
                          checked={on}
                          onChange={() => {
                            setAllergens((current) =>
                              on ? current.filter((k) => k !== key) : normalizeTags([...current, key]),
                            );
                            touch("exclusions");
                            remember();
                          }}
                          compact
                        >
                          <span className="block text-sm font-semibold">{allergenName(key, locale)}</span>
                        </Choice>
                      );
                    })}
                  </div>
                </fieldset>

                <div>
                  <label htmlFor={fieldId("exclusions")} className="label text-muted-foreground">
                    {t.exclusions} <span className="normal-case tracking-normal">· {t.optional}</span>
                  </label>
                  <input
                    id={fieldId("exclusions")}
                    name="exclusions"
                    // The chosen allergens' words count toward the order's 500 characters too.
                    maxLength={Math.max(0, LIMITS.exclusions - exclusionPrefix(allergens, locale).length)}
                    value={exclusions}
                    onChange={(e) => {
                      setExclusions(e.target.value);
                      touch("exclusions");
                    }}
                    placeholder={t.exclusionsPlaceholder}
                    autoComplete="off"
                    enterKeyHint="next"
                    aria-invalid={invalid("exclusions") || undefined}
                    aria-describedby={describedBy("exclusions", "order-exclusions-hint")}
                    className="field mt-2"
                  />
                  <p id="order-exclusions-hint" className="mt-1.5 text-sm text-muted-foreground">
                    {ta.swapNote} {ta.traces}
                  </p>
                  <FieldError id={fieldId("exclusions")} text={errorText("exclusions")} />
                </div>
              </div>
            </Section>

            {/* 02 · Delivery */}
            <Section step={1} current={step} number="02" title={t.sections.delivery} stepLabel={stepLabel(1)} help={help}>
              <div>
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor={fieldId("address")} className="label text-muted-foreground">
                    {t.address}
                  </label>
                  {deliveryPrefilled && (address || comment) && (
                    <button
                      type="button"
                      onClick={clearDelivery}
                      aria-label={t.clearDeliveryLabel}
                      className="-my-2 inline-flex min-h-11 items-center px-1 text-sm font-semibold text-foreground underline decoration-foreground/30 underline-offset-4"
                    >
                      {t.clearDelivery}
                    </button>
                  )}
                </div>
                {/* data-ph-mask: session replays never show the address (src/lib/analytics/client.ts). */}
                <textarea
                  data-ph-mask
                  id={fieldId("address")}
                  name="address"
                  required
                  rows={3}
                  maxLength={LIMITS.address.max}
                  autoComplete="street-address"
                  // Return goes to the courier note (Shift+Return still makes a new line): see onKeyDown.
                  enterKeyHint="next"
                  spellCheck={false}
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    touch("address");
                  }}
                  aria-invalid={invalid("address") || undefined}
                  aria-describedby={describedBy("address", "order-address-hint")}
                  className="field mt-2 resize-y"
                />
                <p id="order-address-hint" className="mt-1.5 text-sm text-muted-foreground">
                  {t.addressHint}
                </p>
                <FieldError id={fieldId("address")} text={errorText("address")} />
                <LocationShare
                  t={t.location}
                  value={location}
                  onChange={(next) => {
                    changed();
                    setLocation(next);
                  }}
                />
              </div>

              <fieldset
                id={fieldId("window")}
                tabIndex={-1}
                aria-invalid={invalid("window") || undefined}
                aria-describedby={describedBy("window")}
                className="outline-none"
              >
                <legend className="label text-muted-foreground">{t.window}</legend>
                <div className="mt-3 flex flex-wrap gap-2">
                  {windows.map((w) => (
                    <Choice
                      key={w}
                      name="window"
                      value={w}
                      checked={w === deliveryWindow}
                      onChange={() => {
                        setDeliveryWindow(w);
                        touch("window");
                        remember();
                      }}
                      compact
                    >
                      <span className="block font-semibold tabular-nums">{w}</span>
                    </Choice>
                  ))}
                </div>
                <FieldError id={fieldId("window")} text={errorText("window")} />
              </fieldset>

              <div>
                <label htmlFor={fieldId("comment")} className="label text-muted-foreground">
                  {t.comment} <span className="normal-case tracking-normal">· {t.optional}</span>
                </label>
                <input
                  id={fieldId("comment")}
                  name="comment"
                  maxLength={LIMITS.comment}
                  value={comment}
                  onChange={(e) => {
                    setComment(e.target.value);
                    touch("comment");
                  }}
                  placeholder={t.commentPlaceholder}
                  autoComplete="off"
                  enterKeyHint="next"
                  aria-invalid={invalid("comment") || undefined}
                  aria-describedby={describedBy("comment")}
                  className="field mt-2"
                />
                <FieldError id={fieldId("comment")} text={errorText("comment")} />
              </div>

              {canSaveDelivery && (
                <div className="flex items-start gap-3">
                  <input
                    id="order-save-delivery"
                    name="save_delivery"
                    type="checkbox"
                    checked={saveDelivery}
                    onChange={(e) => setSaveDelivery(e.target.checked)}
                    aria-describedby="order-save-delivery-hint"
                    className="mt-0.5 h-5 w-5 shrink-0 accent-foreground"
                  />
                  <div>
                    <label htmlFor="order-save-delivery" className="text-sm font-semibold text-foreground">
                      {t.saveDelivery}
                    </label>
                    <p id="order-save-delivery-hint" className="mt-0.5 text-sm text-muted-foreground">
                      {t.saveDeliveryHint}
                    </p>
                  </div>
                </div>
              )}
            </Section>

            {/* 03 · Contact */}
            <Section step={2} current={step} number="03" title={t.sections.contact} stepLabel={stepLabel(2)} help={help}>
              <div className="grid gap-6 sm:grid-cols-2">
                <div>
                  <label htmlFor={fieldId("name")} className="label text-muted-foreground">
                    {t.name}
                  </label>
                  <input
                    id={fieldId("name")}
                    name="name"
                    required
                    maxLength={LIMITS.name.max}
                    autoComplete="name"
                    autoCapitalize="words"
                    spellCheck={false}
                    enterKeyHint="next"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      touch("name");
                    }}
                    aria-invalid={invalid("name") || undefined}
                    aria-describedby={describedBy("name")}
                    className="field mt-2"
                  />
                  <FieldError id={fieldId("name")} text={errorText("name")} />
                </div>

                <div>
                  <label htmlFor={fieldId("phone")} className="label text-muted-foreground">
                    {t.phone}
                  </label>
                  <div
                    className={`field mt-2 flex items-center gap-2 !p-0 focus-within:border-foreground ${
                      invalid("phone") ? "!border-danger" : ""
                    }`}
                  >
                    <span className="pl-3 font-semibold text-foreground tabular-nums" aria-hidden>
                      +998
                    </span>
                    {/* Shown grouped ("90 123 45 67"); the 9 digits are what is sent, in the hidden field below. */}
                    <input
                      ref={phoneInput}
                      id={fieldId("phone")}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      enterKeyHint={consent ? "send" : "next"}
                      required
                      value={formatPhone(phone)}
                      onChange={onPhoneChange}
                      onPaste={onPhonePaste}
                      placeholder="90 123 45 67"
                      aria-invalid={invalid("phone") || undefined}
                      aria-describedby={describedBy("phone", codeHint ? "order-phone-hint order-phone-code" : "order-phone-hint")}
                      className="w-full min-w-0 rounded-r-[0.6rem] bg-transparent py-[0.6rem] pr-3 tabular-nums outline-none"
                    />
                    <input type="hidden" name="phone" value={phone} />
                  </div>
                  {/* A calm note, never an error: the operator list may lag behind a new code, and it blocks nothing. */}
                  {codeHint && (
                    <p id="order-phone-code" className="mt-1.5 text-sm font-semibold text-warning" data-order-phone-code>
                      {t.phoneCodeHint}
                    </p>
                  )}
                  <p id="order-phone-hint" className="mt-1.5 text-sm text-muted-foreground">
                    {t.phoneHint}
                  </p>
                  <FieldError id={fieldId("phone")} text={errorText("phone")} />
                </div>
              </div>

              <div>
                <div className="flex items-start gap-3">
                  <input
                    id={fieldId("consent")}
                    name="consent"
                    type="checkbox"
                    required
                    checked={consent}
                    onChange={(e) => {
                      setConsent(e.target.checked);
                      touch("consent");
                    }}
                    aria-invalid={invalid("consent") || undefined}
                    aria-describedby={describedBy("consent")}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-foreground"
                  />
                  <label htmlFor={fieldId("consent")} className="text-sm leading-relaxed text-foreground">
                    {t.consentBefore}
                    <Link href={`/${locale}/privacy`} target="_blank" className="font-semibold text-foreground underline">
                      {t.consentLink}
                    </Link>
                    {t.consentAfter}
                  </label>
                </div>
                <FieldError id={fieldId("consent")} text={errorText("consent")} />
              </div>

              {/* Phones: right above the bar that holds the order button. From md the same lines sit in the summary. */}
              <div className="md:hidden" data-order-reassure>
                {reassure}
              </div>
            </Section>

            {/* Bot check: invisible unless Cloudflare asks for a click; a new server answer starts a fresh one. */}
            <Turnstile siteKey={turnstileKey} action="order" locale={locale} resetKey={state} />

            {generalError && (
              <div
                ref={alertRef}
                tabIndex={-1}
                role="alert"
                className="rounded-(--radius-card) border border-danger-line bg-danger-tint p-5 outline-none"
              >
                <p className="text-foreground">{generalError}</p>
                {/* Offline the Telegram link would not open either: the message says to tap again instead. */}
                {state.error !== "offline" && (
                  <a href={telegramUrl} className="btn btn-primary mt-4 !px-5 !py-2.5 !text-sm" rel="noopener">
                    {t.telegram}
                  </a>
                )}
              </div>
            )}
          </div>
        </ViewTransition>
      </div>

      {/* Summary: side card from md, sticky bottom bar on phones */}
      <aside className="hidden md:block">
        <div className="sticky top-24">
          <div className="card p-6">
            <p className="label">{t.summary}</p>
            <p className="mt-3 flex items-center gap-2.5 text-3xl font-bold tracking-[-0.03em] text-foreground">
              {/* The program's catalogue colour: decoration beside its name, as on the program cards. */}
              <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: program.tagColor }} />
              {program.name}
            </p>
            <dl className="mt-4 grid gap-2 text-sm">
              <SummaryRow term={t.level} value={`${variant.kcal} ${t.kcal}`} />
              <SummaryRow
                term={t.duration}
                value={days === null ? "—" : `${days} ${daysWord(days)}${weekdaysOnly ? ` · ${t.weekdaysShort}` : ""}`}
              />
              <SummaryRow term={t.start} value={formatDay(startDate, locale)} />
              <SummaryRow term={t.window} value={deliveryWindow} />
            </dl>
            {/* What the kitchen will read: the chosen allergens in words, then the free text. */}
            {exclusionsText && (
              <p className="mt-3 break-words text-sm text-muted-foreground" data-order-exclusions-summary>
                {exclusionsText}
              </p>
            )}
            {/* The price per day is the big figure; the whole order's total stays right under it. */}
            <div className="mt-5 border-t border-border pt-4">
              {/* With a discount: the level's price first (as on the price pages), then what the length takes off. */}
              {(lengthLine || applied) && (
                <dl className="mb-3 grid gap-1 text-sm">
                  <SummaryRow term={lengthWords.basePrice} value={`${formatSum(variant.price)} ${t.currency}`} />
                  {lengthLine && (
                    <div className="flex justify-between gap-3" data-order-length-discount>
                      <dt className="text-muted-foreground">{lengthLine.text}</dt>
                      <dd className="text-right font-semibold text-warm-ink tabular-nums">−{pctText(lengthLine.pct, locale)}%</dd>
                    </div>
                  )}
                </dl>
              )}
              <PerDay amount={perDay} currency={t.currency} unit={t.dayForms[0]} label={t.perDay} className="text-3xl text-foreground" />
              <p className="mt-1 text-sm text-muted-foreground tabular-nums" data-order-total>
                {totalLine}
              </p>
              {applied && (
                <p className="mt-1 text-sm font-semibold text-warm-ink" data-order-promotion>
                  {promotionLine(applied, locale, promoWords)}
                </p>
              )}
            </div>
            <button
              type="submit"
              disabled={pending}
              className={`btn btn-accent relative mt-5 w-full ${pending ? "opacity-60" : ""}`}
            >
              <ButtonLabel label={t.submit} pending={pending} pendingLabel={t.pending} />
            </button>
            <StillSending text={slow ? t.stillSending : ""} className="mt-2 text-sm font-semibold text-foreground" />
            <div className="mt-4">{reassure}</div>
          </div>
        </div>
      </aside>

      {/* Sticky (not fixed) so it stays with the form and never covers the footer. */}
      <div className="sticky bottom-0 z-30 -mx-5 border-t border-border bg-card px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:hidden">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-muted-foreground">
              <span aria-hidden className="mr-1.5 inline-block size-1.5 rounded-full align-middle" style={{ background: program.tagColor }} />
              {summaryLine}
            </p>
            <PerDay amount={perDay} currency={t.currency} unit={t.dayForms[0]} label={t.perDay} className="text-xl text-foreground" />
            <p className="truncate text-xs text-muted-foreground tabular-nums" data-order-total>
              {totalLine}
              {/* The phone bar has no room for the promotion's line: its percent closes the total's line. */}
              {dealPct > 0 && <span className="font-semibold text-warm-ink" data-order-promotion-short> · −{dealPct}%</span>}
            </p>
          </div>
          {/* Two different buttons (keys), so React never turns the Next under a finger into the Order button:
              Next (type="button") on steps 1–2, the submit button only on step 3. Both rest for SETTLE_MS after a
              step change. */}
          {step < LAST_STEP ? (
            <button
              key="next"
              type="button"
              onClick={next}
              disabled={settling}
              className="btn btn-accent shrink-0 !px-5"
            >
              {t.next}
              <ArrowRight aria-hidden className="cta-arrow size-4" />
            </button>
          ) : (
            <button
              key="submit"
              type="submit"
              disabled={pending || settling}
              className={`btn btn-accent relative shrink-0 !px-5 ${pending ? "opacity-60" : ""}`}
            >
              <ButtonLabel label={t.submit} pending={pending} pendingLabel={t.pending} arrow={false} />
            </button>
          )}
        </div>
        <StillSending text={slow ? t.stillSending : ""} className="mt-2 text-sm font-semibold text-foreground" />
      </div>
    </form>
  );
}

/** "Continue your order? BALANCE · 1800 kcal · 7 days" with Continue and Start over: phones stack, wider screens a row. */
function ResumeBar({
  t,
  line,
  onContinue,
  onStartOver,
}: {
  t: Dictionary["order"];
  line: string;
  onContinue: () => void;
  onStartOver: () => void;
}) {
  return (
    <div
      className="grid gap-3 rounded-(--radius-card) bg-secondary px-4 py-3 sm:flex sm:items-center sm:justify-between sm:gap-4"
      data-order-resume
    >
      <p role="status" className="text-sm text-foreground">
        <span className="font-semibold">{t.resume.title}</span> <span className="tabular-nums">{line}</span>
      </p>
      <div className="flex shrink-0 gap-2">
        <button type="button" onClick={onContinue} className="btn btn-primary min-h-11 flex-1 !px-5 !py-2 !text-sm sm:flex-none">
          {t.resume.continue}
        </button>
        <button
          type="button"
          onClick={onStartOver}
          className="btn btn-secondary min-h-11 flex-1 !px-5 !py-2 !text-sm sm:flex-none"
        >
          {t.resume.startOver}
        </button>
      </div>
    </div>
  );
}

/**
 * One of the form's three sections. On phones only the current step's section shows (the others are
 * display: none, still rendered and still submitted); from md all three always show.
 * The heading takes focus after a step change; on phones its name starts with "Step 2 of 3:".
 */
function Section({
  step,
  current,
  number,
  title,
  stepLabel,
  help,
  children,
}: {
  step: OrderStep;
  current: OrderStep;
  number: string;
  title: string;
  stepLabel: string;
  /** The Telegram line under the heading; phones only (from md it sits once under the summary). */
  help: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`grid gap-8 pt-2 md:border-t-2 md:border-foreground md:pt-5 ${step === current ? "" : "max-md:hidden"}`}>
      <div>
        <h2
          id={stepHeadingId(step)}
          tabIndex={-1}
          className="flex items-baseline gap-3 display-md text-foreground focus:outline-none md:text-4xl"
        >
          <span className="sr-only md:hidden">{stepLabel}: </span>
          {/* From md, where every section shows; phones have the numbered steps above. */}
          <span className="label tabular max-md:hidden" aria-hidden>
            {number}
          </span>
          {title}
        </h2>
        <div className="mt-1 md:hidden">{help}</div>
      </div>
      {children}
    </section>
  );
}

/** A quiet "Questions? Ask in Telegram" line; the link is a 44 px tap target. */
function HelpLink({ text, link, href }: { text: string; link: string; href: string }) {
  return (
    <p className="text-sm text-muted-foreground">
      {text}{" "}
      <a
        href={href}
        rel="noopener"
        className="inline-flex min-h-11 items-center font-semibold text-foreground underline decoration-foreground/30 underline-offset-4"
      >
        {link}
      </a>
    </p>
  );
}

/** "255 000 soʻm / kun": the price per day, read out as "255 000 soʻm kuniga". */
function PerDay({
  amount,
  currency,
  unit,
  label,
  className,
}: {
  amount: number;
  currency: string;
  unit: string;
  label: string;
  className: string;
}) {
  return (
    <p className={`font-bold leading-tight tracking-tight tabular-nums ${className}`} data-order-per-day>
      <RollingNumber value={amount} enter={false} /> {currency}
      <span className="text-sm font-medium tracking-normal text-muted-foreground" aria-hidden>
        {" "}
        / {unit}
      </span>
      <span className="sr-only"> {label}</span>
    </p>
  );
}

/** Short lines by the order button, each with a check mark, then the Telegram line. */
function Reassurance({ lines, help }: { lines: string[]; help: ReactNode }) {
  return (
    <div>
      <ul className="grid gap-1.5 text-sm text-foreground">
        {lines.map((line) => (
          <li key={line} className="flex items-start gap-2">
            <svg
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-success"
            >
              <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {line}
          </li>
        ))}
      </ul>
      {help}
    </div>
  );
}

/**
 * "Still sending…" after 8 s without an answer. Always rendered (empty when not slow) so screen readers announce the
 * words when they appear.
 */
function StillSending({ text, className }: { text: string; className: string }) {
  return (
    <p role="status" className={text ? className : "sr-only"} data-order-still-sending>
      {text}
    </p>
  );
}

/** The button's words; while sending, a spinner takes their place and the button keeps its width. */
function ButtonLabel({
  label,
  pending,
  pendingLabel,
  arrow = true,
}: {
  label: string;
  pending: boolean;
  pendingLabel: string;
  /** The call-to-action arrow; left out on the phone bar, where the price beside it needs the room. */
  arrow?: boolean;
}) {
  return (
    <>
      <span className={`inline-flex items-center gap-2 ${pending ? "invisible" : ""}`}>
        {label}
        {arrow && <ArrowRight aria-hidden className="cta-arrow" />}
      </span>
      {pending && (
        <span className="absolute inset-0 flex items-center justify-center">
          <svg viewBox="0 0 24 24" fill="none" className="size-5 animate-spin" aria-hidden>
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
            <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          <span className="sr-only">{pendingLabel}</span>
        </span>
      )}
    </>
  );
}

/** A radio (or, for a choice of several, a checkbox) styled as a tappable card or chip. */
function Choice({
  type = "radio",
  name,
  value,
  checked,
  disabled,
  onChange,
  compact,
  className = "",
  children,
}: {
  type?: "radio" | "checkbox";
  name: string;
  value: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  compact?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={`relative block ${disabled ? "cursor-not-allowed" : "cursor-pointer"} ${className}`}>
      <input
        type={type}
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="peer sr-only"
      />
      <span
        className={`block h-full border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-(color:--focus-ring) peer-disabled:opacity-35 ${
          // compact: 11 px + one 20 px line + 11 px + borders = a 44 px tap target.
          compact ? "rounded-(--radius-control) px-3.5 py-[0.6875rem]" : "rounded-(--radius-card) p-4"
        } ${checked ? "border-selected bg-selected text-on-selected" : "border-border bg-card text-foreground hover:border-foreground"}`}
      >
        {children}
      </span>
    </label>
  );
}

/** − or + beside the "Other" length field: one day a press. */
function StepDays({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-11 shrink-0 place-items-center rounded-(--radius-control) border border-border bg-card text-xl font-semibold text-foreground transition-colors hover:border-foreground disabled:opacity-35"
    >
      <span aria-hidden>{children}</span>
    </button>
  );
}

function SummaryRow({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="text-right font-medium text-foreground tabular-nums">{value}</dd>
    </div>
  );
}

function FieldError({ id, text }: { id: string; text: string | null }) {
  if (!text) return null;
  return (
    <p id={`${id}-error`} className="mt-2 text-sm font-semibold text-danger motion-safe:animate-fade">
      {text}
    </p>
  );
}
