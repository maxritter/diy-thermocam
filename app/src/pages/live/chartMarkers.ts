import { type SeriesSample, spanStats } from "@/lib/series";
import { fromCelsius, unitSymbol } from "@/lib/thermal";
import type { TempUnit } from "@/lib/types";

/**
 * Markers A and B on a chart (`live.html#chart-markers`): a click places A, then B; each keeps
 * its time while the chart scrolls, and the table below reads the stretch between them.
 */

export interface Markers {
  a: number | null;
  b: number | null;
}

export const NO_MARKERS: Markers = { a: null, b: null };

export type MarkerId = "a" | "b";

/** A click on the chart: A first, then B; with both placed, nothing changes. */
export function placeMarker(m: Markers, t: number): { markers: Markers; placed: MarkerId | null } {
  if (m.a === null) return { markers: { ...m, a: t }, placed: "a" };
  if (m.b === null) return { markers: { ...m, b: t }, placed: "b" };
  return { markers: m, placed: null };
}

/** The stretch between both markers, in order, or null while one is missing. */
export function markedSpan(m: Markers): [number, number] | null {
  if (m.a === null || m.b === null) return null;
  return m.a <= m.b ? [m.a, m.b] : [m.b, m.a];
}

export interface MarkerKeys {
  /** One arrow press (1 s); Shift moves `bigStep` (10 s). */
  step: number;
  bigStep: number;
  min: number;
  max: number;
}

/**
 * Where a focused marker goes on a key: arrows move it a step (Shift ten), Home and End jump to
 * the chart's ends. Null for keys a marker does not use.
 */
export function markerKey(
  t: number,
  key: string,
  shift: boolean,
  { step, bigStep, min, max }: MarkerKeys,
): number | null {
  const d = shift ? bigStep : step;
  let next: number;
  if (key === "ArrowLeft" || key === "ArrowDown") next = t - d;
  else if (key === "ArrowRight" || key === "ArrowUp") next = t + d;
  else if (key === "Home") next = min;
  else if (key === "End") next = max;
  else return null;
  return Math.max(min, Math.min(max, next));
}

const MINUS = "−";

/** One decimal with a true minus: "−3.1", "10.4". */
export function plainNumber(v: number): string {
  const s = v.toFixed(1);
  return s.startsWith("-") ? (s === "-0.0" ? "0.0" : MINUS + s.slice(1)) : s;
}

/** A change with its sign: "+0.3", "−0.2", "0.0". */
export function signedNumber(v: number): string {
  const s = plainNumber(v);
  return s === "0.0" || s.startsWith(MINUS) ? s : `+${s}`;
}

/** "30 s", "2 min 05 s", "1 h 04 min". */
export function spanDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, "0")} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

export interface StatLine {
  key: string;
  label: string;
  color: string;
}

export interface StatRow extends StatLine {
  min: string;
  avg: string;
  max: string;
  change: string;
  rate: string;
}

/**
 * The table under the chart: each line's min, average, max, change and change per minute
 * between `lo` and `hi`, in the person's unit. Without a time axis (`timed` false) the rate
 * reads "–". Lines with no points between the markers are left out.
 */
export function statRows(
  lines: readonly StatLine[],
  pointsOf: (key: string) => readonly SeriesSample[],
  unit: TempUnit,
  timed = true,
): StatRow[] {
  const sym = unitSymbol(unit);
  const scale = unit === "fahrenheit" ? 9 / 5 : 1;
  const rows: StatRow[] = [];
  for (const l of lines) {
    const s = spanStats(pointsOf(l.key));
    if (!s) continue;
    rows.push({
      ...l,
      min: `${plainNumber(fromCelsius(s.min, unit))} ${sym}`,
      avg: `${plainNumber(fromCelsius(s.avg, unit))} ${sym}`,
      max: `${plainNumber(fromCelsius(s.max, unit))} ${sym}`,
      change: `${signedNumber(s.change * scale)} ${sym}`,
      rate: timed ? signedNumber(s.ratePerMin * scale) : "–",
    });
  }
  return rows;
}

/** "14:02:22": a wall-clock time. */
export function wallClock(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}
