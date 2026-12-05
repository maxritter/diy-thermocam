import { describe, expect, test } from "bun:test";
import { SessionSeries } from "@/lib/series";
import {
  markedSpan,
  markerKey,
  NO_MARKERS,
  placeMarker,
  plainNumber,
  signedNumber,
  spanDuration,
  statRows,
} from "./chartMarkers";

const KEYS = { step: 1000, bigStep: 10_000, min: 0, max: 60_000 };

describe("placing markers", () => {
  test("a click places A, the next B, then nothing until they are removed", () => {
    const one = placeMarker(NO_MARKERS, 22_000);
    expect(one).toEqual({ markers: { a: 22_000, b: null }, placed: "a" });
    expect(markedSpan(one.markers)).toBeNull();
    const two = placeMarker(one.markers, 12_000);
    expect(two.placed).toBe("b");
    // The span reads in time order whichever marker is left.
    expect(markedSpan(two.markers)).toEqual([12_000, 22_000]);
    expect(placeMarker(two.markers, 40_000)).toEqual({ markers: two.markers, placed: null });
  });
});

describe("moving a focused marker with the keyboard", () => {
  test("arrows move 1 s, Shift 10 s, Home and End jump to the ends, all clamped", () => {
    expect(markerKey(30_000, "ArrowRight", false, KEYS)).toBe(31_000);
    expect(markerKey(30_000, "ArrowUp", false, KEYS)).toBe(31_000);
    expect(markerKey(30_000, "ArrowLeft", false, KEYS)).toBe(29_000);
    expect(markerKey(30_000, "ArrowDown", true, KEYS)).toBe(20_000);
    expect(markerKey(30_000, "ArrowRight", true, KEYS)).toBe(40_000);
    expect(markerKey(55_000, "ArrowRight", true, KEYS)).toBe(60_000);
    expect(markerKey(500, "ArrowLeft", false, KEYS)).toBe(0);
    expect(markerKey(30_000, "Home", false, KEYS)).toBe(0);
    expect(markerKey(30_000, "End", false, KEYS)).toBe(60_000);
    expect(markerKey(30_000, "a", false, KEYS)).toBeNull();
  });
});

describe("numbers in the table", () => {
  test("a true minus, one decimal, a sign on changes", () => {
    expect(plainNumber(-3.14)).toBe("−3.1");
    expect(plainNumber(10.44)).toBe("10.4");
    expect(plainNumber(-0.01)).toBe("0.0");
    expect(signedNumber(0.3)).toBe("+0.3");
    expect(signedNumber(-0.24)).toBe("−0.2");
    expect(signedNumber(0.02)).toBe("0.0");
  });

  test("the stretch's length", () => {
    expect(spanDuration(30_000)).toBe("30 s");
    expect(spanDuration(125_000)).toBe("2 min 05 s");
    expect(spanDuration(3_840_000)).toBe("1 h 04 min");
  });
});

describe("statistics between the markers", () => {
  const lines = [
    { key: "hottest", label: "Hottest", color: "red" },
    { key: "box", label: "Box 1 max", color: "blue" },
  ];

  test("min, average, max, change and rate per minute in the person's unit", () => {
    const s = new SessionSeries();
    // Hottest climbs 0.1 °C a second (6 °C/min); Box 1 stays at −3 °C.
    for (let t = 0; t <= 60_000; t += 1000) s.append(t, { hottest: 10 + t / 10_000, box: -3 });
    const rows = statRows(lines, (k) => s.between(k, 20_000, 50_000), "celsius");
    expect(rows[0]).toMatchObject({
      label: "Hottest",
      min: "12.0 °C",
      avg: "13.5 °C",
      max: "15.0 °C",
      change: "+3.0 °C",
      rate: "+6.0",
    });
    expect(rows[1]).toMatchObject({ min: "−3.0 °C", change: "0.0 °C", rate: "0.0" });
    const f = statRows(lines, (k) => s.between(k, 20_000, 50_000), "fahrenheit");
    expect(f[0]).toMatchObject({ min: "53.6 °F", change: "+5.4 °F", rate: "+10.8" });
  });

  test("a marker that scrolled out of the last minute still counts its whole stretch", () => {
    const s = new SessionSeries();
    for (let t = 0; t <= 180_000; t += 500) s.append(t, { hottest: t / 1000, box: 0 });
    // The last minute starts at 120 s; A at 30 s is long gone from it.
    const rows = statRows(lines, (k) => s.between(k, 30_000, 150_000), "celsius");
    expect(rows[0].min).toBe("30.0 °C");
    expect(rows[0].max).toBe("150.0 °C");
  });

  test("without a time axis the rate reads –; lines without points are left out", () => {
    const rows = statRows(
      lines,
      (k) =>
        k === "hottest"
          ? [
              { t: 0, v: 1 },
              { t: 4, v: 3 },
            ]
          : [],
      "celsius",
      false,
    );
    expect(rows.map((r) => [r.key, r.rate])).toEqual([["hottest", "–"]]);
  });
});
