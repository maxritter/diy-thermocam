import type { DisplayPipeline, IsothermConfig } from "./types";

/** A highlight band that paints nothing (band 1 green, band 2 blue once added). */
export const BAND_OFF: IsothermConfig = {
  mode: "off",
  low_c: 40,
  high_c: 60,
  color: [52, 211, 120],
};

/** How Live and an opened capture draw the image until the person changes it. */
export const DEFAULT_PIPELINE: DisplayPipeline = {
  filter: "none",
  upscaler: "edge_preserve",
  sharpen_amount: 0.45,
  rotate_180: false,
  flip_horizontal: false,
  histogram_eq: false,
  isotherm: BAND_OFF,
  isotherm2: { ...BAND_OFF, color: [56, 189, 248] },
  quarter_turns: 0,
};

/**
 * A pipeline from anywhere (older settings, Rust, a test) in today's shape: `rotate_180` becomes
 * two quarter turns and a missing second band is off.
 */
export function normalizePipeline(
  p: Partial<DisplayPipeline> & Omit<DisplayPipeline, "isotherm2" | "quarter_turns">,
): DisplayPipeline {
  const turns = ((p.quarter_turns ?? 0) + (p.rotate_180 ? 2 : 0)) % 4;
  return {
    ...p,
    isotherm2: p.isotherm2 ?? DEFAULT_PIPELINE.isotherm2,
    quarter_turns: turns as DisplayPipeline["quarter_turns"],
    rotate_180: false,
  };
}
