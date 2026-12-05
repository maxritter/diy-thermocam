import { describe, expect, test } from "bun:test";
import { activeBands, bandColorAt, newBand, removeBand, withMode } from "./bands";
import {
  CHANGE_COLORS,
  ChangesStore,
  changeColor,
  changeLut,
  DEAD_BAND_C,
  formatChange,
  pixelChange,
  shownSpan,
} from "./changes";
import {
  directionToView,
  geometryToView,
  orientationOf,
  renderOrientation,
  toSensor,
  turned,
} from "./orientation";
import { DEFAULT_PIPELINE, normalizePipeline } from "./pipeline";
import { generateDemoFrame } from "./thermal";
import type { DisplayPipeline, RadiometryParams } from "./types";
import { DEFAULT_WEBCAM, parseWebcam, sobelEdges } from "./webcam";

const SIZE = { width: 160, height: 120 };
const RAD: RadiometryParams = {
  cal_offset: -273.15,
  cal_slope: 0.01,
  emissivity: 1,
  reflected_temp_c: 22,
};

describe("Rotate", () => {
  test("older pipelines: Rotate 180° becomes two quarter turns", () => {
    const old = { ...DEFAULT_PIPELINE, rotate_180: true } as Omit<
      DisplayPipeline,
      "isotherm2" | "quarter_turns"
    >;
    const p = normalizePipeline(old);
    expect(p.quarter_turns).toBe(2);
    expect(p.rotate_180).toBe(false);
    expect(p.isotherm2.mode).toBe("off");
    expect(orientationOf({ rotate_180: true, quarter_turns: 1 })).toEqual({
      turns: 3,
      mirror: false,
    });
  });

  test("Turn left and Turn right step through 0, 90, 180 and 270", () => {
    expect(turned(0, -1)).toBe(3);
    expect(turned(3, 1)).toBe(0);
    expect(turned(1, 1)).toBe(2);
  });

  test("renders send Live's orientation in Rust's shape", () => {
    expect(
      renderOrientation({ ...DEFAULT_PIPELINE, quarter_turns: 3, flip_horizontal: true }),
    ).toEqual({ quarter_turns: 3, mirror: true });
  });

  test("a box on a turned image is the same pixels, drawn turned", () => {
    const box = { kind: "box" as const, x: 20, y: 80, w: 10, h: 30 };
    expect(geometryToView(box, SIZE, { turns: 1, mirror: false })).toEqual({
      kind: "box",
      x: 10,
      y: 20,
      w: 30,
      h: 10,
    });
    expect(geometryToView(box, SIZE, { turns: 2, mirror: false })).toEqual({
      kind: "box",
      x: 130,
      y: 10,
      w: 10,
      h: 30,
    });
    // A spot's pixel goes where that pixel is drawn.
    const spot = { kind: "spot" as const, x: 0, y: 0, kernel: 1, show_raw: false };
    expect(geometryToView(spot, SIZE, { turns: 1, mirror: false })).toMatchObject({ x: 119, y: 0 });
    expect(geometryToView(spot, SIZE, { turns: 0, mirror: true })).toMatchObject({ x: 159, y: 0 });
  });

  test("a pointer on the turned image lands on the sensor pixel drawn there", () => {
    // 270°: the sensor's top-right corner is drawn at the top-left.
    expect(toSensor([0, 0], SIZE, { turns: 3, mirror: false })).toEqual([160, 0]);
    expect(toSensor([0.5, 0.5], SIZE, { turns: 3, mirror: false })).toEqual([159.5, 0.5]);
  });

  test("resize cursors turn with the image", () => {
    // East on the sensor points down on a clockwise-turned image.
    expect(directionToView(1, 0, { turns: 1, mirror: false })).toEqual([-0, 1]);
    expect(directionToView(1, -1, { turns: 0, mirror: true })).toEqual([-1, -1]);
  });
});

describe("Highlight bands", () => {
  const two: DisplayPipeline = {
    ...DEFAULT_PIPELINE,
    isotherm: { mode: "above", low_c: 0, high_c: 30, color: [52, 211, 120] },
    isotherm2: { mode: "interval", low_c: 25, high_c: 35, color: [56, 189, 248] },
  };

  test("band 1 wins where both match; readings outside both keep the palette", () => {
    expect(bandColorAt(two, 32)).toEqual([52, 211, 120]);
    expect(bandColorAt(two, 27)).toEqual([56, 189, 248]);
    expect(bandColorAt(two, 20)).toBeNull();
    expect(bandColorAt(DEFAULT_PIPELINE, 99)).toBeNull();
  });

  test("Add a band fills band 1, then band 2 in another color; at most two", () => {
    const one = newBand(DEFAULT_PIPELINE, 10, 30);
    expect(one.isotherm.mode).toBe("above");
    expect(one.isotherm.high_c).toBe(25);
    expect(activeBands(one)).toHaveLength(1);
    const both = newBand(one, 10, 30);
    expect(both.isotherm2.mode).toBe("below");
    expect(both.isotherm2.low_c).toBe(13);
    expect(both.isotherm2.color).not.toEqual(both.isotherm.color);
    expect(activeBands(both).map((b) => b.index)).toEqual([1, 2]);
  });

  test("removing band 1 moves band 2 up; removing the last turns highlight off", () => {
    const left = removeBand(two, 1);
    expect(left.isotherm).toEqual(two.isotherm2);
    expect(left.isotherm2.mode).toBe("off");
    expect(activeBands(removeBand(left, 1))).toHaveLength(0);
  });

  test("Between keeps the threshold as one of its edges", () => {
    const b = withMode(two.isotherm, "interval", 10, 30);
    expect(b.mode).toBe("interval");
    expect(b.low_c).toBe(30);
    expect(b.high_c).toBeGreaterThan(30);
  });
});

describe("Changes", () => {
  test("grey inside the dead band, red warmer, blue colder, full at the span", () => {
    expect(changeColor(DEAD_BAND_C / 2, 4)).toEqual(CHANGE_COLORS.same);
    expect(changeColor(-DEAD_BAND_C / 2, 4)).toEqual(CHANGE_COLORS.same);
    expect(changeColor(4, 4)).toEqual(CHANGE_COLORS.warmer);
    expect(changeColor(-9, 4)).toEqual(CHANGE_COLORS.colder);
    const mid = changeColor(2, 4);
    expect(mid[0]).toBeGreaterThan(CHANGE_COLORS.same[0]);
    expect(mid[0]).toBeLessThan(CHANGE_COLORS.warmer[0]);
    const lut = changeLut(4);
    expect(Array.from(lut.slice(127 * 4, 127 * 4 + 3))).toEqual(CHANGE_COLORS.same);
    expect(Array.from(lut.slice(255 * 4, 255 * 4 + 3))).toEqual(CHANGE_COLORS.warmer);
    expect(Array.from(lut.slice(0, 3))).toEqual(CHANGE_COLORS.colder);
  });

  test("a change always carries its sign", () => {
    expect(formatChange(4.12, "celsius")).toBe("+4.1 °C");
    expect(formatChange(-1, "celsius")).toBe("−1.0 °C");
    expect(formatChange(0.01, "celsius")).toBe("±0.0 °C");
    expect(formatChange(1, "fahrenheit")).toBe("+1.8 °F");
  });

  test("pin, follow the largest change, and drop a reference that no longer fits", () => {
    const store = new ChangesStore();
    const frame = generateDemoFrame(1);
    store.pin(frame, 0);
    expect(store.get().show).toBe(true);
    const warmer = { ...frame, pixels: frame.pixels.map((v, i) => (i === 500 ? v + 300 : v)) };
    store.update(warmer, RAD);
    expect(shownSpan(store.get())).toBe(3);
    const ref = store.get().ref;
    if (!ref) throw new Error("pinned");
    expect(pixelChange(warmer, RAD, ref, 500 % 160, Math.floor(500 / 160))).toBeCloseTo(3, 5);
    store.setSpan(8);
    expect(shownSpan(store.get())).toBe(8);
    store.update(generateDemoFrame(1, 80, 60), RAD);
    expect(store.get().ref).toBeNull();
    expect(store.get().show).toBe(false);
  });
});

describe("Webcam", () => {
  test("settings keep a line-up per webcam within reach", () => {
    const s = parseWebcam({
      device_id: "cam-1",
      mode: "edges",
      strength: 2,
      align: { "cam-1": { dx: 0.9, dy: -0.1, scale: 9 }, bad: "x" },
    });
    expect(s.mode).toBe("edges");
    expect(s.strength).toBe(1);
    expect(s.align["cam-1"]).toEqual({ dx: 0.5, dy: -0.1, scale: 4 });
    expect(s.align.bad).toBeUndefined();
    expect(parseWebcam(null)).toEqual(DEFAULT_WEBCAM);
  });

  test("Edges: a sharp step becomes white outline; flat areas stay clear", () => {
    const w = 8;
    const h = 4;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = x < 4 ? 0 : 255;
        rgba.set([v, v, v, 255], (y * w + x) * 4);
      }
    sobelEdges(rgba, w, h, 1);
    const alpha = (x: number, y: number) => rgba[(y * w + x) * 4 + 3];
    expect(alpha(1, 1)).toBe(0);
    expect(alpha(3, 1)).toBe(255);
    expect(alpha(4, 1)).toBe(255);
    expect(alpha(6, 2)).toBe(0);
    expect(rgba[(1 * w + 3) * 4]).toBe(255);
  });
});
