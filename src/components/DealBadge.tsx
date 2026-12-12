/**
 * «−20%»: the trial deal's badge (docs/plans/trial-deals.md), in the warm accent with its own fill and ink, so it reads
 * the same on the white card, the chosen (ink) card and the forest bands. Used by the price tables and the order form.
 */
export function DealBadge({ pct, className = "" }: { pct: number; className?: string }) {
  return (
    <span
      className={`inline-block rounded-full bg-warm px-2 py-0.5 align-middle text-xs font-bold tracking-normal text-on-warm tabular-nums ${className}`}
      data-trial-deal-badge
    >
      −{pct}%
    </span>
  );
}
