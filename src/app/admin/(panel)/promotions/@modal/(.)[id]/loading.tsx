import { LoadingStatus } from "../../../../shell/ShellLocale";
import { Skeleton } from "../../../../kit/Skeleton";

/** The form's two panels while it loads, inside the dialog that is already open (layout.tsx). */
export default function Loading() {
  return (
    <div className="grid gap-5 pb-5" aria-busy="true">
      <LoadingStatus />
      {[3, 2].map((fields, i) => (
        <div key={i} className="adm-panel grid gap-4">
          <Skeleton className="h-5 w-48" />
          <div className="grid gap-4 sm:grid-cols-3">
            {Array.from({ length: fields }, (_, j) => (
              <div key={j} className="grid gap-2">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-11 w-full rounded-adm-control" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
