import { rawToApparentC } from "@/lib/thermal";
import type { ThermalFrame } from "@/lib/types";

/**
 * The reference box of the temperature check: a centred area, read with the camera's own
 * calibration and no material (the reading the correction is made for), averaged over 3 s.
 */

/** The box as fractions of the image: 20 % wide, 24 % high, centred (`.cm-ref-box`). */
export const REF_BOX = { left: 0.4, top: 0.38, width: 0.2, height: 0.24 } as const;
export const AVERAGE_MS = 3000;

export interface BoxReading {
  meanC: number;
  minC: number;
  maxC: number;
}

/** One frame's box: average, lowest and highest apparent temperature. */
export function boxReading(frame: ThermalFrame): BoxReading | null {
  const { width: w, height: h, pixels } = frame;
  if (w <= 0 || h <= 0 || pixels.length < w * h) return null;
  const x0 = Math.round(w * REF_BOX.left);
  const x1 = Math.max(x0 + 1, Math.round(w * (REF_BOX.left + REF_BOX.width)));
  const y0 = Math.round(h * REF_BOX.top);
  const y1 = Math.max(y0 + 1, Math.round(h * (REF_BOX.top + REF_BOX.height)));
  let sum = 0;
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const raw = pixels[y * w + x];
      sum += raw;
      if (raw < lo) lo = raw;
      if (raw > hi) hi = raw;
      n++;
    }
  }
  if (n === 0) return null;
  const c = (raw: number) => rawToApparentC(raw, frame.cal_offset, frame.cal_slope);
  return { meanC: c(sum / n), minC: c(lo), maxC: c(hi) };
}

export interface AveragedReading {
  /** The box's average over the last 3 s. */
  readC: number;
  /** How uneven the box is: its highest minus lowest reading, averaged the same way. */
  spreadC: number;
  samples: number;
}

/** Keeps the last 3 s of box readings. */
export function createBoxAverage(windowMs = AVERAGE_MS) {
  let samples: { t: number; r: BoxReading }[] = [];
  return {
    add(r: BoxReading, t: number): void {
      samples.push({ t, r });
      samples = samples.filter((s) => t - s.t <= windowMs);
    },
    clear(): void {
      samples = [];
    },
    get(): AveragedReading | null {
      if (samples.length === 0) return null;
      const n = samples.length;
      const mean = (f: (r: BoxReading) => number) =>
        samples.reduce((acc, s) => acc + f(s.r), 0) / n;
      return {
        readC: mean((r) => r.meanC),
        spreadC: mean((r) => r.maxC - r.minC),
        samples: n,
      };
    },
  };
}
