import { Skeleton } from "../../kit/Skeleton";
import { LoadingStatus } from "../../shell/ShellLocale";

/**
 * Programs and prices: the intro, then a card per program as the loaded page lays them out (admin.css,
 * .adm-program-grid: side by side on a wide window, one above the other at 1440 and on a phone): the program's name
 * and its menu button, its settings rows, then its calorie levels.
 */
export default function Loading() {
  return (
    <div className="adm-page" aria-busy="true">
      <LoadingStatus />
      <Skeleton className="h-4 w-[40rem] max-w-full" />
      <div className="adm-program-grid">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="adm-panel adm-panel-flush">
            <div className="adm-panel-head flex items-center justify-between gap-3">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-9 w-28 rounded-adm-btn" />
            </div>
            {Array.from({ length: 3 }, (_, j) => (
              <div key={j} className="adm-row flex flex-wrap items-start gap-x-6 gap-y-3 px-4 py-4 sm:px-5">
                <Skeleton className="h-4 w-40 sm:mt-3" />
                <Skeleton className="h-11 min-w-0 flex-1 basis-full rounded-adm-control sm:basis-0" />
              </div>
            ))}
            <div className="adm-table-head flex h-10 items-center px-4 sm:px-5">
              <Skeleton className="h-3 w-32" />
            </div>
            {Array.from({ length: 2 }, (_, j) => (
              <div key={j} className="adm-row grid gap-3 px-4 py-4 sm:px-5">
                <Skeleton className="h-5 w-28" />
                <div className="flex flex-wrap gap-4">
                  <Skeleton className="h-11 w-40 rounded-adm-control" />
                  <Skeleton className="h-11 w-32 rounded-adm-control" />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
