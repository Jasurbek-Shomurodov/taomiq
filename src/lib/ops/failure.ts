/*
 * What a failure report may say (docs/plans/review-high-fixes.md, slice 6). Pure, no imports, so the server
 * (report-failure.ts) and the checks (e2e/failure-reports.spec.ts) share it.
 *
 * Everything that leaves the server about a failure is made here from an explicit list: the scope, a code, the app's
 * route pattern, the step, and (for error tracking only) the error's name, its message when it is one of a list of known
 * safe texts, and the code locations of its stack. Never an error's `details`, `hint` or `cause`: Postgres puts the row's
 * values there.
 */

/** Where it failed. The database accepts any lower-case word (telegram_queue_failure, 0057); the texts are in render.ts. */
export type FailureScope = "order_save" | "telegram_daily" | "costs_daily" | "telegram_outbox" | "admin";

export type FailureExtra = {
  /** The app's route pattern as Next.js names it ("/admin/(panel)/orders/[id]/page"), never the address itself. */
  route?: string;
  /** Which part of the job: a lower-case word. */
  step?: string;
};

export type FailureReport = {
  scope: FailureScope;
  /** A database or network error code, else the error's class name; null when neither is a plain word. */
  code: string | null;
  route: string | null;
  step: string | null;
  /** For error tracking: a new error holding only what is described above. */
  error: Error;
};

const MESSAGE_MAX = 1000;

/** The same shapes the database checks (0057): a word, or a five-character SQLSTATE. Never a phone number. */
const CODE_RE = /^(?:[A-Za-z][A-Za-z0-9_]{0,59}|[A-Z0-9]{5})$/;
const ROUTE_RE = /^\/[A-Za-z0-9_/().@[\]-]{0,199}$/;
const STEP_RE = /^[a-z][a-z_]{0,39}$/;

const fit = (value: unknown, shape: RegExp): string | null =>
  typeof value === "string" && shape.test(value) ? value : null;

const field = (error: unknown, name: "name" | "code" | "message" | "stack"): unknown => {
  try {
    return error !== null && typeof error === "object" ? (error as Record<string, unknown>)[name] : undefined;
  } catch {
    return undefined;
  }
};

/** A name from the database's own schema, as Postgres quotes it. */
const DB_NAME = "[a-z][a-z0-9_]{0,62}";

/**
 * The only messages that leave the server, each matched from its first character to its last: fixed texts, and texts whose
 * one variable part is a name from our own schema or an error code. Any other message may quote what a customer typed (a
 * rejected value, a filter, JSON), and no cleaning tells a name or an address from a word reliably, so it is left out: the
 * name and the code still say what kind of failure it was, and the server log has the rest.
 */
const SAFE_MESSAGES: readonly RegExp[] = [
  // The app's own (the call sites of reportFailure).
  /^submit_order: unreadable answer$/,
  /^record_cost_days failed: (?:[A-Z0-9]{5}|PGRST[0-9]{3}|[A-Za-z]{1,40}Error|unknown)$/,
  /^telegram outbox: gave up on a message \((?:http_[0-9]{3}|net_[A-Z_]{1,40}|timeout|network|menu_read|prices_read|unknown)\)$/,
  /^telegram outbox: the run stopped on a database error$/,
  // Postgres.
  new RegExp(`^new row for relation "${DB_NAME}" violates check constraint "${DB_NAME}"$`),
  new RegExp(`^duplicate key value violates unique constraint "${DB_NAME}"$`),
  new RegExp(`^null value in column "${DB_NAME}" of relation "${DB_NAME}" violates not-null constraint$`),
  new RegExp(`^insert or update on table "${DB_NAME}" violates foreign key constraint "${DB_NAME}"$`),
  new RegExp(`^permission denied for (?:table|function|schema|sequence) ${DB_NAME}$`),
  /^canceling statement due to (?:statement timeout|lock timeout|user request)$/,
  /^deadlock detected$/,
  /^could not serialize access due to (?:concurrent update|concurrent delete)$/,
  /^sorry, too many clients already$/,
  // PostgREST and the network.
  new RegExp(`^Could not find the function public\\.${DB_NAME}(?:\\((?:p_[a-z0-9_]{1,60}(?:, p_[a-z0-9_]{1,60}){0,29})?\\)| without parameters) in the schema cache$`),
  /^Timed out acquiring connection from connection pool\.$/,
  /^JWT expired$/,
  /^(?:TypeError: )?fetch failed$/,
  /^(?:TimeoutError: )?The operation was aborted due to timeout$/,
  /^(?:AbortError: )?This operation was aborted$/,
];

/** `message` when it is one of the known safe texts, else null. */
export function safeMessage(message: unknown): string | null {
  return typeof message === "string" && message.length <= MESSAGE_MAX && SAFE_MESSAGES.some((shape) => shape.test(message))
    ? message
    : null;
}

const FRAME_RE = /^\s+at [^\n]*:\d+:\d+\)?$/;

/**
 * The code locations of a stack. Its head repeats the message, which may have lines that look like locations, so only
 * what comes after the message counts; none when the message is not found there.
 */
function stackFrames(stack: unknown, message: unknown): string[] {
  if (typeof stack !== "string" || typeof message !== "string") return [];
  const start = stack.indexOf(message);
  if (start < 0) return [];
  return stack.slice(start + message.length).split("\n").filter((line) => FRAME_RE.test(line)).slice(0, 50);
}

/**
 * The report of `error` (anything that was thrown, or a database error object). Never throws. A back-office error keeps
 * its name and code only, never its message or stack: those screens deal with customers' personal data.
 */
export function describeFailure(scope: FailureScope, error: unknown, extra: FailureExtra = {}): FailureReport {
  const name = fit(field(error, "name"), CODE_RE) ?? "Error";
  const raw = field(error, "message");
  const message = scope === "admin" ? null : safeMessage(raw);
  const code = fit(field(error, "code"), CODE_RE) ?? (name === "Error" ? null : name);

  const safe = new Error(message ?? code ?? "message withheld");
  safe.name = name;
  const frames = scope === "admin" ? [] : stackFrames(field(error, "stack"), raw);
  safe.stack = [`${name}: ${safe.message}`, ...frames].join("\n");

  return { scope, code, route: fit(extra.route, ROUTE_RE), step: fit(extra.step, STEP_RE), error: safe };
}

/** The two channels, as report-failure.ts wires them; the checks pass their own. */
export type FailureChannels = {
  /** Error tracking; null when analytics is off. */
  capture: ((report: FailureReport) => Promise<void>) | null;
  /** Queues the group's message; false when nothing was queued (the scope's message of this hour is already there). */
  queue: ((report: FailureReport) => Promise<boolean>) | null;
  /** Delivers what was queued; null leaves it to the next drain. */
  drain: (() => Promise<void>) | null;
};

/** Tells both channels, each on its own: one that fails or is off never stops the other. Never throws. */
export async function deliverFailure(report: FailureReport, channels: FailureChannels): Promise<void> {
  const { capture, queue, drain } = channels;
  const results = await Promise.allSettled([
    (async () => capture?.(report))(),
    (async () => {
      if (queue && (await queue(report))) await drain?.();
    })(),
  ]);
  for (const result of results) {
    if (result.status === "rejected") {
      const reason: unknown = result.reason;
      console.error("failure report: not delivered", report.scope, reason instanceof Error ? reason.name : "unknown error");
    }
  }
}
