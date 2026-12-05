import { useMemo, useRef } from "react";
import { bandEdges, rgbCss } from "@/lib/bands";
import { changeGradientCss, formatChange } from "@/lib/changes";
import {
  type ColorRange,
  dragRange,
  type RangeDrag,
  rangeAfterDoubleClick,
  rangeAfterDragStart,
  scaleTicks,
  shownRange,
} from "@/lib/colorRange";
import type { FrameStore } from "@/lib/frameStore";
import { paletteGradientCss } from "@/lib/palettes";
import { formatTemp, fromCelsius, objectCToRaw, rawToObjectC, toCelsius } from "@/lib/thermal";
import type { IsothermConfig, Palette, RadiometryParams, TempUnit } from "@/lib/types";
import { useSampledFrame } from "@/lib/useFrame";

interface ColorbarHistogramProps {
  store: FrameStore;
  palette: Palette;
  range: ColorRange;
  onRangeChange: (range: ColorRange) => void;
  rad: RadiometryParams;
  unit: TempUnit;
  /** Clicking an end's unit switches °C and °F. */
  onUnitChange?: (unit: TempUnit) => void;
  /** Boost contrast is on: the scale is no longer even. */
  boosted?: boolean;
  /** Highlight bands that paint, band 1 first: each is outlined on the bar at its edges. */
  bands?: IsothermConfig[];
  /** The image shows changes: the scale reads ± this many °C, unchanged in the middle. */
  changeSpanC?: number | null;
}

/** Where a band sits on the bar (0 is the top) and which of its edges get a label. */
export function bandOnScale(
  band: IsothermConfig,
  fracOf: (c: number) => number,
): { top: number; bottom: number; labels: { frac: number; c: number }[] } | null {
  const { lowC, highC } = bandEdges(band);
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const top = highC === null ? 0 : clamp(fracOf(highC));
  const bottom = lowC === null ? 1 : clamp(fracOf(lowC));
  if (!(bottom > top)) return null;
  const labels: { frac: number; c: number }[] = [];
  for (const c of [highC, lowC]) {
    if (c === null) continue;
    const f = fracOf(c);
    // An edge at an end of the bar is read from the end's own label.
    if (f > 0.03 && f < 0.97) labels.push({ frac: f, c });
  }
  return { top, bottom, labels };
}

const BINS = 48;

/** A vertical histogram path beside the bar, cold at the bottom (studio.js renderHist). */
function histogramPath(pixels: Uint16Array, lo: number, hi: number): string {
  const counts = new Array<number>(BINS).fill(0);
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < pixels.length; i++) {
    const b = Math.floor(((pixels[i] - lo) / span) * BINS);
    if (b >= 0 && b < BINS) counts[b]++;
  }
  let mx = 0;
  for (const c of counts) mx = Math.max(mx, Math.sqrt(c));
  if (mx === 0) return "";
  let d = "M18 100";
  for (let j = 0; j < BINS; j++) {
    const y = 100 - (j / BINS) * 100;
    const w = (Math.sqrt(counts[j]) / mx) * 17;
    d += ` L${(18 - w).toFixed(2)} ${y.toFixed(2)} L${(18 - w).toFixed(2)} ${(y - 100 / BINS).toFixed(2)}`;
  }
  return `${d} L18 0 Z`;
}

/**
 * The color scale beside the image (live.html#live-view): Auto, the histogram, the bar with
 * its two handles and round ticks. Drag a handle to set one end, drag the bar to shift both,
 * double-click to go back to Auto.
 */
export function ColorbarHistogram({
  store,
  palette,
  range,
  onRangeChange,
  rad,
  unit,
  onUnitChange,
  boosted = false,
  bands = [],
  changeSpanC = null,
}: ColorbarHistogramProps): React.JSX.Element {
  const frame = useSampledFrame(store);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const live = useRef({ range, frame, onRangeChange });
  live.current = { range, frame, onRangeChange };

  const [lo, hi] = frame
    ? shownRange(range, frame)
    : range.mode === "manual"
      ? [range.lo, range.hi]
      : [0, 0];
  const loC = rawToObjectC(lo, rad);
  const hiC = rawToObjectC(hi, rad);
  const gradient = useMemo(() => paletteGradientCss(palette, "to top"), [palette]);
  const hist = useMemo(
    () => (frame && hi > lo ? histogramPath(frame.pixels, lo, hi) : ""),
    [frame, lo, hi],
  );
  const fracOf = (c: number) => (hi - objectCToRaw(c, rad)) / (hi - lo);
  const marks =
    hi > lo
      ? bands.flatMap((b) => {
          const m = bandOnScale(b, fracOf);
          return m ? [{ ...m, color: rgbCss(b.color) }] : [];
        })
      : [];
  const labelFracs = marks.flatMap((m) => m.labels.map((l) => l.frac));
  const ticks = (
    hi > lo
      ? scaleTicks(fromCelsius(loC, unit), fromCelsius(hiC, unit), (v) =>
          fracOf(toCelsius(v, unit)),
        )
      : []
  ).filter((t) => labelFracs.every((f) => Math.abs(f - t.frac) > 0.05));

  if (changeSpanC !== null) {
    // "+100 °C" fits the scale's column; small spans keep their tenth.
    const spanDecimals = changeSpanC >= 10 ? 0 : 1;
    return (
      <div className="st-cbar changes">
        <span />
        <span />
        <div className="track">
          <span className="end top">{formatChange(changeSpanC, unit, spanDecimals)}</span>
          <div className="grad" style={{ background: changeGradientCss(changeSpanC) }} />
          <span className="tick zero" style={{ top: "50%" }}>
            0
          </span>
          <span className="end bot">{formatChange(-changeSpanC, unit, spanDecimals)}</span>
        </div>
        <span />
        <span />
      </div>
    );
  }

  const startDrag = (kind: RangeDrag, e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const fr = live.current.frame;
    if (!fr) return;
    e.preventDefault();
    e.stopPropagation();
    const next = rangeAfterDragStart(live.current.range, shownRange(live.current.range, fr));
    if (next.mode !== "manual") return;
    const start: [number, number] = [next.lo, next.hi];
    const startY = e.clientY;
    const height = Math.max(40, trackRef.current?.getBoundingClientRect().height ?? 0);
    if (next !== live.current.range) live.current.onRangeChange(next);
    let raf: number | null = null;
    let pending: [number, number] | null = null;
    const flush = () => {
      raf = null;
      if (pending) live.current.onRangeChange({ mode: "manual", lo: pending[0], hi: pending[1] });
    };
    const onMove = (ev: PointerEvent) => {
      pending = dragRange(kind, start, (startY - ev.clientY) / height);
      if (raf === null) raf = requestAnimationFrame(flush);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (raf !== null) cancelAnimationFrame(raf);
      flush();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const toggleAuto = () => {
    if (range.mode === "auto") {
      if (frame) onRangeChange(rangeAfterDragStart(range, shownRange(range, frame)));
    } else {
      onRangeChange(rangeAfterDoubleClick());
    }
  };

  const otherUnit: TempUnit = unit === "fahrenheit" ? "celsius" : "fahrenheit";
  const endLabel = (c: number, cls: string) => (
    <button
      className={`end ${cls}`}
      type="button"
      title={otherUnit === "fahrenheit" ? "Show °F" : "Show °C"}
      onClick={() => onUnitChange?.(otherUnit)}
    >
      {Number.isFinite(c) && hi > lo ? formatTemp(c, unit) : ""}
    </button>
  );

  return (
    <div className="st-cbar">
      <button
        className="auto"
        type="button"
        aria-pressed={range.mode === "auto"}
        title="The scale follows the image"
        onClick={toggleAuto}
      >
        Auto
      </button>
      <span />
      <div className="track" ref={trackRef}>
        {endLabel(hiC, "top")}
        <svg className="hist" viewBox="0 0 18 100" preserveAspectRatio="none" aria-hidden="true">
          {hist ? <path d={hist} /> : null}
        </svg>
        <div
          className="grad"
          style={{ background: gradient }}
          onPointerDown={(e) => startDrag("pan", e)}
          onDoubleClick={() => onRangeChange(rangeAfterDoubleClick())}
          title="Drag to shift the range, double-click for Auto"
        />
        <button
          className="handle top"
          type="button"
          aria-label="Drag to fix the highest shown temperature"
          onPointerDown={(e) => startDrag("max", e)}
          onDoubleClick={() => onRangeChange(rangeAfterDoubleClick())}
        />
        <button
          className="handle bot"
          type="button"
          aria-label="Drag to fix the lowest shown temperature"
          onPointerDown={(e) => startDrag("min", e)}
          onDoubleClick={() => onRangeChange(rangeAfterDoubleClick())}
        />
        {marks.map((m) => (
          <span
            key={`${m.color}-${m.top}`}
            className="band"
            style={{
              top: `${m.top * 100}%`,
              height: `${(m.bottom - m.top) * 100}%`,
              color: m.color,
            }}
          />
        ))}
        {ticks.map((t) => (
          <span key={t.value} className="tick" style={{ top: `${t.frac * 100}%` }}>
            {t.value}
          </span>
        ))}
        {marks.flatMap((m) =>
          m.labels.map((l) => (
            <span
              key={`${m.color}-${l.frac}`}
              className="band-edge"
              style={{ top: `${l.frac * 100}%`, color: m.color }}
            >
              {fromCelsius(l.c, unit).toFixed(1).replace("-", "−")}
            </span>
          )),
        )}
        {endLabel(loC, "bot")}
      </div>
      <span />
      {boosted ? <span className="mark">Contrast boosted</span> : <span />}
    </div>
  );
}
