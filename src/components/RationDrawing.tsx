/**
 * The ration anatomy's drawing (RationAnatomy.tsx, docs/plans/ration-anatomy.md): a TAOMIQ meal container seen from the
 * front and a little above, in brand line art (ivory strokes, gold accents, flat forest fills). Clearly an
 * illustration, never a fake photo (docs/01-brand-foundation.md, Imagery).
 *
 * One <g> per layer, each with its own class, so globals.css ("Ration anatomy") can bring them in one by one while the
 * chapters scroll past: ra-base (container), ra-grain, ra-protein, ra-veg, ra-sauce, ra-lid, ra-label. At rest every
 * layer is drawn in place: the finished, closed and labelled ration. The lid is clear, so the food shows through it.
 * Decorative: the chapters say in words what the drawing shows.
 */

// Rice and quinoa on the grain base: a fixed pseudo-random scatter (same markup on every render), kept inside the
// mound's ellipse.
function scatter(count: number, seed: number) {
  let s = seed;
  const next = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const points: { x: number; y: number; a: number }[] = [];
  while (points.length < count) {
    const x = 104 + next() * 186;
    const y = 206 + next() * 50;
    const dx = (x - 198) / 96;
    const dy = (y - 236) / 36;
    if (dx * dx + dy * dy > 1) continue;
    points.push({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, a: Math.round(-50 + next() * 100) });
  }
  return points;
}
const RICE = scatter(64, 20261128);
const QUINOA = scatter(14, 777);

// Chicken slices fanned across the front of the main compartment, back to front.
const SLICES = [
  { x: 136, y: 262, r: -14 },
  { x: 178, y: 268, r: -9 },
  { x: 220, y: 272, r: -5 },
  { x: 260, y: 274, r: -1 },
];
const SLICE = "M-34 7C-35-8-20-19 1-19C22-19 37-11 37 3C37 14 23 18 2 18C-20 18-33 16-34 7Z";

// Broccoli florets in the right back compartment: a stem and a cloud of circles each.
const FLORETS = [
  { x: 324, y: 238, s: 0.95 },
  { x: 410, y: 240, s: 0.9 },
  { x: 352, y: 232, s: 1.1 },
  { x: 384, y: 236, s: 1.05 },
];
// A floret's crown: a scalloped circle (bumps bulging outwards), drawn once and reused.
function scallop(cx: number, cy: number, radius: number, bumps: number) {
  const point = (i: number) => {
    const a = (i / bumps) * 2 * Math.PI;
    return `${(cx + Math.cos(a) * radius).toFixed(2)} ${(cy + Math.sin(a) * radius).toFixed(2)}`;
  };
  const r = (Math.sin(Math.PI / bumps) * radius * 1.15).toFixed(2);
  let d = `M${point(0)}`;
  for (let i = 1; i <= bumps; i++) d += `A${r} ${r} 0 0 1 ${point(i)}`;
  return `${d}Z`;
}
const CROWN = scallop(0, -6, 14, 10);

export function RationDrawing({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="40 150 440 250"
      aria-hidden
      focusable="false"
      className={`ration-drawing block h-auto w-full overflow-visible ${className}`}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* The container: shadow, front wall, rim, the dark inside and the two dividers. */}
      <g className="ra-base">
        <ellipse cx="260" cy="380" rx="198" ry="11" className="fill-black/25" />
        <path
          d="M70 290L83 344Q86 372 120 373L400 373Q434 372 437 344L450 290Q450 312 416 312L104 312Q70 312 70 290Z"
          className="fill-forest stroke-ivory/90"
          strokeWidth="1.5"
        />
        {/* A moulded lip just under the rim, and a faint reflection down the front wall. */}
        <path d="M76 304Q79 324 112 325L408 325Q441 324 444 304" className="stroke-gold/45" strokeWidth="1" />
        <path d="M116 334L126 360" className="stroke-ivory/20" strokeWidth="1" />
        <path d="M132 334L140 354" className="stroke-ivory/10" strokeWidth="1" />
        <rect x="70" y="200" width="380" height="112" rx="34" ry="22" className="fill-forest-soft stroke-ivory/90" strokeWidth="1.5" />
        <rect x="82" y="208" width="356" height="96" rx="28" ry="17" className="fill-[#0c211c] stroke-ivory/45" strokeWidth="1" />
        <path d="M96 252V246Q96 232 122 232H398Q424 232 424 246V252" className="stroke-ivory/10" strokeWidth="1" />
        <path d="M302 209V303M302 256H437" className="stroke-ivory/50" strokeWidth="2" />
      </g>

      {/* Chapter 1: the grain base, a mound of rice with a little quinoa. */}
      <g className="ra-grain">
        <path
          d="M90 290C88 254 104 220 140 208C170 198 222 194 256 202C284 209 298 228 298 254V294Q298 302 288 302H106Q90 302 90 290Z"
          className="fill-forest-soft stroke-ivory/80"
          strokeWidth="1.25"
        />
        <g className="stroke-ivory/50" strokeWidth="1.7">
          {RICE.map((g, i) => (
            <path key={i} d="M-2.6 0H2.6" transform={`translate(${g.x} ${g.y}) rotate(${g.a})`} />
          ))}
        </g>
        <g className="fill-gold/70">
          {QUINOA.map((g, i) => (
            <circle key={i} cx={g.x} cy={g.y} r="1.3" />
          ))}
        </g>
      </g>

      {/* Chapter 2: the protein, sliced and grilled, fanned over the grain. */}
      <g className="ra-protein">
        {SLICES.map((s, i) => (
          <g key={i} transform={`translate(${s.x} ${s.y}) rotate(${s.r})`}>
            <path d={SLICE} className="fill-[#2b5649] stroke-ivory/90" strokeWidth="1.25" />
            <path d="M-26 6C-26-4-15-12 1-12C17-12 29-6 30 3" className="stroke-ivory/20" strokeWidth="1" />
            <path d="M-17-12L-9 11M-1-15L7 13M15-13L22 9" className="stroke-gold/80" strokeWidth="2" />
          </g>
        ))}
      </g>

      {/* Chapter 3: the vegetables. Broccoli behind, cucumber, cherry tomato halves and a herb sprig in front. */}
      <g className="ra-veg">
        {FLORETS.map((f, i) => (
          <g key={i} transform={`translate(${f.x} ${f.y}) scale(${f.s})`}>
            <path d="M-3 2L-2 18Q0 20 3 18L4 2M0 6L-8 0M1 8L9 1" className="fill-[#5d8270] stroke-ivory/80" strokeWidth="1.1" />
            <path d={CROWN} className="fill-[#46705d] stroke-ivory/85" strokeWidth="1.1" />
            <g className="fill-ivory/40">
              <circle cx="-9" cy="-4" r="0.9" />
              <circle cx="-5" cy="-12" r="0.9" />
              <circle cx="2" cy="-18" r="0.9" />
              <circle cx="8" cy="-12" r="0.9" />
              <circle cx="12" cy="-5" r="0.9" />
              <circle cx="0" cy="-6" r="0.9" />
            </g>
          </g>
        ))}
        {/* Cucumber slices. */}
        {[
          { x: 324, y: 278 },
          { x: 350, y: 288 },
          { x: 330, y: 296 },
        ].map((c, i) => (
          <g key={`c${i}`} transform={`translate(${c.x} ${c.y})`}>
            <ellipse rx="14" ry="10" className="fill-[#2f5c4e] stroke-ivory/85" strokeWidth="1.1" />
            <ellipse rx="10" ry="7" className="stroke-sage/60" strokeWidth="1" />
            <g className="fill-ivory/55">
              {[0, 60, 120, 180, 240, 300].map((a) => (
                <ellipse
                  key={a}
                  cx={(Math.cos((a * Math.PI) / 180) * 4.5).toFixed(2)}
                  cy={(Math.sin((a * Math.PI) / 180) * 3).toFixed(2)}
                  rx="1.3"
                  ry="0.7"
                  transform={`rotate(${a} ${(Math.cos((a * Math.PI) / 180) * 4.5).toFixed(2)} ${(Math.sin((a * Math.PI) / 180) * 3).toFixed(2)})`}
                />
              ))}
            </g>
          </g>
        ))}
        {/* Cherry tomatoes: a round body, a gold star of a calyx and a highlight. */}
        {[
          { x: 392, y: 278, r: 12 },
          { x: 419, y: 287, r: 11 },
          { x: 404, y: 296, r: 9 },
        ].map((c, i) => (
          <g key={`t${i}`} transform={`translate(${c.x} ${c.y})`}>
            <circle r={c.r} className="fill-[#284f44] stroke-ivory/85" strokeWidth="1.1" />
            <path d={`M${-c.r * 0.55} ${-c.r * 0.1}A${c.r * 0.6} ${c.r * 0.6} 0 0 1 ${-c.r * 0.1} ${-c.r * 0.55}`} className="stroke-ivory/40" strokeWidth="1" />
            <path d="M0-4L1.5-1L4.5-0.5L2 1.5L2.5 4.5L0 3L-2.5 4.5L-2 1.5L-4.5-0.5L-1.5-1Z" className="fill-gold/80" transform={`translate(${c.r * 0.25} ${-c.r * 0.3}) scale(0.8)`} />
          </g>
        ))}
        {/* A herb sprig on the grain. */}
        <g className="stroke-ivory/85" strokeWidth="1.1">
          <path d="M112 236C122 228 132 224 146 222" />
          <path d="M122 230C118 220 122 214 130 212C132 220 128 226 122 230Z" className="fill-[#3b6656]" />
          <path d="M132 226C134 216 142 212 150 214C148 222 142 226 132 226Z" className="fill-[#3b6656]" />
          <path d="M120 232C110 230 104 222 106 216C114 218 120 224 120 232Z" className="fill-[#3b6656]" />
        </g>
      </g>

      {/* Sauce: a thin gold drizzle over the protein and a few sesame seeds. */}
      <g className="ra-sauce">
        <path
          d="M112 254C124 246 134 266 150 258S174 248 188 262S214 254 228 266S256 258 270 270S290 268 298 272"
          className="stroke-gold"
          strokeWidth="2.2"
        />
        <g className="fill-ivory/80">
          <ellipse cx="160" cy="270" rx="1.8" ry="1" />
          <ellipse cx="204" cy="276" rx="1.8" ry="1" transform="rotate(20 204 276)" />
          <ellipse cx="242" cy="262" rx="1.8" ry="1" transform="rotate(-25 242 262)" />
          <ellipse cx="268" cy="284" rx="1.8" ry="1" />
          <ellipse cx="138" cy="250" rx="1.8" ry="1" transform="rotate(35 138 250)" />
        </g>
      </g>

      {/* The clear lid: a raised top on a short skirt, with a soft highlight. */}
      <g className="ra-lid">
        <path
          d="M70 276Q70 298 104 298L416 298Q450 298 450 276V290Q450 312 416 312L104 312Q70 312 70 290Z"
          className="fill-ivory/[0.08] stroke-ivory/80"
          strokeWidth="1.25"
        />
        <rect x="70" y="186" width="380" height="112" rx="34" ry="22" className="fill-ivory/[0.06] stroke-ivory/90" strokeWidth="1.5" />
        <rect x="84" y="194" width="352" height="96" rx="28" ry="17" className="stroke-ivory/25" strokeWidth="1" />
        <path d="M108 272L144 202M122 276L154 214" className="stroke-ivory/35" strokeWidth="1.5" />
        <path d="M402 198L424 212" className="stroke-gold/70" strokeWidth="1.5" />
      </g>

      {/* The packaging label on the front of the container: TQ monogram, name, a rule and the program tag. */}
      <g className="ra-label">
        <rect x="178" y="327" width="164" height="38" rx="6" className="fill-ivory stroke-gold" strokeWidth="1.25" />
        <circle cx="198" cy="346" r="11" className="stroke-gold" strokeWidth="1.25" />
        <text x="198" y="349.5" textAnchor="middle" className="fill-forest font-sans font-semibold" fontSize="9" letterSpacing="0.4">
          TQ
        </text>
        <text x="218" y="342" className="fill-forest font-sans" fontSize="9" fontWeight="600" letterSpacing="2.2">
          TAOMIQ
        </text>
        <path d="M218 349H326" className="stroke-forest/30" strokeWidth="1.25" />
        <path d="M218 356H238" className="stroke-gold" strokeWidth="2.5" />
        <path d="M244 356H268" className="stroke-forest/25" strokeWidth="1.25" />
      </g>
    </svg>
  );
}
