import { describe, expect, test } from "bun:test";
import {
  type Orientation,
  pixelToSensor,
  pixelToView,
  type QuarterTurns,
  toSensor,
  toView,
  viewMatrix,
  viewSize,
} from "./orientation";

const SIZE = { width: 160, height: 120 };
const ALL: Orientation[] = ([0, 1, 2, 3] as QuarterTurns[]).flatMap((turns) => [
  { turns, mirror: false },
  { turns, mirror: true },
]);

describe("orientation", () => {
  test("a quarter turn makes the image taller than wide", () => {
    expect(viewSize(SIZE, { turns: 1, mirror: false })).toEqual({ width: 120, height: 160 });
    expect(viewSize(SIZE, { turns: 2, mirror: true })).toEqual(SIZE);
  });

  test("clockwise: the top-left corner goes to the top-right", () => {
    expect(toView([0, 0], SIZE, { turns: 1, mirror: false })).toEqual([120, 0]);
    expect(toView([160, 0], SIZE, { turns: 1, mirror: false })).toEqual([120, 160]);
    expect(pixelToView(0, 0, SIZE, { turns: 1, mirror: false })).toEqual([119, 0]);
  });

  test("toSensor undoes toView in every orientation", () => {
    for (const o of ALL) {
      for (const p of [
        [0, 0],
        [12.25, 99.5],
        [160, 120],
        [80, 60],
      ] as [number, number][]) {
        const back = toSensor(toView(p, SIZE, o), SIZE, o);
        expect(back[0]).toBeCloseTo(p[0], 9);
        expect(back[1]).toBeCloseTo(p[1], 9);
      }
      for (const [x, y] of [
        [0, 0],
        [159, 119],
        [37, 40],
      ]) {
        const [vx, vy] = pixelToView(x, y, SIZE, o);
        expect(pixelToSensor(vx, vy, SIZE, o)).toEqual([x, y]);
      }
    }
  });

  test("the matrix maps points like toView", () => {
    for (const o of ALL) {
      const [a, b, c, d, e, f] = viewMatrix(SIZE, o);
      for (const [u, v] of [
        [0, 0],
        [12.5, 30],
        [160, 120],
      ]) {
        const want = toView([u, v], SIZE, o);
        expect(a * u + c * v + e).toBeCloseTo(want[0], 9);
        expect(b * u + d * v + f).toBeCloseTo(want[1], 9);
      }
    }
  });

  test("matches Rust's pixel order for a 3 × 2 image turned once", () => {
    // Rust: a b c / d e f → d a / e b / f c
    const size = { width: 3, height: 2 };
    const o: Orientation = { turns: 1, mirror: false };
    const out: string[] = new Array(6);
    "abcdef".split("").forEach((ch, i) => {
      const [x, y] = pixelToView(i % 3, Math.floor(i / 3), size, o);
      out[y * 2 + x] = ch;
    });
    expect(out.join("")).toBe("daebfc");
  });
});
