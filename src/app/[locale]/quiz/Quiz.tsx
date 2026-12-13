"use client";

import { ArrowLeft, ArrowRight } from "@/components/icons";
import Link from "next/link";
import {
  ViewTransition,
  startTransition,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { NumberedSteps } from "@/components/NumberedSteps";
import type { Dictionary } from "@/i18n";
import { formatSum, type Locale } from "@/i18n/config";
import { track } from "@/lib/analytics/client";
import { DIRECTION_GOAL, quizBodyGoal } from "@/lib/body-goal";
import {
  ACTIVITIES,
  GOALS,
  largestLevelFarBelow,
  recommend,
  type Activity,
  type CalculatorProgram,
  type Goal,
  type NumericField,
  type Sex,
} from "@/lib/calculator";
import { useCountUp } from "@/lib/use-count-up";
import { NumberField, useNumberFields } from "../calculator/fields";

type Props = {
  locale: Locale;
  t: Dictionary["quiz"];
  c: Dictionary["calculator"];
  /** The calculator's note for a norm far above the largest ration (bodyGoal.aboveLargest: {gap} and {max} in kcal). */
  aboveLargest: string;
  programs: CalculatorProgram[];
  telegramUrl: string;
};

/** Questions, then the result (step 3). */
const QUESTIONS = 3;
type Step = 0 | 1 | 2 | 3;

/**
 * Each step after the first has a history entry of its own (pushState), so the browser's Back goes to the
 * previous question instead of leaving the page. No element has these ids, so the browser never scrolls to them.
 */
const HASH: Record<Step, string> = { 0: "", 1: "#step-2", 2: "#step-3", 3: "#result" };
const stepFromHash = (hash: string): Step =>
  (([1, 2, 3] as const).find((step) => HASH[step] === hash) ?? 0) as Step;

const BODY_FIELDS: readonly NumericField[] = ["age", "height", "weight"];

/**
 * The program finder: goal, activity, then sex / age / height / weight on one screen, then the result from the
 * calculator's own maths (quizBodyGoal in src/lib/body-goal.ts) and its recommendation (src/lib/calculator.ts). Answers
 * live in component state; the step lives in the URL hash. A reload starts over (the answers are gone), so a hash on arrival is dropped.
 */
export function Quiz({ locale, t, c, aboveLargest, programs, telegramUrl }: Props) {
  const [requested, setRequested] = useState<Step>(0);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [sex, setSex] = useState<Sex | null>(null);
  const fields = useNumberFields(BODY_FIELDS);

  const { age, height, weight } = fields.parsed;
  const bodyDone = sex !== null && age !== null && height !== null && weight !== null;
  // A step can only show once every earlier question is answered (Back / Forward through history, restart).
  const reachable: Step = !goal ? 0 : !activity ? 1 : !bodyDone ? 2 : 3;
  const step = Math.min(requested, reachable) as Step;
  const answered = [goal !== null, activity !== null, bodyDone][step] ?? false;

  // The calculator's maths (src/lib/body-goal.ts, quizBodyGoal): average muscularity and a goal weight from the
  // answer, so the quiz and /calculator give the same calories, macros and program for the same person.
  const result =
    goal && activity && bodyDone
      ? quizBodyGoal({ sex: sex!, age: age!, height: height!, weight: weight!, activity, goal })
      : null;
  const plan = result ? recommend(programs, result.kcal, DIRECTION_GOAL[result.direction]) : null;
  // As on the calculator: a norm 1,000+ kcal above the largest ration says so instead of "the closest level".
  const largestFar = plan && result ? largestLevelFarBelow(programs, result.kcal) : null;
  const largestNote =
    result && largestFar !== null
      ? aboveLargest.replaceAll("{gap}", formatSum(result.kcal - largestFar)).replaceAll("{max}", formatSum(largestFar))
      : null;
  const shownKcal = useCountUp(step === 3 && result ? result.kcal : null);

  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  function show(next: Step) {
    // A long step scrolled under the header: bring the quiz's top back before the next question fades in.
    const el = section.current;
    if (el && el.getBoundingClientRect().top < 64) el.scrollIntoView({ block: "start", behavior: "instant" });
    moved.current = true;
    startTransition(() => setRequested(next));
  }

  useEffect(() => {
    // Arriving on #step-3 after a reload: the answers are gone, so start at the first question.
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    const onPopState = () => show(stepFromHash(location.hash));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Analytics: the answers last sent as quiz_completed, so Back and Next to the same result do not count twice.
  const completed = useRef("");

  // After a step change (never on arrival), keyboard and screen-reader users land on the new question.
  useEffect(() => {
    if (moved.current) heading.current?.focus({ preventScroll: true });
  }, [step]);

  function advance() {
    if (!answered || step === 3) return;
    const next = (step + 1) as Step;
    // Analytics: sent from the Next that opens the result, never from the browser's Back / Forward through the steps
    // or a kept page shown again. Once per set of answers; the goal and the matched program only.
    const answers = JSON.stringify([goal, activity, sex, age, height, weight]);
    if (next === 3 && goal && completed.current !== answers) {
      completed.current = answers;
      track("quiz_completed", { goal, program: plan?.program.slug ?? "none", locale });
    }
    history.pushState(null, "", location.pathname + location.search + HASH[next]);
    show(next);
  }

  function restart() {
    const back = step;
    completed.current = "";
    setGoal(null);
    setActivity(null);
    setSex(null);
    for (const field of BODY_FIELDS) fields.set(field, "");
    // Back to the first entry, so history holds no stale steps; the popstate shows question one.
    if (back > 0) history.go(-back);
  }

  const macros = result
    ? ([
        [c.protein, result.protein, (result.protein * 4) / result.kcal],
        [c.fat, result.fat, (result.fat * 9) / result.kcal],
        [c.carbs, result.carbs, (result.carbs * 4) / result.kcal],
      ] as const)
    : [];
  const announcement =
    step === 3 && result
      ? [
          `${c.resultLabel}: ${formatSum(result.kcal)} ${c.kcal}.`,
          macros.map(([term, grams]) => `${term} ${grams} ${c.grams}`).join(", ") + ".",
          plan ? `${c.planLabel}: ${plan.program.name} ${plan.variant.kcal}.` : c.noPlan,
          largestNote ?? "",
        ]
          .filter(Boolean)
          .join(" ")
      : "";

  const orderHref = plan ? `/${locale}/order?program=${plan.program.slug}&kcal=${plan.variant.kcal}` : null;
  const headingClass = "display-md text-foreground focus:outline-none md:text-4xl";

  let content: ReactNode;
  if (step === 0) {
    content = (
      // A radiogroup named by its heading, not a fieldset: a fieldset does not pass a stretched height on to its
      // content, and on phones the choices share the free height above the pinned button.
      <div role="radiogroup" aria-labelledby="quiz-q-goal" className="min-w-0 max-md:flex max-md:flex-1 max-md:flex-col">
        <h2 id="quiz-q-goal" ref={heading} tabIndex={-1} className={headingClass}>
          {t.goal}
        </h2>
        <div className="mt-6 grid gap-3 max-md:flex-1 max-md:auto-rows-[minmax(3.5rem,5.5rem)]">
          {GOALS.map((value) => (
            <Choice
              key={value}
              name="goal"
              checked={goal === value}
              onChange={() => setGoal(value)}
              title={c.goals[value].title}
              hint={c.goals[value].hint}
            />
          ))}
        </div>
      </div>
    );
  } else if (step === 1) {
    content = (
      // A radiogroup named by its heading, not a fieldset: a fieldset does not pass a stretched height on to its
      // content, and on phones the choices share the free height above the pinned button.
      <div role="radiogroup" aria-labelledby="quiz-q-activity" className="min-w-0 max-md:flex max-md:flex-1 max-md:flex-col">
        <h2 id="quiz-q-activity" ref={heading} tabIndex={-1} className={headingClass}>
          {t.activity}
        </h2>
        <div className="mt-6 grid gap-3 max-md:flex-1 max-md:auto-rows-[minmax(3.5rem,5.5rem)]">
          {ACTIVITIES.map((value) => (
            <Choice
              key={value}
              name="activity"
              checked={activity === value}
              onChange={() => setActivity(value)}
              title={c.activities[value].title}
              hint={c.activities[value].hint}
            />
          ))}
        </div>
      </div>
    );
  } else if (step === 2) {
    const labels: Record<NumericField, { label: string; unit: string }> = {
      age: { label: c.age, unit: c.ageUnit },
      height: { label: c.height, unit: c.heightUnit },
      weight: { label: c.weight, unit: c.weightUnit },
    };
    content = (
      <div>
        <h2 ref={heading} tabIndex={-1} className={headingClass}>
          {t.body}
        </h2>
        <p className="mt-2 text-muted-foreground">{t.bodyHint}</p>
        <fieldset className="mt-6">
          <legend className="label text-muted-foreground">{c.sex}</legend>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {(
              [
                ["female", c.female],
                ["male", c.male],
              ] as const
            ).map(([value, title]) => (
              <Choice key={value} name="sex" checked={sex === value} onChange={() => setSex(value)} title={title} />
            ))}
          </div>
        </fieldset>
        <div className="mt-6 grid grid-cols-3 gap-3">
          {BODY_FIELDS.map((field) => (
            <NumberField
              key={field}
              id={`quiz-${field}`}
              field={field}
              label={labels[field].label}
              unit={labels[field].unit}
              value={fields.values[field]}
              invalid={fields.showError(field)}
              rangeError={c.rangeError}
              onChange={(raw) => fields.set(field, raw)}
              onBlur={() => fields.blur(field)}
            />
          ))}
        </div>
      </div>
    );
  } else {
    content = result && (
      <div className="card p-6 md:p-8">
        {plan ? (
          <>
            <h2 ref={heading} tabIndex={-1} className="label focus:outline-none">
              {c.planLabel}
            </h2>
            <span className="mt-4 block h-1 w-8 rounded-full" style={{ background: plan.program.tagColor }} aria-hidden />
            <p className="mt-3 text-4xl font-bold leading-tight tracking-[-0.035em] text-foreground md:text-5xl">
              {plan.program.name} <span className="text-muted-foreground tabular-nums">/ {plan.variant.kcal}</span>
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {c.from} <span className="font-semibold text-foreground tabular-nums">{formatSum(plan.variant.fromPrice)}</span>{" "}
              {c.perDay}
            </p>
            {largestNote ? (
              <p className="mt-3 text-sm leading-relaxed text-foreground">{largestNote}</p>
            ) : (
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{c.planNote}</p>
            )}
          </>
        ) : (
          <>
            <h2 ref={heading} tabIndex={-1} className="label focus:outline-none">
              {t.resultTitle}
            </h2>
            <p className="mt-3 leading-relaxed text-foreground">{c.noPlan}</p>
          </>
        )}

        <div className="mt-6 border-t border-border pt-5">
          <p className="label">{t.kcalLabel}</p>
          <p className="mt-3 text-5xl font-bold tracking-[-0.035em] text-foreground tabular-nums" aria-hidden>
            {formatSum(shownKcal)} <span className="text-lg font-medium tracking-normal text-muted-foreground">{c.kcal}</span>
          </p>
          <dl className="mt-5 grid grid-cols-3 gap-3" aria-hidden>
            {macros.map(([term, grams, ratio]) => (
              <div key={term}>
                <dt className="text-xs text-muted-foreground">{term}</dt>
                <dd className="mt-1 text-lg font-semibold text-foreground tabular-nums">
                  {grams} <span className="text-sm font-normal text-muted-foreground">{c.grams}</span>
                </dd>
                <dd className="mt-2 h-1 overflow-hidden rounded-full bg-secondary">
                  <span
                    className="grow-x grow-live block h-full rounded-full bg-selected"
                    style={{ "--bar": Math.min(ratio, 1).toFixed(3) } as CSSProperties}
                  />
                </dd>
              </div>
            ))}
          </dl>
          {result.floored && (
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{c.floored.replace("{min}", String(result.kcalFloor))}</p>
          )}
        </div>

        <div className="mt-6 grid gap-3 border-t border-border pt-5 sm:grid-cols-2">
          {plan && (
            <Link
              href={`/${locale}/menu?program=${plan.program.slug}&kcal=${plan.variant.kcal}`}
              className="btn btn-secondary"
            >
              {c.menu}
            </Link>
          )}
          <a href={telegramUrl} className="btn btn-secondary" rel="noopener">
            {c.telegram}
          </a>
        </div>
        <p className="mt-5 text-xs leading-relaxed text-muted-foreground">{t.note}</p>
        <button
          type="button"
          onClick={restart}
          className="press mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground"
        >
          {t.restart}
        </button>
      </div>
    );
  }

  return (
    // Phones: at least a screen tall (under the 56 px header), so the pinned bar sits at the bottom of the screen
    // whenever the quiz is in view, and never over the footer. From md it is a centred column.
    <section
      ref={section}
      aria-label={t.short}
      className="container-page flex scroll-mt-14 flex-col pt-6 max-md:min-h-[calc(100dvh-3.5rem)] md:max-w-2xl md:pt-12 lg:scroll-mt-16"
    >
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
      <div>
        <p className="label text-muted-foreground tabular-nums">
          {step < 3 ? t.step.replace("{n}", String(step + 1)).replace("{total}", String(QUESTIONS)) : t.resultTitle}
        </p>
        {/* "01 02 03": the current question's line grows in; on the result every step is passed. */}
        <NumberedSteps total={QUESTIONS} current={step} className="mt-3" />
      </div>

      <form
        className="flex flex-1 flex-col"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          advance();
        }}
      >
        {/* Same place, the next question: the old one fades out, the new one fades in and rises 12 px. */}
        <ViewTransition key={step} name="quiz-step" share="quiz-step" default="none">
          {/* Phones: a column, so a step of choices can stretch to the pinned button (the choices share the free height). */}
          <div className="pb-8 pt-6 max-md:flex max-md:flex-1 max-md:flex-col md:pt-8">{content}</div>
        </ViewTransition>

        <div className="sticky bottom-0 z-20 -mx-5 mt-auto border-t border-border bg-background px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:mx-0 md:border-0 md:px-0 md:pb-12">
          <div className="flex gap-3">
            {step > 0 && (
              // Phones: an arrow-only circle (the word stays for screen readers), so the main button keeps its width.
              <button
                type="button"
                onClick={() => history.back()}
                className="btn btn-secondary min-h-12 shrink-0 max-sm:size-12 max-sm:!p-0"
              >
                <ArrowLeft aria-hidden className="size-4" />
                <span className="max-sm:sr-only">{t.back}</span>
              </button>
            )}
            {step < 3 ? (
              <button
                type="submit"
                disabled={!answered}
                className="btn btn-primary min-h-12 flex-1 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {step === 2 ? t.showResult : t.next}
              </button>
            ) : orderHref ? (
              <Link href={orderHref} className="btn btn-accent min-h-12 flex-1">
                {c.order}
                <ArrowRight aria-hidden className="cta-arrow" />
              </Link>
            ) : (
              <a href={telegramUrl} className="btn btn-primary min-h-12 flex-1" rel="noopener">
                {c.telegram}
              </a>
            )}
          </div>
        </div>
      </form>
    </section>
  );
}

/** One answer: a ≥ 56 px row, the radio visually hidden inside (press feedback from globals.css). */
function Choice({
  name,
  checked,
  onChange,
  title,
  hint,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  hint?: string;
}) {
  return (
    <label className="relative block h-full cursor-pointer">
      <input type="radio" name={name} checked={checked} onChange={onChange} className="peer sr-only" />
      <span
        className={`flex h-full min-h-14 items-center justify-between gap-4 rounded-(--radius-control) border px-4 py-3 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-(color:--focus-ring) ${
          checked ? "border-selected bg-selected text-on-selected" : "border-border bg-card text-foreground hover:border-foreground"
        }`}
      >
        <span className="min-w-0">
          <span className="block font-semibold">{title}</span>
          {hint && <span className="mt-0.5 block text-sm opacity-75">{hint}</span>}
        </span>
        <span
          aria-hidden
          className={`flex size-6 shrink-0 items-center justify-center rounded-full border ${
            checked ? "border-background bg-background text-foreground" : "border-input"
          }`}
        >
          {checked && (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M2.5 6.2l2.3 2.3 4.7-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </span>
      </span>
    </label>
  );
}
