/**
 * Temperature correction: the camera checked against references of known temperature.
 * `corrected = gain × reading + offset_c`, applied to the camera's apparent temperature before
 * any material. That is the same as a new calibration line, so applying it to `cal_offset` and
 * `cal_slope` corrects every reading, range, highlight and export exactly once. Twin of Rust's
 * `radiometry::TempCorrection`.
 */

export interface TempCorrection {
  offset_c: number;
  gain: number;
}

/** One reference: what Studio read (apparent, no material) and what it really was. */
export interface ReferencePoint {
  readC: number;
  actualC: number;
}

/** The correction kept for a camera, with how it was found. */
export interface StoredCorrection extends TempCorrection {
  points: ReferencePoint[];
  /** Milliseconds since 1970 when it was checked. */
  at: number;
}

export const NO_CORRECTION: TempCorrection = { offset_c: 0, gain: 1 };

/** Two references must be at least this far apart to correct the slope. */
export const MIN_SPAN_C = 20;
/** A typed value further than this from the reading is almost certainly a typo or a wrong aim. */
export const MAX_ERROR_C = 30;
/** A reference area that varies more than this is not an even surface. */
export const MAX_SPREAD_C = 2;

export function isIdentity(c: TempCorrection | null | undefined): boolean {
  return !c || (Math.abs(c.offset_c) < 1e-6 && Math.abs(c.gain - 1) < 1e-6);
}

/** The corrected calibration. */
export function applyCorrection(
  cal: { cal_offset: number; cal_slope: number },
  c: TempCorrection | null | undefined,
): { cal_offset: number; cal_slope: number } {
  if (!c || isIdentity(c)) return { cal_offset: cal.cal_offset, cal_slope: cal.cal_slope };
  const gain = Number.isFinite(c.gain) && c.gain > 0 ? c.gain : 1;
  const offset = Number.isFinite(c.offset_c) ? c.offset_c : 0;
  return { cal_offset: cal.cal_offset * gain + offset, cal_slope: cal.cal_slope * gain };
}

export function correctedC(readC: number, c: TempCorrection): number {
  return c.gain * readC + c.offset_c;
}

/** One reference shifts every reading; two also correct the slope. */
export function correctionFrom(points: readonly ReferencePoint[]): TempCorrection {
  if (points.length === 0) return NO_CORRECTION;
  if (points.length === 1) return { offset_c: points[0].actualC - points[0].readC, gain: 1 };
  const [a, b] = points;
  const gain = (b.actualC - a.actualC) / (b.readC - a.readC);
  return { offset_c: a.actualC - gain * a.readC, gain };
}

export type ReferenceProblem =
  | { kind: "spread"; spreadC: number }
  | { kind: "far"; errorC: number }
  | { kind: "close"; spanC: number }
  | { kind: "slope"; gain: number };

/**
 * Why a reference can't be used, or null. `spreadC` is the reference area's highest minus
 * lowest reading; `previous` is the first reference when this is the second.
 */
export function referenceProblem(
  point: ReferencePoint,
  spreadC: number,
  previous: ReferencePoint | null,
): ReferenceProblem | null {
  if (spreadC > MAX_SPREAD_C) return { kind: "spread", spreadC };
  const errorC = point.actualC - point.readC;
  if (Math.abs(errorC) > MAX_ERROR_C) return { kind: "far", errorC };
  if (previous) {
    const spanC = Math.abs(point.actualC - previous.actualC);
    if (spanC < MIN_SPAN_C) return { kind: "close", spanC };
    const { gain } = correctionFrom([previous, point]);
    // A real Lepton is within a few percent; a slope far off means one reference was wrong.
    if (!(gain > 0.8 && gain < 1.25)) return { kind: "slope", gain };
  }
  return null;
}

/** The sentence a refused reference shows. */
export function problemText(p: ReferenceProblem, fmtDelta: (c: number) => string): string {
  switch (p.kind) {
    case "spread":
      return `The box isn't even: its readings differ by ${fmtDelta(p.spreadC)}. Aim at a flat, even surface that fills the box.`;
    case "far":
      return `That's ${fmtDelta(Math.abs(p.errorC))} away from what Studio reads. Check the typed value and that the reference fills the box.`;
    case "close":
      return `The two references are only ${fmtDelta(p.spanC)} apart. Use one at least ${fmtDelta(MIN_SPAN_C)} warmer or colder, or skip it.`;
    case "slope":
      return "These two references don't agree with each other. Check both values, or use one reference.";
  }
}

// ---------- Kept per camera and measuring range ----------

/** The camera's two measuring ranges: high gain (−10 to 140 °C) and low gain (−10 to 450 °C). */
export type MeasuringRange = "narrow" | "wide";

export const RANGE_LIMITS_C: Record<MeasuringRange, [number, number]> = {
  narrow: [-10, 140],
  wide: [-10, 450],
};

/** The range a frame was taken in, from its (uncorrected) slope: 0.01 K or 0.1 K per count. */
export function rangeOfSlope(calSlope: number): MeasuringRange {
  return calSlope > 0.05 ? "wide" : "narrow";
}

/** A correction as settings keep it: on or off, with the references it came from. */
export interface SavedCorrection extends StoredCorrection {
  on: boolean;
}

export type SavedCorrections = Record<string, SavedCorrection>;

export function correctionKey(cameraId: string, range: MeasuringRange): string {
  return `${cameraId}|${range}`;
}

/** The correction Live applies for this camera and range, or null (none, or switched off). */
export function activeCorrection(
  saved: SavedCorrections,
  cameraId: string | null,
  range: MeasuringRange,
): SavedCorrection | null {
  if (!cameraId) return null;
  const c = saved[correctionKey(cameraId, range)];
  return c?.on && !isIdentity(c) ? c : null;
}

/** Just the line, as Rust takes it. */
export function plainCorrection(c: TempCorrection | null | undefined): TempCorrection | null {
  return c && !isIdentity(c) ? { offset_c: c.offset_c, gain: c.gain } : null;
}

function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Settings' `corrections`, keeping only well-formed entries. */
export function parseCorrections(value: unknown): SavedCorrections {
  const out: SavedCorrections = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const v = raw as Record<string, unknown>;
    if (!finite(v.offset_c) || !finite(v.gain) || v.gain <= 0) continue;
    const points = Array.isArray(v.points)
      ? v.points
          .filter(
            (p): p is ReferencePoint =>
              !!p && typeof p === "object" && finite(p.readC) && finite(p.actualC),
          )
          .map((p) => ({ readC: p.readC, actualC: p.actualC }))
      : [];
    out[key] = {
      offset_c: v.offset_c,
      gain: v.gain,
      points,
      at: finite(v.at) ? v.at : 0,
      on: typeof v.on === "boolean" ? v.on : true,
    };
  }
  return out;
}

/** "read 1.2–2.7 °C high", "read 0.4 °C low", "read 0.5 °C low to 1.2 °C high". */
export function offWords(
  points: readonly ReferencePoint[],
  fmtDelta: (c: number) => string,
  fmtNumber: (c: number) => string,
): string {
  const errs = points.map((p) => p.readC - p.actualC);
  if (errs.length === 0 || errs.every((e) => Math.abs(e) < 0.05)) return "read right";
  const lo = Math.min(...errs);
  const hi = Math.max(...errs);
  const side = (e: number) => (e > 0 ? "high" : "low");
  if (errs.length === 1 || Math.abs(hi - lo) < 0.05) {
    return `read ${fmtDelta(Math.abs(hi))} ${side(hi)}`;
  }
  if (lo > 0) return `read ${fmtNumber(lo)}–${fmtDelta(hi)} high`;
  if (hi < 0) return `read ${fmtNumber(Math.abs(hi))}–${fmtDelta(Math.abs(lo))} low`;
  return `read ${fmtDelta(Math.abs(lo))} low to ${fmtDelta(hi)} high`;
}

/** "reads 2.7 °C high", "reads 0.4 °C low", "reads right". */
export function errorWords(point: ReferencePoint, fmtDelta: (c: number) => string): string {
  const err = point.readC - point.actualC;
  if (Math.abs(err) < 0.05) return "reads right";
  return `reads ${fmtDelta(Math.abs(err))} ${err > 0 ? "high" : "low"}`;
}
