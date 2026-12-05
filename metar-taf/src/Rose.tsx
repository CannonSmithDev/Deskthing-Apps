import type { RunwayEnd, WindDirection } from "../shared/types.ts";

// EFIS-style wind rose: compass card, runways at their true headings,
// wind arrow coming in from the reported direction.

const C = 100; // centre; viewBox is 200 x 200
const R = 84; // compass ring radius

const polar = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return { x: C + r * Math.cos(a), y: C + r * Math.sin(a) };
};

interface Props {
  windDir: WindDirection;
  windSpd: number | null;
  windGust: number | null;
  runways: RunwayEnd[];
}

export default function Rose({ windDir, windSpd, windGust, runways }: Props) {
  // One strip per physical runway (pair of ends); best end first in the list.
  const best = runways[0]?.headwindKt !== null && runways[0]?.headwindKt !== undefined ? runways[0] : null;
  const drawn = new Set<string>();
  const strips: { a: RunwayEnd; b: RunwayEnd | undefined; isBest: boolean }[] = [];
  for (const e of runways) {
    if (drawn.has(e.id)) continue;
    const opposite = runways.find(
      // Opposite end: headings differ by 180° and the strip length matches.
      (o) => o !== e && !drawn.has(o.id) && Math.abs(((o.headingTrue - e.headingTrue + 360) % 360) - 180) < 1 && o.lengthFt === e.lengthFt,
    );
    drawn.add(e.id);
    if (opposite) drawn.add(opposite.id);
    strips.push({ a: e, b: opposite, isBest: !!best && (e === best || opposite === best) });
  }
  // Parallel runways share a heading; offset them sideways so both show.
  const offsets = new Map<number, number>();

  const ticks = [];
  for (let d = 0; d < 360; d += 10) {
    const major = d % 30 === 0;
    const p1 = polar(d, R);
    const p2 = polar(d, R - (major ? 7 : 4));
    ticks.push(<line key={d} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} className={major ? "tick major" : "tick"} />);
    if (major) {
      const lp = polar(d, R - 15);
      const label = d === 0 ? "N" : d === 90 ? "E" : d === 180 ? "S" : d === 270 ? "W" : String(d / 10);
      ticks.push(
        <text key={`l${d}`} x={lp.x} y={lp.y} className={d % 90 === 0 ? "card cardinal" : "card"} textAnchor="middle" dominantBaseline="central">
          {label}
        </text>,
      );
    }
  }

  const hasWind = typeof windDir === "number" && !!windSpd;
  const arrowTail = hasWind ? polar(windDir as number, R + 12) : null;
  const arrowHead = hasWind ? polar(windDir as number, 30) : null;

  return (
    <svg className="rose" viewBox="-6 -6 212 212" preserveAspectRatio="xMidYMid meet">
      <circle cx={C} cy={C} r={R} className="ring" />
      {ticks}

      {strips.map(({ a, b, isBest }) => {
        // Parallel runways: place them by their L/R designator. Facing along an
        // end's heading, "L" is to the left (heading - 90) and "R" to the right.
        // Unlettered duplicates fall back to alternating sides.
        const key = Math.round(a.headingTrue % 180);
        const n = offsets.get(key) ?? 0;
        offsets.set(key, n + 1);
        const suffix = a.id.slice(-1);
        const side = suffix === "L" ? -1 : suffix === "R" ? 1 : suffix === "C" ? 0 : n === 0 ? 0 : n % 2 ? 1 : -1;
        const shift = 12 * Math.abs(side);
        const perp = a.headingTrue + 90 * (side || 1);
        const len = Math.min(52, 26 + ((a.lengthFt ?? 5000) / 12000) * 30);
        // Stagger labels along the axis so "21L" / "21R" don't collide.
        const labelGap = 8 + (side > 0 ? 9 : 0);
        const off = polar(perp, shift);
        const dx = off.x - C;
        const dy = off.y - C;
        const p1 = polar(a.headingTrue + 180, len); // approach end of "a"
        const p2 = polar(a.headingTrue, len);
        const la = polar(a.headingTrue + 180, len + labelGap);
        const lb = polar(a.headingTrue, len + labelGap);
        const cls = isBest ? "rwy best" : "rwy";
        return (
          <g key={a.id} transform={`translate(${dx} ${dy})`}>
            <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} className={cls} />
            <text x={la.x} y={la.y} className={isBest && best === a ? "rwy-id best" : "rwy-id"} textAnchor="middle" dominantBaseline="central">
              {a.id}
            </text>
            {b ? (
              <text x={lb.x} y={lb.y} className={isBest && best === b ? "rwy-id best" : "rwy-id"} textAnchor="middle" dominantBaseline="central">
                {b.id}
              </text>
            ) : null}
          </g>
        );
      })}

      {hasWind && arrowTail && arrowHead ? (
        <g className="wind">
          <line x1={arrowTail.x} y1={arrowTail.y} x2={arrowHead.x} y2={arrowHead.y} />
          <polygon
            points={(() => {
              const tip = arrowHead;
              const l = polar((windDir as number) - 9, 42);
              const r = polar((windDir as number) + 9, 42);
              return `${tip.x},${tip.y} ${l.x},${l.y} ${r.x},${r.y}`;
            })()}
          />
        </g>
      ) : null}

      <circle cx={C} cy={C} r={23} className="hub" />
      <text x={C} y={C - 6} className="rose-wind" textAnchor="middle" dominantBaseline="central">
        {windSpd === null
          ? "---"
          : windSpd === 0
            ? "CALM"
            : `${windDir === "VRB" ? "VRB" : String(windDir ?? "---").padStart(3, "0")}°`}
      </text>
      <text x={C} y={C + 10} className="rose-speed" textAnchor="middle" dominantBaseline="central">
        {windSpd ? `${String(windSpd).padStart(2, "0")}${windGust ? `G${windGust}` : ""}KT` : ""}
      </text>
    </svg>
  );
}
