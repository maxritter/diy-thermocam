import { DEFAULT_PIPELINE } from "./pipeline";
import { matchesIsotherm } from "./thermal";
import type { DisplayPipeline, IsothermConfig, IsothermMode } from "./types";

/**
 * Highlight bands (`live.html#highlight`): up to two temperature bands painted in bright colors
 * over the palette. Band 1 is `pipeline.isotherm`, band 2 `pipeline.isotherm2`; where both match,
 * band 1 wins. Readings never change.
 */

export type Rgb = [number, number, number];

/** Six bright colors that stand apart from the palettes. */
export const BAND_COLORS: { name: string; rgb: Rgb }[] = [
  { name: "Green", rgb: [52, 211, 120] },
  { name: "Blue", rgb: [56, 189, 248] },
  { name: "Magenta", rgb: [232, 121, 249] },
  { name: "Lime", rgb: [190, 242, 100] },
  { name: "Cyan", rgb: [34, 230, 214] },
  { name: "Pink", rgb: [255, 95, 162] },
];

export function rgbCss([r, g, b]: Rgb): string {
  return `rgb(${r} ${g} ${b})`;
}

export function colorName(rgb: Rgb): string {
  const hit = BAND_COLORS.find((c) => c.rgb.every((v, i) => v === rgb[i]));
  return hit ? hit.name : "Custom";
}

/** The bands that paint, in order (band 1 first). */
export function activeBands(p: DisplayPipeline): { index: 1 | 2; band: IsothermConfig }[] {
  const out: { index: 1 | 2; band: IsothermConfig }[] = [];
  if (p.isotherm.mode !== "off") out.push({ index: 1, band: p.isotherm });
  if (p.isotherm2 && p.isotherm2.mode !== "off") out.push({ index: 2, band: p.isotherm2 });
  return out;
}

/** The color a pixel at `tempC` is painted, or null for the palette's own. Band 1 wins. */
export function bandColorAt(p: DisplayPipeline, tempC: number): Rgb | null {
  if (matchesIsotherm(p.isotherm, tempC)) return p.isotherm.color;
  if (p.isotherm2 && matchesIsotherm(p.isotherm2, tempC)) return p.isotherm2.color;
  return null;
}

/** A band's edges in °C; null is open towards that end of the scale. */
export function bandEdges(b: IsothermConfig): { lowC: number | null; highC: number | null } {
  switch (b.mode) {
    case "above":
      return { lowC: b.high_c, highC: null };
    case "below":
      return { lowC: null, highC: b.low_c };
    case "interval":
      return { lowC: b.low_c, highC: b.high_c };
    case "off":
      return { lowC: null, highC: null };
  }
}

/** A round value at `frac` of the shown range (0 coldest, 1 hottest). */
function at(loC: number, hiC: number, frac: number): number {
  const v = loC + (hiC - loC) * frac;
  return Number.isFinite(v) ? Math.round(v * 2) / 2 : 0;
}

/** A new band that shows something on today's image: the warm end first, then the cold end. */
export function newBand(p: DisplayPipeline, loC: number, hiC: number): DisplayPipeline {
  if (p.isotherm.mode === "off") {
    const c = at(loC, hiC, 0.75);
    return {
      ...p,
      isotherm: { ...p.isotherm, mode: "above", high_c: c, low_c: Math.min(p.isotherm.low_c, c) },
    };
  }
  const second = p.isotherm2 ?? DEFAULT_PIPELINE.isotherm2;
  const used = p.isotherm.color;
  const color = sameRgb(second.color, used)
    ? (BAND_COLORS.find((c) => !sameRgb(c.rgb, used))?.rgb ?? second.color)
    : second.color;
  const mode: IsothermMode = p.isotherm.mode === "below" ? "above" : "below";
  const c = at(loC, hiC, mode === "below" ? 0.15 : 0.75);
  return {
    ...p,
    isotherm2: {
      ...second,
      mode,
      color,
      low_c: mode === "below" ? c : Math.min(second.low_c, c),
      high_c: mode === "above" ? c : Math.max(second.high_c, c),
    },
  };
}

/** Removes a band; band 2 moves up when band 1 goes. */
export function removeBand(p: DisplayPipeline, index: 1 | 2): DisplayPipeline {
  const off2 = { ...(p.isotherm2 ?? DEFAULT_PIPELINE.isotherm2), mode: "off" as const };
  if (index === 2) return { ...p, isotherm2: off2 };
  if (p.isotherm2 && p.isotherm2.mode !== "off") {
    return { ...p, isotherm: p.isotherm2, isotherm2: { ...off2, color: p.isotherm.color } };
  }
  return { ...p, isotherm: { ...p.isotherm, mode: "off" } };
}

/**
 * Switches a band between Above, Below and Between, keeping its temperatures: Between spans
 * from the old threshold to a band around it.
 */
export function withMode(
  b: IsothermConfig,
  mode: IsothermMode,
  loC: number,
  hiC: number,
): IsothermConfig {
  if (mode === b.mode) return b;
  const t = b.mode === "below" ? b.low_c : b.high_c;
  if (mode === "above") return { ...b, mode, high_c: t };
  if (mode === "below") return { ...b, mode, low_c: t };
  if (mode === "interval") {
    const step = Math.max(0.5, Math.round(Math.abs(hiC - loC) * 0.2 * 2) / 2 || 1);
    return b.mode === "below"
      ? { ...b, mode, low_c: t - step, high_c: t }
      : { ...b, mode, low_c: t, high_c: t + step };
  }
  return { ...b, mode };
}

function sameRgb(a: Rgb, b: Rgb): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}
