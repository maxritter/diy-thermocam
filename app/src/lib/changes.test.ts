import { describe, expect, test } from "bun:test";
import {
  autoSpan,
  changeField,
  changeNorm,
  fitsFrame,
  keepReference,
  referenceTemps,
  regionChange,
} from "./changes";
import { generateDemoFrame } from "./thermal";
import type { RadiometryParams, Roi, ThermalFrame } from "./types";

const RAD: RadiometryParams = {
  cal_offset: -273.15,
  cal_slope: 0.01,
  emissivity: 0.95,
  reflected_temp_c: 22,
};

function warmed(frame: ThermalFrame, by: number, x0: number, y0: number, x1: number, y1: number) {
  const pixels = frame.pixels.slice();
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) pixels[y * frame.width + x] += Math.round(by / 0.01);
  return { ...frame, pixels };
}

describe("changes since a reference", () => {
  test("the same frame shows no change", () => {
    const f = generateDemoFrame(1);
    const ref = keepReference(f, 0);
    const field = changeField(f, RAD, referenceTemps(ref, RAD), new Float32Array(f.pixels.length));
    expect(Math.max(...field.map(Math.abs))).toBeLessThan(1e-3);
    expect(fitsFrame(ref, f)).toBe(true);
  });

  test("a warmed patch shows up as a positive change, and its region's change too", () => {
    const f = generateDemoFrame(1);
    const ref = keepReference(f, 0);
    const now = warmed(f, 4, 100, 70, 120, 90);
    const field = changeField(
      now,
      RAD,
      referenceTemps(ref, RAD),
      new Float32Array(f.pixels.length),
    );
    expect(field[80 * 160 + 110]).toBeGreaterThan(3.5);
    expect(Math.abs(field[10 * 160 + 10])).toBeLessThan(1e-3);
    const roi: Roi = {
      id: "b",
      label: "Box 1",
      geometry: { kind: "box", x: 100, y: 70, w: 20, h: 20 },
      emissivity_override: null,
      reflected_temp_override_c: null,
      visible: true,
    };
    expect(regionChange(roi, now, RAD, ref)).toBeGreaterThan(3.5);
  });

  test("a recalibration between the two frames is not a change", () => {
    const f = generateDemoFrame(1);
    const ref = keepReference(f, 0);
    // The same scene with the calibration shifted by 2 K: raw values move, temperatures don't.
    const shift = Math.round(2 / 0.01);
    const now: ThermalFrame = {
      ...f,
      cal_offset: f.cal_offset - 2,
      pixels: f.pixels.map((p) => p + shift),
    };
    const rad = { ...RAD, cal_offset: now.cal_offset };
    const field = changeField(
      now,
      rad,
      referenceTemps(ref, RAD),
      new Float32Array(f.pixels.length),
    );
    expect(Math.max(...field.map(Math.abs))).toBeLessThan(0.02);
  });

  test("the scale rounds up to a calm step", () => {
    expect(autoSpan(new Float32Array([0.1, -0.2]))).toBe(0.5);
    expect(autoSpan(new Float32Array([3.9, -1]))).toBe(4);
    expect(autoSpan(new Float32Array([-12]))).toBe(15);
    expect(changeNorm(0, 4)).toBe(0.5);
    expect(changeNorm(4, 4)).toBe(1);
    expect(changeNorm(-8, 4)).toBe(0);
  });
});
