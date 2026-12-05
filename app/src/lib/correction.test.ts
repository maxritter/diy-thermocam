import { describe, expect, test } from "bun:test";
import {
  activeCorrection,
  applyCorrection,
  correctedC,
  correctionFrom,
  correctionKey,
  errorWords,
  isIdentity,
  offWords,
  parseCorrections,
  plainCorrection,
  rangeOfSlope,
  referenceProblem,
  type SavedCorrection,
  type SavedCorrections,
} from "./correction";
import { rawToObjectC } from "./thermal";

const fmt = (c: number) => `${c.toFixed(1)} °C`;

describe("temperature correction", () => {
  test("one reference shifts every reading", () => {
    const c = correctionFrom([{ readC: 156.7, actualC: 154 }]);
    expect(c.gain).toBe(1);
    expect(c.offset_c).toBeCloseTo(-2.7, 9);
    expect(correctedC(20, c)).toBeCloseTo(17.3, 9);
  });

  test("two references correct the slope and pass through both", () => {
    const pts = [
      { readC: 156.7, actualC: 154 },
      { readC: 1.2, actualC: 0 },
    ];
    const c = correctionFrom(pts);
    for (const p of pts) expect(correctedC(p.readC, c)).toBeCloseTo(p.actualC, 9);
  });

  test("applied to the calibration, a raw value reads the corrected temperature", () => {
    const cal = { cal_offset: -273.15, cal_slope: 0.01 };
    const c = correctionFrom([
      { readC: 156.7, actualC: 154 },
      { readC: 1.2, actualC: 0 },
    ]);
    const corrected = applyCorrection(cal, c);
    const raw = (156.7 + 273.15) / 0.01;
    const rad = { ...corrected, emissivity: 1, reflected_temp_c: 22 };
    expect(rawToObjectC(raw, rad)).toBeCloseTo(154, 6);
  });

  test("no correction leaves the calibration alone", () => {
    const cal = { cal_offset: -273.15, cal_slope: 0.01 };
    expect(applyCorrection(cal, null)).toEqual(cal);
    expect(isIdentity({ offset_c: 0, gain: 1 })).toBe(true);
    expect(applyCorrection(cal, { offset_c: Number.NaN, gain: -2 })).toEqual(cal);
  });

  test("references that can't be right are refused with a reason", () => {
    expect(referenceProblem({ readC: 50, actualC: 49 }, 3.1, null)?.kind).toBe("spread");
    expect(referenceProblem({ readC: 50, actualC: 5 }, 0.4, null)?.kind).toBe("far");
    const first = { readC: 20.5, actualC: 20 };
    expect(referenceProblem({ readC: 30.4, actualC: 30 }, 0.3, first)?.kind).toBe("close");
    expect(referenceProblem({ readC: 100.2, actualC: 75 }, 0.3, first)?.kind).toBe("slope");
    expect(referenceProblem({ readC: 101.1, actualC: 100 }, 0.3, first)).toBeNull();
  });

  test("errors read as words", () => {
    expect(errorWords({ readC: 156.7, actualC: 154 }, fmt)).toBe("reads 2.7 °C high");
    expect(errorWords({ readC: -0.4, actualC: 0 }, fmt)).toBe("reads 0.4 °C low");
    expect(errorWords({ readC: 0.02, actualC: 0 }, fmt)).toBe("reads right");
  });
});

describe("kept per camera and measuring range", () => {
  const saved = (offset_c: number, on = true): SavedCorrection => ({
    offset_c,
    gain: 1,
    points: [{ readC: 20 - offset_c, actualC: 20 }],
    at: 1_764_943_200_000,
    on,
  });

  test("the range comes from the camera's slope", () => {
    expect(rangeOfSlope(0.01)).toBe("narrow");
    expect(rangeOfSlope(0.1)).toBe("wide");
  });

  test("each camera and range has its own; off keeps it without applying it", () => {
    const all: SavedCorrections = {
      [correctionKey("abc", "narrow")]: saved(-1.2),
      [correctionKey("abc", "wide")]: saved(-2.7),
      [correctionKey("def", "narrow")]: saved(0.5, false),
    };
    expect(activeCorrection(all, "abc", "narrow")?.offset_c).toBe(-1.2);
    expect(activeCorrection(all, "abc", "wide")?.offset_c).toBe(-2.7);
    expect(activeCorrection(all, "def", "narrow")).toBeNull();
    expect(activeCorrection(all, "def", "wide")).toBeNull();
    expect(activeCorrection(all, null, "narrow")).toBeNull();
  });

  test("settings keep well-formed corrections only", () => {
    const parsed = parseCorrections({
      "abc|narrow": { ...saved(-1.2), extra: 1 },
      "abc|wide": { offset_c: "x", gain: 1 },
      "def|wide": { offset_c: 1, gain: 0 },
      "ghi|narrow": { offset_c: 1, gain: 1, points: [{ readC: 1, actualC: "2" }] },
    });
    expect(parsed).toEqual({
      "abc|narrow": saved(-1.2),
      "ghi|narrow": { offset_c: 1, gain: 1, points: [], at: 0, on: true },
    });
    expect(parseCorrections(null)).toEqual({});
    expect(parseCorrections([1])).toEqual({});
  });

  test("Rust gets the line only", () => {
    expect(plainCorrection(saved(-1.2))).toEqual({ offset_c: -1.2, gain: 1 });
    expect(plainCorrection({ offset_c: 0, gain: 1 })).toBeNull();
    expect(plainCorrection(null)).toBeNull();
  });

  test("the card says how far off the camera read", () => {
    const n = (c: number) => c.toFixed(1);
    const two = [
      { readC: 156.7, actualC: 154 },
      { readC: 1.2, actualC: 0 },
    ];
    expect(offWords(two, fmt, n)).toBe("read 1.2–2.7 °C high");
    expect(offWords([{ readC: 99.6, actualC: 100 }], fmt, n)).toBe("read 0.4 °C low");
    expect(
      offWords(
        [
          { readC: -0.5, actualC: 0 },
          { readC: 101.2, actualC: 100 },
        ],
        fmt,
        n,
      ),
    ).toBe("read 0.5 °C low to 1.2 °C high");
    expect(offWords([{ readC: 0.01, actualC: 0 }], fmt, n)).toBe("read right");
  });
});
