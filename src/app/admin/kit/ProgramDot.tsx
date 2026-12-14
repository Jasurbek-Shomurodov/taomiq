/**
 * A program's own tag colour (from the database) as a chip's mark (docs/plans/warm-wide-motion.md, slice 9): a dot in
 * the chip's icon round (kit/ChipFilter.tsx, ChipLinks.tsx), ringed so a light colour shows on the filled chip.
 * Decoration: the chip's words name the program. Plain module, for server and client components alike.
 */
export function ProgramDot({ color }: { color: string }) {
  return <span aria-hidden="true" className="adm-program-dot" style={{ background: color }} />;
}

/** The dot in its round, for ChipFilter's `glyph` (which takes the whole round's place). */
export function ProgramGlyph({ color }: { color: string }) {
  return (
    <span className="adm-chip-icon">
      <ProgramDot color={color} />
    </span>
  );
}
