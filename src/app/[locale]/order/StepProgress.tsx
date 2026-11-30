import type { ReactNode } from "react";
import { NumberedSteps } from "@/components/NumberedSteps";

/**
 * Phones' order steps: "Step 2 of 3" over the numbered progress tabs ("01 02 03", components/NumberedSteps.tsx). The
 * current step's line grows in (400 ms) when it is reached and shrinks back on Back. The label and the tabs are hidden
 * from assistive tech: the step heading that takes focus carries the same words ("Step 2 of 3: Delivery").
 * `children` sits at the end of the label row (the Back button) and stays reachable.
 */
export function StepProgress({
  current,
  total,
  label,
  children,
}: {
  current: number;
  total: number;
  label: string;
  children?: ReactNode;
}) {
  return (
    <div>
      <div className="flex min-h-11 items-center justify-between gap-3">
        <p className="label text-muted-foreground tabular-nums" aria-hidden>
          {label}
        </p>
        {children}
      </div>
      <NumberedSteps total={total} current={current} className="mt-1" />
    </div>
  );
}
