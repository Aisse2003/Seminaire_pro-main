import { useMemo } from "react";
import { LAYOUTS } from "../lib/format";
import type { Layout, MeetingRoom } from "../lib/types";

// Plan de salle dessiné à partir de la disposition et du nombre de places.
const W = 400;
const H = 300;
type Point = [number, number];
type Rect = [x: number, y: number, w: number, h: number];
interface Plan { seats: Point[]; rects: Rect[]; rounds: [number, number, number][]; r: number }

function buildPlan(layout: Layout, n: number): Plan {
  const seats: Point[] = [];
  const rects: Rect[] = [];
  const rounds: Plan["rounds"] = [];
  const cx = W / 2;
  const top = 52;
  const room = H - top - 18;

  if (layout === "THEATRE") {
    const cols = Math.max(2, Math.ceil(Math.sqrt(n * 1.7)));
    const rows = Math.ceil(n / cols);
    const g = Math.min(350 / (cols + 1), room / rows, 30);
    const y0 = top + (room - rows * g) / 2 + g / 2;
    for (let i = 0; i < n; i++) {
      const c = i % cols;
      seats.push([cx + (c - (cols - 1) / 2) * g + (c < cols / 2 ? -g / 2 : g / 2), y0 + Math.floor(i / cols) * g]);
    }
    return { seats, rects, rounds, r: g * 0.34 };
  }
  if (layout === "CLASSROOM") {
    const tables = Math.ceil(n / 2);
    const cols = Math.max(1, Math.ceil(Math.sqrt(tables * 0.95)));
    const rows = Math.ceil(tables / cols);
    const g = Math.min(360 / (cols * 2.7), room / (rows * 2), 26);
    const y0 = top + (room - rows * 2 * g) / 2;
    for (let i = 0; i < n; i++) {
      const t = Math.floor(i / 2);
      const x = cx + ((t % cols) - (cols - 1) / 2) * g * 2.7;
      const y = y0 + Math.floor(t / cols) * g * 2;
      if (i % 2 === 0) rects.push([x - g, y + g * 0.15, g * 2, g * 0.55]);
      seats.push([x + (i % 2 ? 0.5 : -0.5) * g, y + g * 1.2]);
    }
    return { seats, rects, rounds, r: g * 0.34 };
  }
  if (layout === "U_SHAPE") {
    const side = Math.max(1, Math.round(n * 0.33));
    const base = Math.max(1, n - side * 2);
    const g = Math.min((room - 8) / (side + 1.6), 350 / (base + 3), 28);
    const width = (base + 1) * g;
    const x0 = cx - width / 2;
    const y0 = top + (room - (side + 1.6) * g) / 2;
    const yb = y0 + side * g;
    rects.push([x0, y0, g * 0.7, side * g], [x0 + width - g * 0.7, y0, g * 0.7, side * g], [x0, yb - g * 0.1, width, g * 0.7]);
    for (let i = 0; i < side; i++) seats.push([x0 - g * 0.55, y0 + (i + 0.5) * g]);
    for (let i = 0; i < n - side * 2; i++) seats.push([x0 + (i + 1) * g, yb + g * 1.15]);
    for (let i = 0; i < side; i++) seats.push([x0 + width + g * 0.55, y0 + (side - i - 0.5) * g]);
    return { seats: seats.slice(0, n), rects, rounds, r: g * 0.34 };
  }
  if (layout === "BOARDROOM") {
    const ends = n >= 8 ? 2 : n > 2 ? 1 : 0;
    const side = Math.ceil((n - ends) / 2);
    const g = Math.min(310 / (side + 1), 30);
    const cy = top + room / 2;
    const w = side * g + g * 0.4;
    const h = Math.max(g * 2.6, 34);
    rects.push([cx - w / 2, cy - h / 2, w, h]);
    if (ends) seats.push([cx - w / 2 - g * 0.6, cy]);
    for (let i = 0; i < side; i++) seats.push([cx + (i - (side - 1) / 2) * g, cy - h / 2 - g * 0.6]);
    if (ends > 1) seats.push([cx + w / 2 + g * 0.6, cy]);
    for (let i = side - 1; i >= 0; i--) seats.push([cx + (i - (side - 1) / 2) * g, cy + h / 2 + g * 0.6]);
    return { seats: seats.slice(0, n), rects, rounds, r: g * 0.34 };
  }
  // Banquet : tables de 8. Cocktail : mange-debout de 5, en quinconce.
  const per = layout === "BANQUET" ? 8 : 5;
  const tables = Math.ceil(n / per);
  const cols = Math.ceil(Math.sqrt(tables * 1.5));
  const rows = Math.ceil(tables / cols);
  const cell = Math.min(360 / (cols + 0.5), room / rows, 96);
  const y0 = top + (room - rows * cell) / 2 + cell / 2;
  const ring = cell * (layout === "BANQUET" ? 0.36 : 0.3);
  for (let i = 0; i < n; i++) {
    const t = Math.floor(i / per);
    const row = Math.floor(t / cols);
    const shift = layout === "COCKTAIL" ? (row % 2 ? 0.25 : -0.25) : 0;
    const x = cx + ((t % cols) - (cols - 1) / 2 + shift) * cell;
    const y = y0 + row * cell;
    if (i % per === 0) rounds.push([x, y, cell * (layout === "BANQUET" ? 0.23 : 0.1)]);
    const a = ((i % per) / per) * Math.PI * 2 + (layout === "COCKTAIL" ? t * 1.3 : 0);
    seats.push([x + Math.cos(a) * ring, y + Math.sin(a) * ring]);
  }
  return { seats, rects, rounds, r: cell * 0.085 };
}

export function SeatPlan({ layout, seats, className = "" }: { layout: Layout; seats: number; className?: string }) {
  const n = Math.min(400, Math.max(1, Math.round(seats) || 1));
  const plan = useMemo(() => buildPlan(layout, n), [layout, n]);
  return (
    <svg className={`plan ${className}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Plan de salle, disposition ${LAYOUTS[layout]}, ${n} places`}>
      <rect className="plan-floor" x="4" y="4" width={W - 8} height={H - 8} />
      <rect className="plan-screen" x={W / 2 - 60} y="18" width="120" height="7" />
      {plan.rects.map(([x, y, w, h], i) => <rect key={i} className="plan-table" x={x} y={y} width={w} height={h} rx="2" />)}
      {plan.rounds.map(([x, y, r], i) => <circle key={i} className="plan-table" cx={x} cy={y} r={r} />)}
      {plan.seats.map(([x, y], i) => <circle key={i} className="plan-seat" r={plan.r} style={{ transform: `translate(${x}px, ${y}px)` }} />)}
    </svg>
  );
}

/** Plus grande capacité, toutes salles confondues (ou pour une disposition donnée). */
export function biggest(rooms: MeetingRoom[], layout?: Layout) {
  return rooms
    .flatMap((room) => room.layouts.map((l) => ({ room, layout: l.layoutType, capacity: l.maxCapacity })))
    .filter((x) => !layout || x.layout === layout)
    .sort((a, b) => b.capacity - a.capacity)[0];
}
