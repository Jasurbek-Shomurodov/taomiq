import { Skeleton } from "../../kit/Skeleton";
import { LoadingStatus } from "../../shell/ShellLocale";

/** Delivery sheet: three figure tiles, then one panel of delivery rows per window. */
export default function Loading() {
  return (
    <div className="adm-page" aria-busy="true">
      <LoadingStatus />
      <div className="adm-stat-grid">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="adm-panel adm-stat-tile grid gap-3">
            <div className="flex items-start justify-between gap-3">
              <Skeleton className="h-3.5 w-28 max-sm:w-16" />
              <Skeleton className="size-8 rounded-adm-control max-sm:size-7" />
            </div>
            <Skeleton className="h-8 w-16 max-sm:h-6" />
            <Skeleton className="h-3.5 w-40 max-sm:w-24" />
          </div>
        ))}
      </div>
      {Array.from({ length: 2 }, (_, i) => (
        <div key={i} className="adm-panel adm-panel-flush">
          <div className="adm-panel-head">
            <div className="grid gap-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
          {Array.from({ length: 3 }, (_, j) => (
            <div key={j} className="adm-row grid gap-2 px-4 py-3.5 md:grid-cols-[4rem_1fr_1.5fr_1fr] md:items-start md:gap-4">
              <Skeleton className="h-4 w-12" />
              <div className="grid gap-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-28" />
              </div>
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
