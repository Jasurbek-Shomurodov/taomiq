import { Skeleton } from "../../../kit/Skeleton";
import { LoadingStatus } from "../../../shell/ShellLocale";

/** Noor test sender: the intro, the connection panel, then the pickup and destination panels side by side. */
export default function Loading() {
  return (
    <div className="adm-page" aria-busy="true">
      <LoadingStatus />
      <Skeleton className="h-4 w-full max-w-2xl" />
      <div className="adm-panel grid gap-3">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-6 w-40 rounded-full" />
        </div>
        <Skeleton className="h-3.5 w-64 max-sm:w-40" />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="adm-panel grid gap-4">
            <Skeleton className="h-4 w-36" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
            <Skeleton className="h-10 w-full" />
            <div className="grid grid-cols-2 gap-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
