import { LoadingStatus } from "../shell/ShellLocale";

/** One shimmering block. Size and shape come from className (h-*, w-*, rounded-*). */
export function Skeleton({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return <span aria-hidden="true" className={`adm-skeleton ${className}`} style={style} />;
}

export type PageSkeletonLayout = "dashboard" | "table" | "cards" | "form" | "detail";

/** The page's column on wide windows (admin.css): a form's 72 rem or a record's 88 rem; none for a list. */
export type PageSkeletonWidth = "form" | "detail";

/**
 * A content-shaped placeholder for a whole panel page (loading.tsx), built from the real boxes: .adm-page, panels
 * and rows, so the page lands where the skeleton was (`width` is the page's own column modifier, when it has one).
 * Spinners belong only inside a pressed button.
 */
export function PageSkeleton({ layout, width }: { layout: PageSkeletonLayout; width?: PageSkeletonWidth }) {
  return (
    <div className={width ? `adm-page adm-page-${width}` : "adm-page"} aria-busy="true">
      <LoadingStatus />
      {layout === "dashboard" && <DashboardSkeleton />}
      {layout === "table" && <TableSkeleton />}
      {layout === "cards" && <CardsSkeleton />}
      {layout === "form" && <FormSkeleton />}
      {layout === "detail" && <DetailSkeleton />}
    </div>
  );
}

function Lines({ count, className = "h-4" }: { count: number; className?: string }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className={`${className} ${i % 3 === 2 ? "w-2/3" : "w-full"}`} />
      ))}
    </>
  );
}

function Rows({ count }: { count: number }) {
  return (
    <div className="adm-panel adm-panel-flush">
      <div className="adm-table-head flex h-10 items-center px-4">
        <Skeleton className="h-3 w-32" />
      </div>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="adm-row flex items-center gap-4 px-4 py-3">
          <Skeleton className="size-10 shrink-0 rounded-lg" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/**
 * `fill` keeps empty tracks, so a short row (the days-ahead tiles) has tiles as wide as a full row's. `kpi` lays the
 * row on the overview's KPI tracks (two, four from an 80 rem window: admin.css, .adm-kpi-grid). On phones the blocks
 * are narrower, so two tiles share a row as the loaded tiles do (.adm-stat-grid).
 */
function TileRow({
  count = 4,
  fill = false,
  kpi = false,
  foot = true,
}: {
  count?: number;
  fill?: boolean;
  kpi?: boolean;
  /** false for tiles with no line under the figure (the customers' counts). */
  foot?: boolean;
}) {
  return (
    <div className={`adm-stat-grid ${fill ? "adm-stat-grid-fill" : ""} ${kpi ? "adm-kpi-grid" : ""}`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="adm-panel adm-stat-tile grid gap-3">
          <div className="flex items-start justify-between gap-3">
            <Skeleton className="h-3.5 w-28 max-sm:w-16" />
            <Skeleton className="size-8 rounded-adm-control max-sm:size-7" />
          </div>
          <Skeleton className="h-8 w-20 max-sm:h-6" />
          {foot && <Skeleton className="h-3.5 w-32 max-sm:w-24" />}
        </div>
      ))}
    </div>
  );
}

/** The overview's payment methods (owner): the side panel beside the order chart, a ring and its rows. */
export function DashboardPaymentsSkeleton() {
  return (
    <div className="adm-panel grid gap-4">
      <div className="grid gap-2">
        <Skeleton className="h-4 w-44" />
        <Skeleton className="h-3.5 w-56 max-w-full" />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-5">
        <Skeleton className="size-48 shrink-0 rounded-full" />
        <div className="grid min-w-[min(100%,15rem)] flex-1 gap-4">
          {Array.from({ length: 3 }, (_, j) => (
            <div key={j} className="grid gap-2">
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-1.5 w-full rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * The overview's order figures (owner): the KPI tiles, the 30-day chart (its figures, then its bars) with the payment
 * methods beside it, and the breakdown panels, laid out as the loaded figures are (docs/plans/warm-wide-motion.md,
 * slice 4).
 */
export function DashboardOrdersSkeleton() {
  // Fixed heights, so the shimmer does not depend on Math.random during render.
  const bars = [40, 55, 30, 65, 50, 45, 70, 35, 60, 50, 75, 45, 55, 40, 80, 60, 50, 65, 45, 70, 55, 85, 60, 50, 65, 75, 55, 70, 60, 90];
  return (
    <>
      <TileRow kpi />
      <div className="adm-overview-split">
        <div className="adm-panel grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-10 w-48 rounded-xl" />
          </div>
          <div className="adm-mini-stats mb-0!">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="adm-mini-stat">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-6 w-32" />
              </div>
            ))}
          </div>
          <div className="flex h-40 items-end gap-[3px] sm:h-48">
            {bars.map((height, i) => (
              <Skeleton key={i} className="min-w-0 flex-1 rounded-b-none" style={{ height: `${height}%` }} />
            ))}
          </div>
        </div>
        <DashboardPaymentsSkeleton />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="adm-panel grid gap-4">
            <Skeleton className="h-4 w-36" />
            {Array.from({ length: 3 }, (_, j) => (
              <div key={j} className="grid gap-2">
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-1.5 w-full rounded-full" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

/** The overview's ordering hours (owner): the 24-hour strip, then the line with when the figures were read. */
export function DashboardReportsSkeleton() {
  return (
    <div className="adm-panel grid gap-4">
      <div className="grid gap-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3.5 w-72 max-w-full" />
      </div>
      <Skeleton className="h-40 w-full rounded-lg sm:h-48" />
    </div>
  );
}

/** The overview's catalogue part (everyone): dish tiles and the menu-readiness rows. */
/** The overview's days-ahead tiles: tomorrow's rations for everyone, plus endings for owners and managers. */
export function DashboardDaysSkeleton({ tiles = 2 }: { tiles?: number }) {
  return <TileRow count={tiles} fill kpi />;
}

export function DashboardCatalogueSkeleton() {
  return (
    <>
      <TileRow />
      <Rows count={4} />
    </>
  );
}

function DashboardSkeleton() {
  return (
    <>
      <Skeleton className="h-4 w-48" />
      <DashboardOrdersSkeleton />
      <DashboardDaysSkeleton />
      <DashboardCatalogueSkeleton />
    </>
  );
}

/** A list with a search box over it (ingredients, the audit log). */
function TableSkeleton() {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Skeleton className="h-11 w-full rounded-adm-control sm:max-w-sm" />
        <Skeleton className="h-3.5 w-56 max-w-full" />
      </div>
      <Rows count={8} />
    </>
  );
}

/**
 * A list screen's toolbar (docs/plans/warm-wide-motion.md, slice 5): the search taking the row, the view switch and
 * the add button at its right end, then the row of filter chips.
 */
function ToolbarSkeleton() {
  return (
    <>
      <div className="adm-list-toolbar">
        <Skeleton className="h-11 w-full rounded-adm-control sm:w-auto sm:min-w-[22rem] sm:flex-1" />
        <Skeleton className="h-11 w-44 rounded-xl max-sm:w-24" />
        <Skeleton className="ml-auto h-11 w-36 rounded-adm-btn max-sm:w-11" />
      </div>
      <div className="flex gap-2 overflow-hidden">
        {[28, 36, 24, 44, 40].map((width, i) => (
          <Skeleton key={i} className="h-11 shrink-0 rounded-full" style={{ width: `${width / 4}rem` }} />
        ))}
      </div>
    </>
  );
}

/** Photo cards (dishes, programs, equipment, the menu): 18 rem columns, a 16:10 photo, the words, a foot. */
function CardGrid() {
  return (
    <div className="adm-card-grid">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="adm-panel adm-panel-flush">
          <Skeleton className="aspect-[16/10] w-full rounded-none" />
          <div className="grid gap-2 p-4">
            <div className="flex justify-between gap-3">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-16" />
            </div>
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="mt-1 h-3 w-2/3" />
            <Skeleton className="mt-2 h-5 w-24 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The dishes list (also inside the page, behind its <Suspense>): toolbar, chips, count line, then cards or rows. */
export function DishesSkeleton({ view }: { view: "cards" | "list" }) {
  return (
    <>
      <ToolbarSkeleton />
      <div className="flex min-h-10 items-center">
        <Skeleton className="h-3.5 w-24" />
      </div>
      {view === "cards" ? <CardGrid /> : <Rows count={8} />}
    </>
  );
}

function CardsSkeleton() {
  return <DishesSkeleton view="cards" />;
}

function FormSkeleton() {
  return (
    <>
      <Skeleton className="h-4 w-80 max-w-full" />
      {Array.from({ length: 2 }, (_, i) => (
        <div key={i} className="adm-panel grid gap-4">
          <Skeleton className="h-5 w-48" />
          <div className="grid gap-4 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, j) => (
              <div key={j} className="grid gap-2">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-11 w-full rounded-adm-control" />
              </div>
            ))}
          </div>
          <Skeleton className="h-10 w-32 rounded-adm-btn" />
        </div>
      ))}
    </>
  );
}

function DetailSkeleton() {
  return (
    <>
      <Skeleton className="h-4 w-80 max-w-full" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid content-start gap-5">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="adm-panel grid gap-3">
              <Skeleton className="h-3.5 w-28" />
              <Lines count={3} />
            </div>
          ))}
        </div>
        <div className="grid content-start gap-5">
          <div className="adm-panel grid gap-3">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-10 w-full rounded-adm-btn" />
            <Skeleton className="h-10 w-full rounded-adm-btn" />
          </div>
          <div className="adm-panel grid gap-3">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-28 w-full rounded-adm-control" />
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * A list page of the sales section (docs/plans/warm-wide-motion.md, slice 6), as it lands: the row of headline figures
 * when it has one (`tiles`: the customers' four counts), the toolbar (the search taking the row, `action` its button
 * at the right end: "New order"), the caption under it, then the rows.
 */
export function ListSkeleton({ tiles = 0, action = false }: { tiles?: number; action?: boolean }) {
  return (
    <div className="adm-page" aria-busy="true">
      <LoadingStatus />
      {tiles > 0 && <TileRow count={tiles} kpi foot={false} />}
      <div className="grid gap-2">
        <div className="adm-list-toolbar max-sm:flex-nowrap">
          <Skeleton className="h-11 min-w-0 flex-1 rounded-adm-control sm:min-w-[22rem]" />
          {action && <Skeleton className="ml-auto h-11 w-36 shrink-0 rounded-adm-btn max-sm:w-11" />}
        </div>
        <Skeleton className="h-3.5 w-80 max-w-full" />
      </div>
      <Rows count={8} />
    </div>
  );
}

/** A row of filter chips (kit/ChipFilter.tsx, ChipLinks.tsx) as it lands: rounded pills of a few widths. */
function ChipRow({ count = 5 }: { count?: number }) {
  return (
    <div className="flex min-w-0 flex-1 gap-2 overflow-hidden">
      {[28, 36, 24, 44, 40, 32, 30, 38].slice(0, count).map((width, i) => (
        <Skeleton key={i} className="h-11 shrink-0 rounded-full" style={{ width: `${width / 4}rem` }} />
      ))}
    </div>
  );
}

/**
 * Cards without photos under a row of chips with the add button at its right end (docs/plans/warm-wide-motion.md,
 * slice 7: the promotions): the intro line, the toolbar, then the grid of cards with a big figure, words and a foot.
 */
export function ChipCardsSkeleton() {
  return (
    <div className="adm-page" aria-busy="true">
      <LoadingStatus />
      <Skeleton className="h-4 w-[40rem] max-w-full" />
      <div className="adm-list-toolbar max-sm:flex-nowrap">
        <ChipRow />
        <Skeleton className="ml-auto h-11 w-40 shrink-0 rounded-adm-btn max-sm:w-11" />
      </div>
      <div className="adm-card-grid">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="adm-panel adm-panel-flush">
            <div className="grid gap-2 p-4">
              <div className="flex justify-between gap-3">
                <Skeleton className="h-8 w-20" />
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <div className="flex items-center justify-between border-t border-adm-border px-3 py-2.5">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-7 w-12 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A list screen of the stock and business sections as it lands (docs/plans/warm-wide-motion.md, slice 7): the intro
 * line, an optional row of headline figures, the toolbar (the search taking the row, the add button at its right end
 * when `action`), an optional row of filter chips, then the rows or photo cards.
 */
export function ToolbarListSkeleton({
  tiles = 0,
  action = false,
  chips = false,
  cards = false,
}: {
  tiles?: number;
  action?: boolean;
  chips?: boolean;
  cards?: boolean;
}) {
  return (
    <div className="adm-page" aria-busy="true">
      <LoadingStatus />
      <Skeleton className="h-4 w-[40rem] max-w-full" />
      {tiles > 0 && <TileRow count={tiles} />}
      <div className="adm-list-toolbar max-sm:flex-nowrap">
        <Skeleton className="h-11 min-w-0 flex-1 rounded-adm-control sm:min-w-[22rem]" />
        {action && <Skeleton className="ml-auto h-11 w-40 shrink-0 rounded-adm-btn max-sm:w-11" />}
      </div>
      {chips && <ChipRow />}
      {cards ? <CardGrid /> : <Rows count={8} />}
    </div>
  );
}
