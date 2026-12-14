import { ArrowDownRight, ArrowUpRight, Tags } from "lucide-react";
import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, type Locale } from "@/i18n/config";
import { requireOwner } from "@/lib/admin/auth";
import { loadPriceMoves, type PriceMove } from "@/lib/admin/finance/food-cost";
import type { FinanceMonth } from "@/lib/admin/finance/month";
import { isIngredientUnit, priceUnitLabel, samePriceUnit, type IngredientUnit } from "@/lib/admin/ingredients";
import { formatDateTime } from "@/lib/admin/orders";
import { localized } from "@/lib/data/localized";
import { Badge } from "../../kit/Badge";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";
import { Skeleton } from "../../kit/Skeleton";
import { Labeled, signed, signedPct } from "./figures";

/*
 * Finance → Month: the month's ingredient price changes (docs/plans/cost-history.md, slice 3;
 * public.ingredient_price_moves), largest rise first: the price when the month began → after its last change, the
 * change in percent, how many changes, the last one's time and who made it, and what the change adds to one ration-day
 * at today's recipes and menu. Each links to the ingredient, whose form lists every change. Owner only here (Finance);
 * the function gives the effect on a ration to the owner alone.
 *
 * Migration 0039: each price is labelled with its own unit; when the two are per different units (10 000 per kg → 500
 * per piece) there is no percentage and no effect, only "the unit changed". An ingredient on the menu whose effect
 * cannot be worked out (a tech card line in a unit that does not convert) says so, never "not on the menu".
 */
export async function PriceMovesPanel({ month, to, locale }: { month: FinanceMonth; to: string; locale: Locale }) {
  const { supabase } = await requireOwner();
  const t = getAdminDictionary(locale);
  const p = t.finance.priceMoves;
  const selfHref = month.isCurrent ? "/finance" : `/finance?m=${month.key}`;
  const title = (
    <Labeled topic="priceMoves" locale={locale}>
      {p.title}
    </Labeled>
  );

  let moves: PriceMove[] | null = null;
  try {
    moves = await loadPriceMoves(supabase, month.from, to);
  } catch (error) {
    console.error("finance: price moves failed", error instanceof Error ? error.message : error);
  }

  if (!moves) {
    return (
      <Panel title={title} data-testid="price-moves">
        <Notice tone="negative" retry={{ href: selfHref, label: t.common.retry }}>
          {p.loadFailed}
        </Notice>
      </Panel>
    );
  }

  if (moves.length === 0) {
    return (
      <Panel title={title} description={p.lead} data-testid="price-moves">
        <EmptyState icon={Tags}>{p.empty}</EmptyState>
      </Panel>
    );
  }

  return (
    <Panel flush title={title} description={p.lead} data-testid="price-moves">
      <ul>
        {moves.map((move) => (
          <MoveRow key={move.ingredientId} move={move} locale={locale} />
        ))}
      </ul>
    </Panel>
  );
}

function MoveRow({ move, locale }: { move: PriceMove; locale: Locale }) {
  const t = getAdminDictionary(locale);
  const p = t.finance.priceMoves;
  const ti = t.ingredients;
  // Each price per its own unit (migration 0039); without one, the ingredient's unit now.
  const now = isIngredientUnit(move.unit) ? move.unit : null;
  const afterUnit = move.unitAfter ?? now;
  const afterPieces = move.unitAfter ? move.piecesPerUnitAfter : null;
  const beforeUnit = move.unitBefore ?? afterUnit;
  const beforePieces = move.unitBefore ? move.piecesPerUnitBefore : afterPieces;
  const differ =
    beforeUnit !== null && afterUnit !== null && !samePriceUnit(beforeUnit, beforePieces, afterUnit, afterPieces);
  const withPieces = differ && beforeUnit === "pack" && afterUnit === "pack";
  const per = (u: IngredientUnit | null, pieces: number | null) =>
    u ? ti.prices.perUnit(priceUnitLabel(ti.units, u, pieces, withPieces)) : "";
  const price = (value: number | null) => (value === null ? p.noPrice : formatSum(value));
  const priced = (value: number | null, u: IngredientUnit | null, pieces: number | null) =>
    value === null ? p.noPrice : `${formatSum(value)} ${per(u, pieces)}`.trim();
  const rise = move.change !== null && move.change > 0;
  const fall = move.change !== null && move.change < 0;
  const who = move.lastChangedByName.trim() || "—";

  const effect =
    move.rationEffect !== null ? (
      <span className={`font-semibold ${move.rationEffect > 0 ? "text-adm-negative" : move.rationEffect < 0 ? "text-adm-positive" : ""}`}>
        {p.effect(`${move.rationEffect > 0 ? "+" : ""}${signed(move.rationEffect)} ${t.common.currency}`)}
      </span>
    ) : !move.onMenu ? (
      <span className="text-adm-muted">{p.notOnMenu}</span>
    ) : (
      // On the menu, but the effect cannot be worked out: the unit changed, or a tech card line's unit does not convert.
      <span className="text-adm-muted" data-reason={move.effectUnknownReason ?? undefined}>
        {move.unitChanged || move.effectUnknownReason === "unit_changed" ? p.effectUnitChanged : p.effectUnknown}
      </span>
    );

  return (
    <li className="adm-row flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3 sm:px-5" data-testid="price-move">
      {/* The names ask for 12 rem: where the figures at the right leave less (a phone, a long "not on the menu"), the
          figures go under them, at the right, instead of squeezing the names into a column a word wide. */}
      <div className="min-w-0 flex-[1_1_12rem]">
        <p className="flex flex-wrap items-center gap-2">
          {/* Under a finger the name is a 44 px target; the negative margin keeps the row's height. */}
          <Link
            href={`/ingredients/${move.ingredientId}`}
            className="font-semibold text-adm-text underline-offset-2 hover:underline pointer-coarse:-my-[9px] pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
          >
            {localized(move, "name", locale)}
          </Link>
          {move.archived && <Badge tone="neutral">{p.archived}</Badge>}
        </p>
        <p className="tabular-nums text-adm-text">
          {differ ? (
            <>
              {priced(move.priceBefore, beforeUnit, beforePieces)} → {priced(move.priceAfter, afterUnit, afterPieces)}
            </>
          ) : (
            <>
              {price(move.priceBefore)} → {price(move.priceAfter)} {per(afterUnit, afterPieces)}
            </>
          )}
        </p>
        <p className="text-[16px] text-adm-muted">
          {p.changes(move.changes)}
          {" · "}
          <time dateTime={move.lastChangedAt}>{formatDateTime(move.lastChangedAt, locale)}</time>
          {" · "}
          {who}
        </p>
      </div>
      <div className="ml-auto grid shrink-0 justify-items-end gap-1 text-right text-[16px] tabular-nums">
        {move.unitChanged ? (
          // Prices per different units do not compare: no rise or drop.
          <Badge tone="neutral">{p.unitChanged}</Badge>
        ) : move.changePct !== null ? (
          // A rise in a cost is bad news: red up, green down.
          <Badge
            tone={rise ? "negative" : fall ? "positive" : "neutral"}
            icon={rise ? <ArrowUpRight aria-hidden="true" /> : fall ? <ArrowDownRight aria-hidden="true" /> : undefined}
            className="tabular-nums"
          >
            {signedPct(move.changePct, locale)}
          </Badge>
        ) : (
          <Badge tone="neutral">{move.priceBefore === null ? p.firstPrice : p.cleared}</Badge>
        )}
        {effect}
      </div>
    </li>
  );
}

/** While the panel loads. */
export function PriceMovesSkeleton() {
  return (
    <div className="adm-panel grid gap-3" aria-hidden="true">
      <Skeleton className="h-4 w-44" />
      <Skeleton className="h-3 w-64" />
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

