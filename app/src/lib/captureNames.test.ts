import { describe, expect, test } from "bun:test";
import {
  captureStamp,
  cleanCaptureName,
  MAX_NAME_CHARS,
  nextCaptureStem,
  nextNumberedStem,
} from "./captureNames";

describe("capture names (twin of Rust)", () => {
  test("names are cleaned like Rust does", () => {
    expect(cleanCaptureName("  Kitchen  ")).toBe("Kitchen");
    expect(cleanCaptureName("Panel 3/4: east")).toBe("Panel 3 4 east");
    expect(cleanCaptureName('a\\b*c?d"e<f>g|h')).toBe("a b c d e f g h");
    expect(cleanCaptureName("..hidden..")).toBe("hidden");
    expect(cleanCaptureName("tab\there")).toBe("tab here");
    expect(cleanCaptureName("   ")).toBe("");
    expect(cleanCaptureName("CON")).toBe("CON capture");
    expect(cleanCaptureName("com1")).toBe("com1 capture");
    expect(cleanCaptureName("Küche Süd")).toBe("Küche Süd");
    expect(Array.from(cleanCaptureName("x".repeat(80))).length).toBe(MAX_NAME_CHARS);
  });

  test("numbers continue after the highest one", () => {
    expect(nextNumberedStem([], "Kitchen")).toBe("Kitchen 001");
    const existing = [
      "Kitchen 001.DAT",
      "kitchen 007.dat",
      "Kitchen 003-2.DAT",
      "Kitchen 1000x.DAT",
      "Kitchen 009",
      "Kitchenette 050.DAT",
      "Hall 099.DAT",
    ];
    expect(nextNumberedStem(existing, "Kitchen")).toBe("Kitchen 010");
    expect(nextNumberedStem(existing, "Hall")).toBe("Hall 100");
    // An edit whose capture is gone keeps its number, as in Rust's `capture_folder_names`.
    expect(nextNumberedStem(["Kitchen 008.DAT", "Kitchen 009.DAT.thermo.json"], "Kitchen")).toBe(
      "Kitchen 010",
    );
  });

  test("the next capture is the numbered name, or the time without one", () => {
    const now = new Date(2026, 11, 5, 14, 3, 12);
    expect(captureStamp(now)).toBe("20261205140312");
    expect(nextCaptureStem(["Kitchen 003.DAT"], " Kitchen ", now)).toBe("Kitchen 004");
    expect(nextCaptureStem(["Kitchen 003.DAT"], "  ", now)).toBe("20261205140312");
    expect(nextCaptureStem([], null, now)).toBe("20261205140312");
  });
});
