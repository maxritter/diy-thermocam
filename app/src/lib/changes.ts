import { rowValue } from "./regions";
import { evaluateRoi, rawToObjectC, unitSymbol } from "./thermal";
import type { RadiometryParams, Roi, TempUnit, ThermalFrame } from "./types";

/**
 * Changes since a reference (`live.html#changes`): one frame kept as it was, and every new
 * frame compared with it pixel by pixel. Both are read with the same material, each with its
 * own calibration, so a recalibration in between does not show up as a change.
 */

export interface Reference {
  pixels: Uint16Array;
  width: number;
  height: number;
  cal_offset: number;
  cal_slope: number;
  /** When it was kept (ms since 1970). */
  at: number;
}

/** Changes smaller than this stay grey: the sensor's own noise is about 0.05 °C. */
export const DEAD_BAND_C = 0.15;

export function keepReference(frame: ThermalFrame, at: number = Date.now()): Reference {
  return {
    pixels: frame.pixels.slice(),
    width: frame.width,
    height: frame.height,
    cal_offset: frame.cal_offset,
    cal_slope: frame.cal_slope,
    at,
  };
}

export function fitsFrame(ref: Reference | null, frame: ThermalFrame | null): boolean {
  return !!ref && !!frame && ref.width === frame.width && ref.height === frame.height;
}

function refRad(ref: Reference, rad: RadiometryParams): RadiometryParams {
  return { ...rad, cal_offset: ref.cal_offset, cal_slope: ref.cal_slope };
}

/** The reference's temperatures once for a material (cache them while the material holds). */
export function referenceTemps(ref: Reference, rad: RadiometryParams): Float32Array {
  const r = refRad(ref, rad);
  const out = new Float32Array(ref.pixels.length);
  for (let i = 0; i < out.length; i++) out[i] = rawToObjectC(ref.pixels[i], r);
  return out;
}

/** Each pixel's change in °C into `out` (warmer is positive). */
export function changeField(
  frame: ThermalFrame,
  rad: RadiometryParams,
  refTemps: Float32Array,
  out: Float32Array,
): Float32Array {
  const n = Math.min(frame.pixels.length, refTemps.length, out.length);
  for (let i = 0; i < n; i++) out[i] = rawToObjectC(frame.pixels[i], rad) - refTemps[i];
  return out;
}

/** The scale that shows the largest change, rounded up to a calm step (at least ±0.5 °C). */
export function autoSpan(field: Float32Array): number {
  let m = 0;
  for (const v of field) {
    const a = Math.abs(v);
    if (Number.isFinite(a) && a > m) m = a;
  }
  const steps = [0.5, 1, 2, 3, 4, 5, 8, 10, 15, 20, 30, 50, 75, 100, 150, 200];
  return steps.find((s) => s >= m) ?? Math.ceil(m / 50) * 50;
}

/** A change mapped to 0…1 for the color scale: 0.5 is unchanged, 0 is −span, 1 is +span. */
export function changeNorm(deltaC: number, spanC: number): number {
  if (!Number.isFinite(deltaC) || spanC <= 0) return 0.5;
  return Math.max(0, Math.min(1, 0.5 + deltaC / (2 * spanC)));
}

/** How a region's row value changed since the reference, or null if it can't be read. */
export function regionChange(
  roi: Roi,
  frame: ThermalFrame,
  rad: RadiometryParams,
  ref: Reference,
): number | null {
  if (ref.width !== frame.width || ref.height !== frame.height) return null;
  const now = rowValue(
    roi.geometry.kind,
    evaluateRoi(roi, frame.pixels, frame.width, frame.height, rad),
  );
  const then = rowValue(
    roi.geometry.kind,
    evaluateRoi(roi, ref.pixels, ref.width, ref.height, refRad(ref, rad)),
  );
  return now === null || then === null ? null : now - then;
}

/** One pixel's change since the reference, or null if the reference doesn't fit the frame. */
export function pixelChange(
  frame: ThermalFrame,
  rad: RadiometryParams,
  ref: Reference,
  x: number,
  y: number,
): number | null {
  if (!fitsFrame(ref, frame) || x < 0 || y < 0 || x >= frame.width || y >= frame.height)
    return null;
  const i = y * frame.width + x;
  return rawToObjectC(frame.pixels[i], rad) - rawToObjectC(ref.pixels[i], refRad(ref, rad));
}

/** "+4.1 °C" or "−1.0 °C": a change always carries its sign. */
export function formatChange(deltaC: number, unit: TempUnit, decimals = 1): string {
  const scaled = unit === "fahrenheit" ? (deltaC * 9) / 5 : deltaC;
  const shown = Number(scaled.toFixed(decimals));
  const sign = shown > 0 ? "+" : shown < 0 ? "−" : "±";
  return `${sign}${Math.abs(shown).toFixed(decimals)} ${unitSymbol(unit)}`;
}

/** Colder, unchanged and warmer on the change map (live.html#changes). */
export const CHANGE_COLORS = {
  colder: [56, 132, 255] as [number, number, number],
  same: [48, 48, 50] as [number, number, number],
  warmer: [255, 92, 56] as [number, number, number],
};

/** A change's color: grey inside the dead band, then towards red (warmer) or blue (colder). */
export function changeColor(deltaC: number, spanC: number): [number, number, number] {
  const a = Math.abs(deltaC);
  if (!Number.isFinite(deltaC) || a < DEAD_BAND_C || spanC <= 0) return CHANGE_COLORS.same;
  const t = Math.min(1, (a - DEAD_BAND_C) / Math.max(1e-6, spanC - DEAD_BAND_C));
  const end = deltaC > 0 ? CHANGE_COLORS.warmer : CHANGE_COLORS.colder;
  const g = CHANGE_COLORS.same;
  return [
    Math.round(g[0] + (end[0] - g[0]) * t),
    Math.round(g[1] + (end[1] - g[1]) * t),
    Math.round(g[2] + (end[2] - g[2]) * t),
  ];
}

/** The change map's 256-entry RGBA table for `changeNorm` values at this span. */
export function changeLut(spanC: number): Uint8Array {
  const out = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const [r, g, b] = changeColor((i / 255 - 0.5) * 2 * spanC, spanC);
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** The change scale's CSS gradient, colder at the bottom. */
export function changeGradientCss(spanC: number): string {
  const stops: string[] = [];
  for (let i = 0; i <= 16; i++) {
    const [r, g, b] = changeColor((i / 16 - 0.5) * 2 * spanC, spanC);
    stops.push(`rgb(${r} ${g} ${b}) ${((i / 16) * 100).toFixed(2)}%`);
  }
  return `linear-gradient(to top, ${stops.join(", ")})`;
}

export interface ChangesState {
  ref: Reference | null;
  /** The image shows the change map. */
  show: boolean;
  /** The scale the person typed, or null to follow the largest change. */
  fixedSpanC: number | null;
  /** The scale that shows the largest change now. */
  autoSpanC: number;
}

/** The ± scale the change map uses now. */
export function shownSpan(s: ChangesState): number {
  return s.fixedSpanC ?? s.autoSpanC;
}

/**
 * Live's reference and how its changes are shown. The image, the scale, the region labels and
 * the side panel read it; new frames keep the automatic scale current and drop a reference that
 * no longer fits.
 */
export class ChangesStore {
  private state: ChangesState = { ref: null, show: false, fixedSpanC: null, autoSpanC: 1 };
  private listeners = new Set<() => void>();
  private cache: { ref: Reference; key: string; temps: Float32Array } | null = null;
  private field = new Float32Array(0);

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  get = (): ChangesState => this.state;

  private set(patch: Partial<ChangesState>): void {
    this.state = { ...this.state, ...patch };
    for (const cb of this.listeners) cb();
  }

  pin(frame: ThermalFrame, at: number = Date.now()): void {
    this.set({ ref: keepReference(frame, at), show: true, autoSpanC: 0.5 });
  }

  unpin(): void {
    if (this.state.ref) this.set({ ref: null, show: false });
  }

  setShow(show: boolean): void {
    if (this.state.ref && show !== this.state.show) this.set({ show });
  }

  setSpan(spanC: number | null): void {
    this.set({ fixedSpanC: spanC === null ? null : Math.max(0.1, Math.min(500, spanC)) });
  }

  /** The reference's temperatures with this material, kept while the material holds. */
  temps(rad: RadiometryParams): Float32Array | null {
    const ref = this.state.ref;
    if (!ref) return null;
    const m = rad.sensor_material;
    const key = `${rad.emissivity}|${rad.reflected_temp_c}|${m ? `${m.emissivity}|${m.reflected_c}` : ""}`;
    if (this.cache?.ref !== ref || this.cache.key !== key) {
      this.cache = { ref, key, temps: referenceTemps(ref, rad) };
    }
    return this.cache.temps;
  }

  /** A new frame: drop a reference that no longer fits, and follow the largest change. */
  update(frame: ThermalFrame | null, rad: RadiometryParams): void {
    const ref = this.state.ref;
    if (!ref || !frame) return;
    if (!fitsFrame(ref, frame)) {
      this.set({ ref: null, show: false });
      return;
    }
    const temps = this.temps(rad);
    if (!temps) return;
    if (this.field.length !== temps.length) this.field = new Float32Array(temps.length);
    const span = autoSpan(changeField(frame, rad, temps, this.field));
    if (span !== this.state.autoSpanC) this.set({ autoSpanC: span });
  }
}
