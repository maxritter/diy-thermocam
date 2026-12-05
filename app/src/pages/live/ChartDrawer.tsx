import { ArrowLeftRight, Copy, Download, Eraser, ImageDown, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toasts } from "@/app/Toasts";
import { backend } from "@/lib/backend";
import type { FrameStore } from "@/lib/frameStore";
import { perf } from "@/lib/perf";
import { roiColor, rowStat } from "@/lib/regions";
import { type ChartWindow, type SeriesSample, type SessionSeries, WINDOWS } from "@/lib/series";
import { formatTemp, fromCelsius, sampleLineProfile } from "@/lib/thermal";
import type { RadiometryParams, Roi, TempUnit } from "@/lib/types";
import { useSampledFrame } from "@/lib/useFrame";
import { chartFileName, chartPng, type LegendEntry } from "./chartImage";
import {
  type MarkerId,
  type Markers,
  markedSpan,
  markerKey,
  NO_MARKERS,
  placeMarker,
  type StatRow,
  spanDuration,
  statRows,
  wallClock,
} from "./chartMarkers";

const SM = { size: 14, strokeWidth: 1.75, "aria-hidden": true } as const;
const IC = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;

/** Height of the drawer folded to one line: the cards' title rows. */
export const FOLDED_HEIGHT = 54;
const MIN_HEIGHT = 140;
const MAX_HEIGHT = 560;

export interface ChartLine {
  key: string;
  label: string;
  color: string;
}

/** The chart's lines: Hottest, each region's row value (differences stay out), Coldest. */
export function chartLines(rois: Roi[]): ChartLine[] {
  const lines: ChartLine[] = [{ key: "hottest", label: "Hottest", color: "var(--s-max)" }];
  rois.forEach((r, i) => {
    if (r.geometry.kind === "delta") return;
    const label = rowStat(r.geometry.kind) === "max" ? `${r.label} max` : r.label;
    lines.push({ key: r.id, label, color: roiColor(r, i) });
  });
  lines.push({ key: "coldest", label: "Coldest", color: "var(--s-min)" });
  return lines;
}

/** Round grid values covering lo…hi, about four of them. */
function yGrid(lo: number, hi: number): { lo: number; hi: number; ticks: number[] } {
  if (!(hi > lo)) {
    lo -= 1;
    hi += 1;
  }
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200];
  const step = steps.find((s) => (hi - lo) / s <= 4) ?? 500;
  const a = Math.floor(lo / step) * step;
  const b = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = a; v <= b + step / 2; v += step) ticks.push(Number(v.toFixed(2)));
  return { lo: a, hi: b === a ? a + step : b, ticks };
}

function useSize<T extends Element>(): [React.RefObject<T | null>, number, number] {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState<[number, number]>([560, 150]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setSize((p) =>
          p[0] === Math.round(r.width) && p[1] === Math.round(r.height)
            ? p
            : [Math.round(r.width), Math.round(r.height)],
        );
      }
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size[0], size[1]];
}

function elapsed(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

function axisLabels(window: ChartWindow, from: number, to: number): string[] {
  switch (window) {
    case "1m":
      return ["−60 s", "−45 s", "−30 s", "−15 s", "now"];
    case "5m":
      return ["−5 min", "−4 min", "−3 min", "−2 min", "−1 min", "now"];
    case "30m":
      return ["−30 min", "−20 min", "−10 min", "now"];
    case "all":
      return [0, 0.25, 0.5, 0.75].map((f) => elapsed(from + f * (to - from))).concat("now");
  }
}

export interface Plot {
  key: string;
  points: SeriesSample[];
  color: string;
}

/** Markers A and B on a LineChart, in the chart's own x units. */
export interface ChartMarkerProps {
  value: Markers;
  onChange: (m: Markers) => void;
  /** A marker's time on its flag and for screen readers ("14:02:22"). */
  label: (t: number) => string;
  /** Where the markers may go; Home and End jump here. */
  min: number;
  max: number;
  /** One arrow press (1 s) and one with Shift (10 s). */
  step: number;
  bigStep: number;
}

/** Room above the plot for the markers' A/B flags. */
const FLAG_ROOM = 22;
/** About how wide a flag's clock time is, to keep it inside the chart. */
const WHEN_WIDTH = 64;

function MarkerFlag({
  id,
  t,
  x,
  top,
  bottom,
  whenLeft,
  m,
  onDragStart,
}: {
  id: MarkerId;
  t: number;
  x: number;
  top: number;
  bottom: number;
  whenLeft: boolean;
  m: ChartMarkerProps;
  onDragStart: (id: MarkerId, e: React.PointerEvent<SVGGElement>) => void;
}): React.JSX.Element {
  const name = id.toUpperCase();
  const when = m.label(t);
  return (
    <g
      className="st-marker"
      data-marker={id}
      transform={`translate(${x.toFixed(1)} 0)`}
      tabIndex={0}
      role="slider"
      aria-label={`Marker ${name}`}
      aria-valuemin={m.min}
      aria-valuemax={m.max}
      aria-valuenow={t}
      aria-valuetext={when}
      onPointerDown={(e) => onDragStart(id, e)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          m.onChange(NO_MARKERS);
          return;
        }
        const next = markerKey(t, e.key, e.shiftKey, m);
        if (next === null) return;
        // The arrows belong to the marker, not to the page's previous/next capture keys.
        e.preventDefault();
        e.stopPropagation();
        m.onChange({ ...m.value, [id]: next });
      }}
    >
      <line x1={0} x2={0} y1={top} y2={bottom} />
      <rect className="hit" x={-8} y={0} width={16} height={bottom} />
      <rect className="flag" x={-9} y={2} width={18} height={16} rx={4} />
      <text className="lbl" x={0} y={14} textAnchor="middle">
        {name}
      </text>
      <text className="when" x={whenLeft ? -13 : 13} y={14} textAnchor={whenLeft ? "end" : "start"}>
        {when}
      </text>
    </g>
  );
}

/**
 * A line chart drawn like studio.js renderTimeChart: gridlines, °-labels and the lines, with an
 * optional line at `cursor` (the recording player's current frame) and optional markers A and B
 * (a click places A, then B; drag either; arrow keys move the focused one).
 */
export function LineChart({
  plots,
  from,
  to,
  xLabels,
  unit,
  label,
  cursor,
  markers,
  svgRef,
}: {
  plots: Plot[];
  from: number;
  to: number;
  xLabels: string[];
  unit: TempUnit;
  label: string;
  cursor?: number | null;
  markers?: ChartMarkerProps;
  /** The drawn chart, for Save PNG…. */
  svgRef?: React.RefObject<SVGSVGElement | null>;
}): React.JSX.Element {
  const [ref, W, H] = useSize<SVGSVGElement>();
  const dragRef = useRef<MarkerId | null>(null);
  const L = 34;
  const R = 8;
  const T = markers ? FLAG_ROOM : 6;
  const B = 18;
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const p of plots) {
    for (const s of p.points) {
      const v = fromCelsius(s.v, unit);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  const grid = Number.isFinite(lo) ? yGrid(lo, hi) : yGrid(20, 40);
  const span = Math.max(1, to - from);
  const xOf = (t: number) => L + ((t - from) / span) * (W - L - R);
  const yOf = (v: number) => T + (1 - (v - grid.lo) / (grid.hi - grid.lo)) * (H - T - B);
  const last = xLabels.length - 1;

  const tAt = (clientX: number): number => {
    const box = ref.current?.getBoundingClientRect();
    const x = box ? ((clientX - box.left) / Math.max(1, box.width)) * W : L;
    const t = from + ((x - L) / Math.max(1, W - L - R)) * span;
    return markers ? Math.max(markers.min, Math.min(markers.max, t)) : t;
  };

  const startDrag = (id: MarkerId, e: React.PointerEvent<Element>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = id;
    ref.current?.setPointerCapture?.(e.pointerId);
    (e.currentTarget as SVGGElement | SVGSVGElement).focus?.();
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!markers || e.button !== 0) return;
    const box = ref.current?.getBoundingClientRect();
    const x = box ? ((e.clientX - box.left) / Math.max(1, box.width)) * W : 0;
    if (x < L || x > W - R) return;
    const { markers: next, placed } = placeMarker(markers.value, tAt(e.clientX));
    if (!placed) return;
    markers.onChange(next);
    e.preventDefault();
    dragRef.current = placed;
    ref.current?.setPointerCapture?.(e.pointerId);
    // The new marker takes the focus once it is drawn, so the arrow keys move it.
    requestAnimationFrame(() => {
      ref.current?.querySelector<SVGGElement>(`[data-marker="${placed}"]`)?.focus();
    });
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const id = dragRef.current;
    if (!markers || !id) return;
    markers.onChange({ ...markers.value, [id]: tAt(e.clientX) });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const marked = markers ? markedSpan(markers.value) : null;
  const shown = (t: number | null): t is number => t !== null && t >= from && t <= to;
  const flags: { id: MarkerId; t: number }[] = [];
  if (markers && shown(markers.value.a)) flags.push({ id: "a", t: markers.value.a });
  if (markers && shown(markers.value.b)) flags.push({ id: "b", t: markers.value.b });
  const leftmost = flags.length === 2 ? (flags[0].t <= flags[1].t ? "a" : "b") : null;

  return (
    <svg
      ref={(el) => {
        ref.current = el;
        if (svgRef) svgRef.current = el;
      }}
      className={`st-chart${markers ? " marked" : ""}`}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      onPointerDown={markers ? onPointerDown : undefined}
      onPointerMove={markers ? onPointerMove : undefined}
      onPointerUp={markers ? endDrag : undefined}
      onPointerCancel={markers ? endDrag : undefined}
    >
      {marked && marked[1] >= from && marked[0] <= to ? (
        <rect
          className="span"
          x={xOf(Math.max(from, marked[0]))}
          y={T}
          width={Math.max(0, xOf(Math.min(to, marked[1])) - xOf(Math.max(from, marked[0])))}
          height={Math.max(0, H - T - B)}
        />
      ) : null}
      <g className="grid">
        {grid.ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={yOf(t)} y2={yOf(t)} />
            <text x={L - 6} y={yOf(t) + 3.5} textAnchor="end">
              {String(t).replace("-", "−")}°
            </text>
          </g>
        ))}
      </g>
      {xLabels.map((text, i) => (
        <text
          key={text}
          x={L + (i / Math.max(1, last)) * (W - L - R)}
          y={H - 3}
          textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"}
        >
          {text}
        </text>
      ))}
      {plots.map((p) =>
        p.points.length > 0 ? (
          <path
            key={p.key}
            className="ln"
            style={{ stroke: p.color }}
            d={p.points
              .map(
                (s, i) =>
                  `${i ? "L" : "M"}${xOf(s.t).toFixed(1)} ${yOf(fromCelsius(s.v, unit)).toFixed(1)}`,
              )
              .join(" ")}
          />
        ) : null,
      )}
      {cursor !== undefined && cursor !== null ? (
        <line
          className="cur"
          data-cursor={cursor}
          x1={xOf(cursor)}
          x2={xOf(cursor)}
          y1={T}
          y2={H - B}
        />
      ) : null}
      {markers
        ? flags.map(({ id, t }) => {
            const x = xOf(t);
            // The left marker's time sits to its left, the right one's to its right, inside the chart.
            const wantLeft = leftmost === null ? id === "a" : id === leftmost;
            const whenLeft = wantLeft ? x - WHEN_WIDTH > 0 : x + WHEN_WIDTH > W;
            return (
              <MarkerFlag
                key={id}
                id={id}
                t={t}
                x={x}
                top={T}
                bottom={H - B}
                whenLeft={whenLeft}
                m={markers}
                onDragStart={startDrag}
              />
            );
          })
        : null}
    </svg>
  );
}

/**
 * The table under a chart with both markers: the stretch's times and length, then each line's
 * min, average, max, change and change per minute. Esc or ✕ removes the markers.
 */
export function MarkerStats({
  span,
  rows,
  onRemove,
}: {
  /** "14:02:22 → 14:02:52 · 30 s". */
  span: string;
  rows: StatRow[];
  onRemove: () => void;
}): React.JSX.Element {
  return (
    <div className="st-mstats">
      <div className="head">
        <ArrowLeftRight {...SM} />
        <b>{span}</b>
        <button
          className="st-icon-btn"
          type="button"
          aria-label="Remove markers"
          title="Remove markers · Esc"
          onClick={onRemove}
        >
          <X {...SM} />
        </button>
      </div>
      <table className="st-mtable">
        <thead>
          <tr>
            <th>Line</th>
            <th>Min</th>
            <th>Avg</th>
            <th>Max</th>
            <th>Δ</th>
            <th>Δ / min</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} data-line={r.key}>
              <td>
                <span className="sw" style={{ background: r.color }} />
                {r.label}
              </td>
              <td className="mono">{r.min}</td>
              <td className="mono">{r.avg}</td>
              <td className="mono">{r.max}</td>
              <td className="mono">{r.change}</td>
              <td className="mono">{r.rate}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The chart's icon buttons: Copy, Save PNG…, Save CSV…, then Clear after a separator. */
export function ChartTools({
  onCopy,
  onSavePng,
  onSaveCsv,
  onClear,
  disabled = false,
}: {
  onCopy: () => void;
  onSavePng: () => void;
  onSaveCsv: () => void;
  onClear?: () => void;
  /** Nothing to copy or save yet (the recording's chart still reading). */
  disabled?: boolean;
}): React.JSX.Element {
  const tools: [string, typeof Copy, () => void, boolean][] = [
    ["Copy", Copy, onCopy, disabled],
    ["Save PNG…", ImageDown, onSavePng, disabled],
    ["Save CSV…", Download, onSaveCsv, false],
  ];
  return (
    <>
      {tools.map(([name, Icon, run, off]) => (
        <button
          key={name}
          className="st-icon-btn"
          type="button"
          aria-label={name}
          title={name}
          disabled={off}
          onClick={run}
        >
          <Icon {...IC} />
        </button>
      ))}
      {onClear ? (
        <>
          <span className="st-vsep" aria-hidden="true" />
          <button
            className="st-icon-btn"
            type="button"
            aria-label="Clear"
            title="Clear"
            onClick={onClear}
          >
            <Eraser {...IC} />
          </button>
        </>
      ) : null}
    </>
  );
}

/** Height of an element, kept current. */
export function useHeight<T extends Element>(): [React.RefCallback<T>, number] {
  const [h, setH] = useState(0);
  const roRef = useRef<ResizeObserver | null>(null);
  const cb = useCallback((el: T | null) => {
    roRef.current?.disconnect();
    roRef.current = null;
    if (!el) {
      setH(0);
      return;
    }
    const update = () => setH(Math.round(el.getBoundingClientRect().height));
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    roRef.current = ro;
  }, []);
  return [cb, h];
}

/** Save PNG… of a chart, with the toast that says where it went. */
export async function saveChartImage(
  svg: SVGSVGElement | null,
  legend: LegendEntry[],
  notify: (text: string, ok: boolean) => void,
): Promise<void> {
  if (!svg) return;
  try {
    const bytes = await chartPng(svg, legend);
    const saved = await backend.saveFile(chartFileName(), bytes, "image/png");
    notify(`Saved ${saved}`, true);
  } catch (err) {
    const e = err as { kind?: string; detail?: unknown };
    if (e?.kind === "cancelled") return;
    notify(
      `Couldn’t save the chart: ${String(e?.detail ?? (err as Error)?.message ?? err)}`,
      false,
    );
  }
}

export interface ChartDrawerProps {
  store: FrameStore;
  series: SessionSeries;
  rois: Roi[];
  rad: RadiometryParams;
  unit: TempUnit;
  height: number;
  onHeightChange: (height: number) => void;
  onClear: () => void;
  onSaveCsv: () => void;
  /** Puts text on the clipboard (Copy). */
  onCopy: (text: string, what: string) => void;
}

/**
 * The drawer below the image (live.html#measuring): each region's value over time with its
 * window, and the temperature along a line. The grip resizes it; a double-click folds it.
 */
export function ChartDrawer({
  store,
  series,
  rois,
  rad,
  unit,
  height,
  onHeightChange,
  onClear,
  onSaveCsv,
  onCopy,
}: ChartDrawerProps): React.JSX.Element {
  const frame = useSampledFrame(store);
  perf.panelRendered("chart");
  const [chartWindow, setChartWindow] = useState<ChartWindow>("1m");
  const [folded, setFolded] = useState(false);
  const [dragH, setDragH] = useState<number | null>(null);
  const lineRois = rois.filter((r) => r.geometry.kind === "line");
  const [alongId, setAlongId] = useState<string | null>(null);
  const along = lineRois.find((r) => r.id === alongId) ?? lineRois[0] ?? null;
  const lines = useMemo(() => chartLines(rois), [rois]);

  useEffect(() => {
    if (alongId && !lineRois.some((r) => r.id === alongId)) setAlongId(null);
  }, [alongId, lineRois]);

  const now = series.now();
  const w = WINDOWS.find((x) => x.id === chartWindow) ?? WINDOWS[0];
  const from = w.ms === null ? 0 : now - w.ms;

  // Markers keep their time since the start while the chart scrolls; the table reads the whole
  // stretch from the series even after a marker left the window. They belong to one session: a
  // new one (a reconnect, Clear) starts without them, since their times pointed into the old one.
  const [marked, setMarked] = useState(() => ({ session: series.startedAt, markers: NO_MARKERS }));
  const markers: Markers = marked.session === series.startedAt ? marked.markers : NO_MARKERS;
  const setMarkers = (m: Markers) => setMarked({ session: series.startedAt, markers: m });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [statsRef, statsH] = useHeight<HTMLDivElement>();
  const markedTimes = markedSpan(markers);
  const markerClock = (t: number) => wallClock(series.startedAt + t);
  const stats = markedTimes
    ? {
        span: `${markerClock(markedTimes[0])} → ${markerClock(markedTimes[1])} · ${spanDuration(markedTimes[1] - markedTimes[0])}`,
        rows: statRows(lines, (key) => series.between(key, markedTimes[0], markedTimes[1]), unit),
      }
    : null;
  const removeMarkers = () => setMarkers(NO_MARKERS);
  // `frame` is only read so the chart redraws with the sampled store (at most 4 times a second).
  const plots = frame
    ? lines.map((l) => ({
        key: l.key,
        points: series.points(l.key, chartWindow, now),
        color: l.color,
      }))
    : [];

  const profile = useMemo(() => {
    if (!along || !frame || along.geometry.kind !== "line") return null;
    const g = along.geometry;
    const own: RadiometryParams = {
      ...rad,
      emissivity: along.emissivity_override ?? rad.emissivity,
      reflected_temp_c: along.reflected_temp_override_c ?? rad.reflected_temp_c,
    };
    const samples = sampleLineProfile(
      frame.pixels,
      frame.width,
      frame.height,
      g.x0,
      g.y0,
      g.x1,
      g.y1,
      own,
    );
    return samples;
  }, [along, frame, rad]);
  const profileMax = profile ? Math.max(...profile.map((s) => s.temp_c)) : null;
  const alongIndex = along ? rois.indexOf(along) : 0;

  const startResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = folded ? FOLDED_HEIGHT : height;
    let next = startH;
    const onMove = (ev: PointerEvent) => {
      // The image keeps at least about 400 px of the window.
      const roomy = Math.max(MIN_HEIGHT, window.innerHeight - 520);
      next = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, roomy, startH + (startY - ev.clientY)));
      setFolded(false);
      setDragH(next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDragH(null);
      if (next !== startH) onHeightChange(Math.round(next));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const copyOverTime = () => {
    const rows = ["seconds,line,value"];
    lines.forEach((l, i) => {
      for (const s of plots[i]?.points ?? []) {
        rows.push(`${(s.t / 1000).toFixed(2)},${l.label},${fromCelsius(s.v, unit).toFixed(2)}`);
      }
    });
    onCopy(rows.join("\n"), "Readings");
  };

  const copyProfile = () => {
    if (!profile) return;
    const rows = ["distance_px,x,y,value"];
    for (const s of profile) {
      rows.push(`${s.dist_px.toFixed(2)},${s.x},${s.y},${fromCelsius(s.temp_c, unit).toFixed(2)}`);
    }
    onCopy(rows.join("\n"), `Temperatures along ${along?.label ?? "the line"}`);
  };

  // The marker table adds its own height, so the chart keeps the size the person chose.
  const h = folded ? FOLDED_HEIGHT : (dragH ?? height) + (stats ? statsH + 8 : 0);

  return (
    <div
      className={`st-drawer${folded ? " folded" : ""}`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && (markers.a !== null || markers.b !== null)) {
          e.preventDefault();
          removeMarkers();
        }
      }}
      style={{
        height: h,
        gridTemplateColumns: along ? "minmax(0, 1.6fr) minmax(0, 1fr)" : "minmax(0, 1fr)",
      }}
    >
      <button
        className="st-grip"
        type="button"
        aria-label="Drag to resize the charts, double-click to fold them"
        onPointerDown={startResize}
        onDoubleClick={() => setFolded((f) => !f)}
      />
      <section
        className={`st-card${stats && !folded ? " has-stats" : ""}`}
        aria-label="Readings over time"
      >
        <div className="st-card-h">
          <h3>Over time</h3>
          <div className="st-row-actions">
            <select
              className="st-select"
              style={{ height: 28, width: "auto", fontSize: 12 }}
              aria-label="Time window"
              value={chartWindow}
              onChange={(e) => setChartWindow(e.target.value as ChartWindow)}
            >
              {WINDOWS.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
            <ChartTools
              onCopy={copyOverTime}
              onSavePng={() =>
                void saveChartImage(svgRef.current, lines, (text, ok) =>
                  toasts.show({ tone: ok ? "ok" : "error", text }),
                )
              }
              onSaveCsv={onSaveCsv}
              onClear={() => {
                removeMarkers();
                onClear();
              }}
            />
          </div>
        </div>
        {folded ? null : (
          <>
            <div className="st-legend">
              {lines.map((l) => (
                <span key={l.key}>
                  <i style={{ background: l.color }} />
                  {l.label}
                </span>
              ))}
            </div>
            <LineChart
              plots={plots}
              from={from}
              to={Math.max(now, from + 1)}
              xLabels={axisLabels(chartWindow, from, now)}
              unit={unit}
              label={`The value of each row, ${w.label.toLowerCase()}`}
              svgRef={svgRef}
              markers={{
                value: markers,
                onChange: setMarkers,
                label: markerClock,
                min: Math.max(0, from),
                max: Math.max(now, from + 1),
                step: 1000,
                bigStep: 10_000,
              }}
            />
            {stats ? (
              <div ref={statsRef}>
                <MarkerStats span={stats.span} rows={stats.rows} onRemove={removeMarkers} />
              </div>
            ) : null}
          </>
        )}
      </section>
      {along ? (
        <section className="st-card" aria-label={`Temperature along ${along.label}`}>
          <div className="st-card-h">
            {lineRois.length > 1 ? (
              <h3 style={{ display: "flex", alignItems: "center", gap: 6 }}>
                Along
                <select
                  className="st-select"
                  style={{ height: 28, width: "auto", fontSize: 12 }}
                  aria-label="Line"
                  value={along.id}
                  onChange={(e) => setAlongId(e.target.value)}
                >
                  {lineRois.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </h3>
            ) : (
              <h3>Along {along.label}</h3>
            )}
            <button className="tc-btn tc-btn-sm tc-btn-ghost" type="button" onClick={copyProfile}>
              <Copy {...SM} />
              Copy
            </button>
          </div>
          {folded ? null : (
            <>
              <div className="st-legend">
                <span>
                  {profile?.length ?? 0} points
                  {profileMax !== null ? ` · max ${formatTemp(profileMax, unit)}` : ""}
                </span>
              </div>
              <LineChart
                plots={
                  profile
                    ? [
                        {
                          key: along.id,
                          points: profile.map((s) => ({ t: s.dist_px, v: s.temp_c })),
                          color: roiColor(along, alongIndex),
                        },
                      ]
                    : []
                }
                from={0}
                to={Math.max(1, profile?.[profile.length - 1]?.dist_px ?? 1)}
                xLabels={["start", "end"]}
                unit={unit}
                label={`Temperature along ${along.label}`}
              />
            </>
          )}
        </section>
      ) : null}
    </div>
  );
}
