/** Two-digit step numbers ("01", "02"), in Latin digits like every figure on the site. */
export function stepNumber(index: number) {
  return String(index + 1).padStart(2, "0");
}

/**
 * Numbered progress tabs for a multi-step flow (design language, docs/plans/premium-minimal-redesign.md): "01 02 03"
 * in micro-label type, each over a 2 px hairline. Steps already passed and the current one are ink; the current step's
 * line grows in when it is reached and shrinks back when the flow returns to an earlier step (globals.css,
 * .numbered-steps). Hidden from assistive tech: the flow's focused step heading already names the step.
 */
export function NumberedSteps({
  total,
  current,
  className,
}: {
  total: number;
  /** Zero-based. */
  current: number;
  className?: string;
}) {
  return (
    <div aria-hidden className={className ? `numbered-steps ${className}` : "numbered-steps"}>
      {Array.from({ length: total }, (_, index) => (
        <span
          key={index}
          className="numbered-step"
          data-state={index < current ? "done" : index === current ? "current" : "next"}
        >
          <span>{stepNumber(index)}</span>
          <i />
        </span>
      ))}
    </div>
  );
}
