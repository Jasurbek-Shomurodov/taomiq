import { Check } from "./icons";
import type { Dictionary } from "@/i18n";
import { isAccountEnabled } from "@/lib/account/methods";
import { getOrderSettings } from "@/lib/data/catalog";
import { DEFAULT_CUTOFF_HOUR } from "@/lib/order/rules";

/** "How it works": the three steps from choosing a program to the morning delivery. Home and goal pages. */
export function HowItWorks({
  t,
  id,
  lead,
  className = "",
}: {
  t: Dictionary;
  /** Anchor for in-page links (home: "how"). */
  id?: string;
  /** A paragraph under the heading (home: the direct answer, src/lib/direct-answer.ts). */
  lead?: string;
  /** Extra classes on the section (home: a shorter top on phones, under the week's row). */
  className?: string;
}) {
  return (
    <section id={id} className={`container-page scroll-mt-20 lg:scroll-mt-28 py-16 md:py-20 ${className}`}>
      <h2 className="reveal display-lg text-foreground">{t.how.title}</h2>
      {lead && <p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground sm:text-lg">{lead}</p>}
      <ol className="mt-10 grid gap-8 md:grid-cols-3">
        {t.how.steps.map((step, index) => (
          <li key={step.title} className="reveal border-t-2 border-foreground pt-5">
            <p className="label tabular">0{index + 1}</p>
            <h3 className="mt-3 text-xl font-bold tracking-tight text-foreground">{step.title}</h3>
            <p className="mt-2 leading-relaxed text-muted-foreground">{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * "Already included in the price": delivery, exclusions and swaps, pause, one price. Home and goal pages. Only what
 * is true today (docs/plans/customer-site-round-2.md, item 2): a pause or a move is made in the account before the
 * order cutoff hour the day before (docs/plans/pause-and-skip-days.md, slice 3), or asked for by message while customer
 * sign-in is off. The hour comes from the settings, so it matches the order form's start-date hint and the account.
 */
export async function Included({ t }: { t: Dictionary }) {
  let cutoffHour = DEFAULT_CUTOFF_HOUR;
  try {
    cutoffHour = (await getOrderSettings()).cutoffHour;
  } catch (error) {
    console.error("included: settings unavailable", error);
  }
  const pause = isAccountEnabled ? t.included.pause : t.included.pauseByMessage;
  // The pause line is the fourth, before the price.
  const items = [...t.included.items.slice(0, 3), pause, ...t.included.items.slice(3)].map((item) =>
    item.replace("{hour}", String(cutoffHour)),
  );
  return (
    <section className="bg-secondary py-16 md:py-20">
      <div className="container-page grid gap-10 md:grid-cols-2 md:items-center">
        <h2 className="reveal display-lg text-foreground">{t.included.title}</h2>
        <ul className="card grid gap-0 px-6 py-2 md:px-8">
          {items.map((item) => (
            <li key={item} className="flex gap-4 border-b border-border py-4 last:border-b-0">
              <Check aria-hidden className="mt-1 size-5 shrink-0 text-foreground" strokeWidth={2} />
              <span className="text-lg text-foreground">{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
