import { Dialog } from "@base-ui/react/dialog";
import {
  Binary,
  CircleDot,
  Clock,
  Copy,
  Crosshair,
  File,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileVideo,
  Film,
  Flame,
  Globe,
  Grid3x3,
  Image,
  LayoutPanelTop,
  type LucideIcon,
  Ruler,
  Scaling,
  Sun,
  Table,
  Tag,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { labelValue, pointTagPlacement } from "@/components/viewport/RegionLayer";
import { activeBands, rgbCss } from "@/lib/bands";
import { type ColorRange, scaleTicks, shownRange } from "@/lib/colorRange";
import type { TempCorrection } from "@/lib/correction";
import { geometryToView, orientationOf, pixelToView, viewSize } from "@/lib/orientation";
import { paletteGradientCss, samplePalette } from "@/lib/palettes";
import { labelAnchor, roiColor } from "@/lib/regions";
import {
  evaluateRoi,
  formatTemp,
  fromCelsius,
  objectCToRaw,
  rawToObjectC,
  toCelsius,
} from "@/lib/thermal";
import type {
  DisplayPipeline,
  ExportResolution,
  ExportTheme,
  Palette,
  RadiometryParams,
  ReportRequest,
  Roi,
  RoiLabelDetail,
  TempUnit,
  ThermalFrame,
} from "@/lib/types";
import { baseName, commandError } from "@/lib/utils";
import { type Platform, revealLabel, type ToastStore } from "./Toasts";
import { Segmented } from "./ui/Segmented";
import { SettingRow } from "./ui/SettingRow";
import { Switch } from "./ui/Switch";

/**
 * Unified Export dialog for Live, Opened Capture, and Recordings:
 * Image (up to 4K aspect-matched with granular readings & live WYSIWYG preview),
 * Radiometric & Data (32-bit float TIFF, 16-bit Kelvin TIFF, CSV, Measurements CSV, NumPy .npy, .DAT),
 * Report (HTML / Markdown), and Video (MP4 / GIF).
 */

export type ExportTab = "image" | "video" | "data" | "report";
export type ImageFormat = "png" | "jpg" | "tiff_rgb" | "webp";
export type ImageSize = "sensor1x" | "thermal_hd" | "thermal2k" | "thermal4k";
export type VideoSize = "hd720p" | "full_hd1080p" | "qhd1440p" | "uhd4k";
type FixedResolution = Exclude<ExportResolution, { custom: unknown }>;

export const RESOLUTION_SIZES: Record<FixedResolution, [number, number]> = {
  sensor1x: [160, 120],
  native: [640, 480],
  thermal_hd: [1280, 960],
  thermal2k: [2400, 1800],
  thermal4k: [3840, 2880],
  hd720p: [1280, 720],
  full_hd1080p: [1920, 1080],
  qhd1440p: [2560, 1440],
  uhd4k: [3840, 2160],
};

const IMAGE_SIZES: { id: ImageSize; label: string; title: string }[] = [
  { id: "sensor1x", label: "1×", title: "160 × 120 native sensor pixels" },
  { id: "thermal_hd", label: "HD", title: "1280 × 960 thermal image" },
  { id: "thermal2k", label: "2K", title: "2400 × 1800 thermal image" },
  { id: "thermal4k", label: "4K", title: "3840 × 2880 ultra-high-resolution thermal image" },
];

const VIDEO_SIZES: { id: VideoSize; label: string }[] = [
  { id: "hd720p", label: "720p" },
  { id: "full_hd1080p", label: "1080p" },
  { id: "qhd1440p", label: "1440p" },
  { id: "uhd4k", label: "4K" },
];

export type DataKind =
  | "tiff32"
  | "tiff16"
  | "csv"
  | "regions-csv"
  | "npy"
  | "dat"
  | "frames"
  | "series-csv";

const DATA_CHOICES: {
  id: DataKind;
  title: string;
  badge?: string;
  detail: string;
  icon: LucideIcon;
  recordingOnly?: boolean;
  seriesOnly?: boolean;
}[] = [
  {
    id: "tiff32",
    title: "Radiometric TIFF · 32-bit float",
    badge: "Open standard",
    detail:
      "Exact temperatures per pixel (IEEE float32) + JSON radiometry tags for ImageJ, Python, MATLAB & QGIS.",
    icon: FileImage,
  },
  {
    id: "tiff16",
    title: "Radiometric TIFF · 16-bit Kelvin",
    detail:
      "Centi-Kelvin integer TIFF (0.01 K/step, lossless) for FLIR Vue, Lepton & drone pipelines.",
    icon: FileImage,
  },
  {
    id: "csv",
    title: "Temperature matrix (.csv)",
    detail: "Every pixel’s temperature in a spreadsheet grid for Excel, Numbers, Python or R.",
    icon: Table,
  },
  {
    id: "regions-csv",
    title: "Measurements summary (.csv)",
    detail: "One row per region + whole frame: min, avg, max, std dev, delta and emissivity.",
    icon: FileSpreadsheet,
  },
  {
    id: "npy",
    title: "NumPy array (.npy)",
    detail: "2D float32 temperature array — loads directly with np.load() in Python.",
    icon: Binary,
  },
  {
    id: "dat",
    title: "Raw capture (.DAT)",
    detail: "Lossless 16-bit sensor counts and calibration. Reopens in Studio and ThermoVision.",
    icon: Binary,
  },
  {
    id: "frames",
    title: "Recording as .DAT frames",
    detail: "All raw frames of the recording with their timestamps.",
    icon: Film,
    recordingOnly: true,
  },
  {
    id: "series-csv",
    title: "Readings over time (.csv)",
    detail: "One row per frame with each region’s temperature across the recording.",
    icon: Table,
    seriesOnly: true,
  },
];

const IMAGE_META: Record<ImageFormat, { btn: string; note: string; meta: string; label: string }> =
  {
    png: {
      btn: "Export PNG…",
      note: "PNG (lossless)",
      meta: "Includes radiometric metadata",
      label: "PNG",
    },
    jpg: {
      btn: "Export JPEG…",
      note: "JPEG (95%)",
      meta: "Compact · embedded radiometry",
      label: "JPEG",
    },
    tiff_rgb: {
      btn: "Export TIFF…",
      note: "Visual RGB TIFF (lossless)",
      meta: "Print-ready · TIFF tags",
      label: "TIFF",
    },
    webp: {
      btn: "Export WebP…",
      note: "WebP (lossless)",
      meta: "Smallest crisp lossless image",
      label: "WebP",
    },
  };

const DATA_BTN: Record<DataKind, { btn: string; label: string }> = {
  tiff32: { btn: "Export 32-bit TIFF…", label: "32-bit TIFF" },
  tiff16: { btn: "Export 16-bit TIFF…", label: "16-bit TIFF" },
  csv: { btn: "Export CSV…", label: "CSV" },
  "regions-csv": { btn: "Export Summary CSV…", label: "Summary CSV" },
  npy: { btn: "Export NumPy .npy…", label: "NumPy .npy" },
  dat: { btn: "Export .DAT…", label: ".DAT" },
  frames: { btn: "Export .DAT frames…", label: ".DAT frames" },
  "series-csv": { btn: "Export Series CSV…", label: "Series CSV" },
};

const UPSCALER_LABEL: Record<DisplayPipeline["upscaler"], string> = {
  nearest: "Nearest",
  bicubic: "Bicubic",
  lanczos3: "Lanczos-3",
  edge_preserve: "Edge + USM",
};

export interface ExportChoices {
  tab: ExportTab;
  imageFormat: ImageFormat;
  imageSize: FixedResolution;
  colorbar: boolean;
  histogram: boolean;
  labels: boolean;
  roiDetail: RoiLabelDetail;
  hotCold: boolean;
  center: boolean;
  grid: boolean;
  infoBar: boolean;
  theme: ExportTheme;
  videoFrom: "video" | "timelapse";
  videoFormat: "mp4" | "gif";
  videoSize: VideoSize;
  data: DataKind;
  title: string;
  site: string;
  inspector: string;
  notes: string;
  reportFormat: "html" | "md";
}

const DEFAULT_CHOICES: ExportChoices = {
  tab: "image",
  imageFormat: "png",
  imageSize: "thermal4k",
  colorbar: true,
  histogram: true,
  labels: true,
  roiDetail: "compact",
  hotCold: true,
  center: true,
  grid: false,
  infoBar: true,
  theme: "dark",
  videoFrom: "video",
  videoFormat: "mp4",
  videoSize: "full_hd1080p",
  data: "tiff32",
  title: "",
  site: "",
  inspector: "",
  notes: "",
  reportFormat: "html",
};

/** The choices a fresh dialog starts with (the batch export builds on them). */
export function defaultExportChoices(): ExportChoices {
  return { ...DEFAULT_CHOICES };
}

const CHOICES_KEY = "thermocam.export.v2";

function normalizeImageSize(sz: unknown): ImageSize {
  if (sz === "sensor1x" || sz === "thermal_hd" || sz === "thermal2k" || sz === "thermal4k") {
    return sz;
  }
  if (sz === "native") return "thermal_hd";
  if (sz === "hd720p" || sz === "full_hd1080p") return "thermal2k";
  if (sz === "qhd1440p" || sz === "uhd4k") return "thermal4k";
  return "thermal4k";
}

function readChoices(): ExportChoices {
  try {
    const raw = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? "null");
    if (raw && typeof raw === "object") {
      return {
        ...DEFAULT_CHOICES,
        ...raw,
        imageSize: normalizeImageSize(raw.imageSize),
        title: "",
        site: "",
        inspector: "",
        notes: "",
      };
    }
  } catch {
    // Storage unavailable: the defaults.
  }
  return { ...DEFAULT_CHOICES };
}

function writeChoices(c: ExportChoices): void {
  try {
    const { notes: _n, title: _t, site: _s, inspector: _i, ...kept } = c;
    localStorage.setItem(CHOICES_KEY, JSON.stringify(kept));
  } catch {
    // Storage unavailable: choices last for this session.
  }
}

/** For tests: forget the remembered choices. */
export function resetExportChoices(): void {
  try {
    localStorage.removeItem(CHOICES_KEY);
  } catch {
    // Nothing to forget.
  }
}

export interface ExportProgress {
  stage: string;
  done?: number;
  total?: number;
}

export interface ExportApi {
  /** `cmd_export_media`; resolves with the written path, rejects `{kind, detail}`. */
  exportMedia(req: Record<string, unknown>): Promise<string>;
  /** `export-progress` events while a video is written. */
  onProgress(cb: (p: ExportProgress) => void): Promise<() => void>;
  reveal(path: string): Promise<void>;
  /** `cmd_export_report`: the report, with its header; resolves with the written path. */
  exportReport(req: ReportRequest): Promise<string>;
}

/** A report's title, site and inspector: remembered in settings for the next report. */
export interface ReportHeaderFields {
  title: string;
  site: string;
  inspector: string;
}

export interface ExportSource {
  frame: ThermalFrame | null;
  palette: Palette;
  range: ColorRange;
  rad: RadiometryParams;
  pipeline: DisplayPipeline;
  rois: Roi[];
  unit: TempUnit;
  /** Whether Hot/Cold/Center are shown in the viewer right now. */
  showHotCold?: boolean;
  /** Whether the temperature grid is shown in the viewer right now. */
  showGrid?: boolean;
  gridCols?: number;
  gridRows?: number;
  /** Capture title/date for the info bar and default file name. */
  captureTitle?: string;
  captureNotes?: string;
  /** Live's temperature correction while it is on; a .DAT of the live frame holds it. */
  correction?: TempCorrection | null;
}

export interface RecordingRef {
  path: string;
  frames: number;
  duration_ms: number;
  range?: { from: number; to: number } | null;
  regions?: unknown[];
}

export interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: ExportApi;
  toasts: ToastStore;
  /** What Live or the Opened Capture shows now, read when Export… is pressed. */
  source: () => ExportSource;
  recordings: { video: RecordingRef | null; timelapse: RecordingRef | null };
  /** Hide the Video tab (for single opened snapshots). */
  hideVideo?: boolean;
  /** Optional custom dialog title (e.g. "Export · 1 Jan 2021 · 00:00:54"). */
  dialogTitle?: string;
  /** Opens on this tab (Export video… opens Video). */
  initialTab?: ExportTab;
  /** With Export video…: the recording or the time-lapse just saved. */
  initialVideoFrom?: "video" | "timelapse";
  onCopyImage?: (choices: ExportChoices, selectedRoiIds: ReadonlySet<string>) => void;
  platform?: Platform;
  /** The last report's title, site and inspector (settings). */
  reportHeader?: ReportHeaderFields;
  /** Remembers them when a report is exported. */
  onReportHeaderChange?: (h: ReportHeaderFields) => void;
  locale?: string;
  now?: () => Date;
}

function durationShort(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

/** Exact output pixel dimensions matching Rust `compute_canvas_layout` for aspect-matched presets. */
export function computeExportDimensions(
  sensorW: number,
  sensorH: number,
  pipeline: DisplayPipeline,
  c: Pick<ExportChoices, "imageSize" | "colorbar" | "histogram" | "infoBar">,
): { thermalW: number; thermalH: number; outW: number; outH: number } {
  const vs = viewSize({ width: sensorW, height: sensorH }, orientationOf(pipeline));
  const sw = Math.max(1, vs.width);
  const sh = Math.max(1, vs.height);
  const fitLongEdge = (longEdge: number): [number, number] => {
    if (sw >= sh) {
      const h = Math.max(2, Math.round((longEdge * sh) / sw));
      return [longEdge & ~1, h & ~1];
    }
    const w = Math.max(2, Math.round((longEdge * sw) / sh));
    return [w & ~1, longEdge & ~1];
  };
  let thermalW = sw;
  let thermalH = sh;
  if (c.imageSize === "sensor1x") {
    [thermalW, thermalH] = [sw, sh];
  } else if (c.imageSize === "thermal_hd") {
    [thermalW, thermalH] = fitLongEdge(1280);
  } else if (c.imageSize === "thermal2k") {
    [thermalW, thermalH] = fitLongEdge(2400);
  } else if (c.imageSize === "thermal4k") {
    [thermalW, thermalH] = fitLongEdge(3840);
  } else {
    const [fw, fh] = RESOLUTION_SIZES[c.imageSize];
    return { thermalW: fw, thermalH: fh, outW: fw, outH: fh };
  }

  const framed = c.colorbar || c.infoBar;
  if (!framed) return { thermalW, thermalH, outW: thermalW, outH: thermalH };

  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const pad = clamp(Math.round(thermalH * 0.025), 8, 96);
  const barGap = c.colorbar ? clamp(Math.round(thermalH * 0.022), 8, 72) : 0;
  const barW = c.colorbar
    ? clamp(Math.round(Math.max(thermalW, thermalH) * (c.histogram ? 0.145 : 0.115)), 64, 520)
    : 0;
  const infoGap = c.infoBar ? clamp(Math.round(thermalH * 0.018), 6, 56) : 0;
  const infoH = c.infoBar ? clamp(Math.round(thermalH * 0.052), 24, 156) : 0;
  let outW = pad * 2 + thermalW + barGap + barW;
  let outH = pad * 2 + thermalH + infoGap + infoH;
  if (outW > 16 && outW % 2 === 1) outW += 1;
  if (outH > 16 && outH % 2 === 1) outH += 1;
  return { thermalW, thermalH, outW, outH };
}

/** What `cmd_export_media` receives for the choices (`kind` is Rust's alias of `format`). */
export function exportRequest(
  c: ExportChoices,
  src: ExportSource,
  recordings: ExportDialogProps["recordings"],
  selectedRoiIds?: ReadonlySet<string>,
): { req: Record<string, unknown>; label: string } {
  const fr = src.frame;
  const [minRaw, maxRaw] = fr ? shownRange(src.range, fr) : [0, 65535];
  const { sensor_material: _sm, ...rad } = src.rad;
  const visibleRois = src.rois.filter(
    (r) => r.visible && (!selectedRoiIds || selectedRoiIds.has(r.id)),
  );
  const roiColors = visibleRois.map((r) => {
    const idx = src.rois.findIndex((x) => x.id === r.id);
    return r.color ?? (idx >= 0 ? idx % 4 : 0);
  });
  const base = {
    output_path: null,
    palette_id: src.palette.id,
    min_raw: Math.max(0, Math.min(65535, Math.round(minRaw))),
    max_raw: Math.max(0, Math.min(65535, Math.round(maxRaw))),
    rad,
    pipeline: src.pipeline,
    unit: src.unit,
    title: src.captureTitle || null,
  };
  const pixels = fr
    ? { pixels: Array.from(fr.pixels), width: fr.width, height: fr.height }
    : ({} as Record<string, unknown>);
  if (c.tab === "video") {
    const rec = c.videoFrom === "video" ? recordings.video : recordings.timelapse;
    return {
      label: c.videoFormat.toUpperCase(),
      req: {
        ...base,
        kind: c.videoFormat,
        resolution: c.videoSize,
        rois: c.labels ? visibleRois : [],
        roi_colors: c.labels ? roiColors : [],
        roi_detail: c.roiDetail,
        show_regions: c.labels,
        show_colorbar: c.colorbar,
        show_histogram: c.histogram,
        show_hot_cold: c.hotCold,
        show_center: c.center,
        show_grid: c.grid,
        grid_cols: src.gridCols ?? 4,
        grid_rows: src.gridRows ?? 3,
        show_hud: c.infoBar,
        theme: c.theme,
        recording: rec?.path ?? null,
        range: rec?.range ?? null,
      },
    };
  }
  if (c.tab === "data") {
    if (c.data === "frames") {
      return {
        label: ".DAT frames",
        req: {
          ...base,
          kind: "dat",
          rois: [],
          recording: recordings.video?.path ?? null,
          range: recordings.video?.range ?? null,
        },
      };
    }
    if (c.data === "series-csv") {
      return {
        label: "Series CSV",
        req: {
          ...base,
          kind: "series-csv",
          rois: [],
          recording: recordings.video?.path ?? null,
          range: recordings.video?.range ?? null,
          regions: recordings.video?.regions ?? [],
        },
      };
    }
    if (c.data === "regions-csv") {
      return {
        label: "Summary CSV",
        req: {
          ...base,
          kind: "regions-csv",
          rois: visibleRois,
          ...pixels,
        },
      };
    }
    const liveDat = c.data === "dat" && src.correction !== undefined;
    return {
      label: DATA_BTN[c.data].label,
      req: {
        ...base,
        kind: c.data,
        rois: [],
        // In Live, Rust writes the camera's own frame so the .DAT keeps Live's correction.
        ...(liveDat ? { correction: src.correction ?? null } : pixels),
      },
    };
  }
  // Report goes through `reportRequest` and `cmd_export_report`.
  return {
    label: IMAGE_META[c.imageFormat].label,
    req: {
      ...base,
      kind: c.imageFormat,
      resolution: c.imageSize,
      rois: c.labels ? visibleRois : [],
      roi_colors: c.labels ? roiColors : [],
      roi_detail: c.roiDetail,
      show_regions: c.labels,
      show_colorbar: c.colorbar,
      show_histogram: c.histogram,
      show_hot_cold: c.hotCold,
      show_center: c.center,
      show_grid: c.grid,
      grid_cols: src.gridCols ?? 4,
      grid_rows: src.gridRows ?? 3,
      show_hud: c.infoBar,
      theme: c.theme,
      jpeg_quality: 95,
      ...pixels,
    },
  };
}

/** "5 Dec 2026": day, month, year in Studio's order everywhere, the month in the locale. */
export function reportDate(d: Date, locale?: string): string {
  let month: string;
  try {
    month = new Intl.DateTimeFormat(locale, { month: "short" }).format(d);
  } catch {
    month = d.toDateString().slice(4, 7);
  }
  return `${d.getDate()} ${month} ${d.getFullYear()}`;
}

/** What `cmd_export_report` receives for the frame using the user's chosen overlays. */
export function reportRequest(
  c: ExportChoices,
  src: ExportSource,
  now: Date,
  locale?: string,
  selectedRoiIds?: ReadonlySet<string>,
): ReportRequest | null {
  const fr = src.frame;
  if (!fr) return null;
  const { req } = exportRequest(
    { ...c, tab: "image" },
    src,
    { video: null, timelapse: null },
    selectedRoiIds,
  );
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(
    2,
    "0",
  )}:${String(now.getSeconds()).padStart(2, "0")}`;
  const visibleRois = src.rois.filter(
    (r) => r.visible && (!selectedRoiIds || selectedRoiIds.has(r.id)),
  );
  return {
    output_path: null,
    header: {
      title: c.title.trim(),
      site: c.site.trim(),
      inspector: c.inspector.trim(),
      date: reportDate(now, locale),
      camera: "DIY-Thermocam",
      notes: c.notes,
    },
    captures: [
      {
        name: src.captureTitle?.trim() || "Live",
        taken: `${reportDate(now, locale)} · ${time}`,
        notes: src.captureNotes ?? "",
        pixels: Array.from(fr.pixels),
        width: fr.width,
        height: fr.height,
        min_raw: req.min_raw as number,
        max_raw: req.max_raw as number,
        palette_id: src.palette.id,
        rad: req.rad as RadiometryParams,
        pipeline: req.pipeline as DisplayPipeline,
        rois: c.labels ? visibleRois : [],
      },
    ],
    resolution: c.imageSize === "sensor1x" ? "thermal_hd" : c.imageSize,
    show_colorbar: c.colorbar,
    show_histogram: c.histogram,
    show_hud: c.infoBar,
    show_regions: c.labels,
    roi_detail: c.roiDetail,
    show_hot_cold: c.hotCold,
    show_center: c.center,
    show_grid: c.grid,
    theme: c.theme,
    unit: src.unit,
    format: c.reportFormat,
  };
}

const BINS = 48;

function previewHistogramPath(pixels: Uint16Array, lo: number, hi: number): string {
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

function previewFullReading(
  roi: Roi,
  stats: ReturnType<typeof evaluateRoi>,
  unit: TempUnit,
): string {
  if (roi.geometry.kind === "spot" || roi.geometry.kind === "delta") {
    return labelValue(roi, stats, unit);
  }
  return `${fromCelsius(stats.min_c, unit).toFixed(1)} / ${fromCelsius(stats.mean_c, unit).toFixed(1)} / ${formatTemp(stats.max_c, unit)}`;
}

/** Live WYSIWYG export preview reflecting every chosen format, overlay, region chip, scale & theme. */
function LiveExportPreview({
  src,
  choices,
  selectedRoiIds,
}: {
  src: ExportSource;
  choices: ExportChoices;
  selectedRoiIds: ReadonlySet<string>;
}): React.JSX.Element {
  const cvRef = useRef<HTMLCanvasElement | null>(null);
  const fr = src.frame;
  const o = orientationOf(src.pipeline);
  const size = fr ? { width: fr.width, height: fr.height } : { width: 160, height: 120 };
  const vs = viewSize(size, o);
  const [lo, hi] = fr ? shownRange(src.range, fr) : [0, 1];
  const loC = rawToObjectC(lo, src.rad);
  const hiC = rawToObjectC(hi, src.rad);
  const bands = activeBands(src.pipeline);

  useEffect(() => {
    const cv = cvRef.current;
    if (!cv || !fr) return;
    const ctx = cv.getContext?.("2d");
    if (!ctx) return;
    cv.width = vs.width;
    cv.height = vs.height;
    const img = ctx.createImageData(vs.width, vs.height);
    const span = Math.max(1, hi - lo);
    for (let i = 0; i < fr.pixels.length; i++) {
      const raw = fr.pixels[i];
      const t = Math.max(0, Math.min(1, (raw - lo) / span));
      let col: [number, number, number] = samplePalette(src.palette, t);
      if (bands.length > 0) {
        const tc = rawToObjectC(raw, src.rad);
        for (const b of bands) {
          const m = b.band;
          const hit =
            (m.mode === "above" && tc >= m.high_c) ||
            (m.mode === "below" && tc <= m.low_c) ||
            (m.mode === "interval" && tc >= m.low_c && tc <= m.high_c);
          if (hit) {
            col = m.color;
            break;
          }
        }
      }
      const [vx, vy] = pixelToView(i % fr.width, Math.floor(i / fr.width), size, o);
      const j = (vy * vs.width + vx) * 4;
      img.data[j] = col[0];
      img.data[j + 1] = col[1];
      img.data[j + 2] = col[2];
      img.data[j + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [fr, src.palette, src.rad, lo, hi, vs.width, vs.height, o, size, bands]);

  const activeRois = useMemo(
    () =>
      choices.labels
        ? src.rois
            .map((r, idx) => ({ roi: r, idx }))
            .filter(({ roi }) => roi.visible && selectedRoiIds.has(roi.id))
        : [],
    [choices.labels, src.rois, selectedRoiIds],
  );

  const histPath = useMemo(
    () =>
      fr && choices.colorbar && choices.histogram && hi > lo
        ? previewHistogramPath(fr.pixels, lo, hi)
        : "",
    [fr, choices.colorbar, choices.histogram, lo, hi],
  );

  const ticks = useMemo(() => {
    if (!choices.colorbar || !(hi > lo)) return [];
    const fracOf = (c: number) => (hi - objectCToRaw(c, src.rad)) / (hi - lo);
    return scaleTicks(fromCelsius(loC, src.unit), fromCelsius(hiC, src.unit), (v) =>
      fracOf(toCelsius(v, src.unit)),
    );
  }, [choices.colorbar, lo, hi, loC, hiC, src.rad, src.unit]);

  const marks = useMemo(() => {
    if (!fr) return null;
    const cx = Math.floor(fr.width / 2);
    const cy = Math.floor(fr.height / 2);
    const mk = (x: number, y: number, raw: number) => {
      const [vx, vy] = pixelToView(x, y, size, o);
      return { x: vx + 0.5, y: vy + 0.5, temp: formatTemp(rawToObjectC(raw, src.rad), src.unit) };
    };
    return {
      hot: mk(fr.max_x, fr.max_y, fr.max_raw),
      cold: mk(fr.min_x, fr.min_y, fr.min_raw),
      center: mk(cx, cy, fr.pixels[cy * fr.width + cx]),
    };
  }, [fr, size, o, src.rad, src.unit]);

  const gridPts = useMemo(() => {
    if (!choices.grid || !fr) return [];
    const cols = src.gridCols ?? 4;
    const rows = src.gridRows ?? 3;
    const out: { key: string; x: number; y: number; text: string }[] = [];
    for (let r = 0; r < rows; r++) {
      const sy = Math.min(fr.height - 1, Math.floor(((r * 2 + 1) * fr.height) / (rows * 2)));
      for (let c = 0; c < cols; c++) {
        const sx = Math.min(fr.width - 1, Math.floor(((c * 2 + 1) * fr.width) / (cols * 2)));
        const [vx, vy] = pixelToView(sx, sy, size, o);
        out.push({
          key: `${sx}_${sy}`,
          x: vx + 0.5,
          y: vy + 0.5,
          text: fromCelsius(rawToObjectC(fr.pixels[sy * fr.width + sx], src.rad), src.unit).toFixed(
            1,
          ),
        });
      }
    }
    return out;
  }, [choices.grid, fr, src.gridCols, src.gridRows, size, o, src.rad, src.unit]);

  const dims = computeExportDimensions(size.width, size.height, src.pipeline, choices);
  const framed = choices.colorbar || choices.infoBar;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const fmtInfo = IMAGE_META[choices.imageFormat];

  return (
    <div className="lv-ex-prev-wrap">
      <div
        className={`lv-ex-frame${choices.theme === "light" ? " light" : ""}${framed ? "" : " tight"}`}
        aria-hidden="true"
      >
        <div className={`lv-ex-main${choices.colorbar ? "" : " no-bar"}`}>
          <div className="lv-ex-thermal" style={{ aspectRatio: `${vs.width} / ${vs.height}` }}>
            <canvas ref={cvRef} width={vs.width} height={vs.height} />
            <svg
              className="st-ov"
              viewBox={`0 0 ${vs.width} ${vs.height}`}
              preserveAspectRatio="none"
            >
              {choices.hotCold && marks ? (
                <g>
                  <circle className="o" cx={marks.hot.x} cy={marks.hot.y} r={2.6} />
                  <circle className="w" cx={marks.hot.x} cy={marks.hot.y} r={2.6} />
                  <circle className="o" cx={marks.cold.x} cy={marks.cold.y} r={2.6} />
                  <circle className="w" cx={marks.cold.x} cy={marks.cold.y} r={2.6} />
                </g>
              ) : null}
              {choices.center && marks ? (
                <g>
                  <path
                    className="o"
                    d={`M${marks.center.x} ${marks.center.y - 3.5}v7M${marks.center.x - 3.5} ${marks.center.y}h7`}
                  />
                  <path
                    className="w"
                    d={`M${marks.center.x} ${marks.center.y - 3.5}v7M${marks.center.x - 3.5} ${marks.center.y}h7`}
                  />
                </g>
              ) : null}
              {gridPts.map((p) => (
                <circle key={p.key} className="dot" cx={p.x} cy={p.y} r={1.1} />
              ))}
              {activeRois.map(({ roi }) => {
                const g = geometryToView(roi.geometry, size, o);
                if (g.kind === "spot") {
                  const cx = g.x + 0.5;
                  const cy = g.y + 0.5;
                  const r = g.kernel >= 3 ? 3 : 2.2;
                  const t = r + 2.5;
                  const d = `M${cx} ${cy - t}v2.5M${cx} ${cy + r}v2.5M${cx - t} ${cy}h2.5M${cx + r} ${cy}h2.5`;
                  return (
                    <g key={roi.id}>
                      <circle className="o" cx={cx} cy={cy} r={r} />
                      <path className="o" d={d} />
                      <circle className="w" cx={cx} cy={cy} r={r} />
                      <path className="w" d={d} />
                    </g>
                  );
                }
                if (g.kind === "box") {
                  return (
                    <g key={roi.id}>
                      <rect className="o" x={g.x} y={g.y} width={g.w} height={g.h} />
                      <rect className="w" x={g.x} y={g.y} width={g.w} height={g.h} />
                    </g>
                  );
                }
                if (g.kind === "circle") {
                  return (
                    <g key={roi.id}>
                      <circle className="o" cx={g.cx + 0.5} cy={g.cy + 0.5} r={g.radius} />
                      <circle className="w" cx={g.cx + 0.5} cy={g.cy + 0.5} r={g.radius} />
                    </g>
                  );
                }
                if (g.kind === "polygon") {
                  const pts = g.points.map(([x, y]) => `${x + 0.5},${y + 0.5}`).join(" ");
                  return (
                    <g key={roi.id}>
                      <polygon className="o" points={pts} />
                      <polygon className="w" points={pts} />
                    </g>
                  );
                }
                const dash = g.kind === "delta" ? " dash" : "";
                const p = { x1: g.x0 + 0.5, y1: g.y0 + 0.5, x2: g.x1 + 0.5, y2: g.y1 + 0.5 };
                return (
                  <g key={roi.id}>
                    <line className="o" {...p} />
                    <line className={`w${dash}`} {...p} />
                  </g>
                );
              })}
            </svg>
            <div className="st-chips">
              {choices.hotCold && marks ? (
                <>
                  <span
                    className={`st-tag ${pointTagPlacement(marks.hot.x, marks.hot.y, vs.width, vs.height)}`}
                    style={{ left: pct(marks.hot.x, vs.width), top: pct(marks.hot.y, vs.height) }}
                  >
                    <span className="st-tri hot" />
                    {marks.hot.temp}
                  </span>
                  <span
                    className={`st-tag ${pointTagPlacement(marks.cold.x, marks.cold.y, vs.width, vs.height)}`}
                    style={{ left: pct(marks.cold.x, vs.width), top: pct(marks.cold.y, vs.height) }}
                  >
                    <span className="st-tri cold" />
                    {marks.cold.temp}
                  </span>
                </>
              ) : null}
              {choices.center && marks ? (
                <span
                  className="st-tag right"
                  style={{
                    left: pct(marks.center.x + 3.5, vs.width),
                    top: pct(marks.center.y, vs.height),
                  }}
                >
                  {marks.center.temp}
                </span>
              ) : null}
              {gridPts.map((p) => (
                <span
                  key={p.key}
                  className="st-tag grid"
                  style={{ left: pct(p.x, vs.width), top: pct(p.y, vs.height) }}
                >
                  {p.text}
                </span>
              ))}
              {fr
                ? activeRois.map(({ roi, idx }) => {
                    const vg = geometryToView(roi.geometry, size, o);
                    const a = labelAnchor(vg, vs);
                    const st = evaluateRoi(roi, fr.pixels, fr.width, fr.height, src.rad);
                    const val =
                      choices.roiDetail === "full"
                        ? previewFullReading(roi, st, src.unit)
                        : labelValue(roi, st, src.unit);
                    return (
                      <span
                        key={roi.id}
                        className={`st-tag${a.place === "below" ? " below" : ""}`}
                        style={{ left: pct(a.x, vs.width), top: pct(a.y, vs.height) }}
                      >
                        <span className="sd" style={{ background: roiColor(roi, idx) }} />
                        <span className="nm">{roi.label}</span>
                        {val}
                      </span>
                    );
                  })
                : null}
            </div>
          </div>

          {choices.colorbar ? (
            <div className={`lv-ex-cbar${choices.histogram ? "" : " no-hist"}`}>
              {choices.histogram ? (
                <svg className="hist-svg" viewBox="0 0 18 100" preserveAspectRatio="none">
                  {histPath ? <path d={histPath} /> : null}
                </svg>
              ) : null}
              <div
                className="grad"
                style={{ background: paletteGradientCss(src.palette, "to top") }}
              >
                {bands.map((b) => {
                  const low = b.band.mode === "above" ? loC : b.band.low_c;
                  const high = b.band.mode === "below" ? hiC : b.band.high_c;
                  const frac = (c: number) =>
                    Math.max(
                      0,
                      Math.min(1, (hi - objectCToRaw(c, src.rad)) / Math.max(1, hi - lo)),
                    );
                  const top = b.band.mode === "above" ? 0 : frac(high);
                  const bot = b.band.mode === "below" ? 1 : frac(low);
                  if (!(bot > top)) return null;
                  return (
                    <span
                      key={`${rgbCss(b.band.color)}-${top}`}
                      className="iso"
                      style={{
                        top: `${top * 100}%`,
                        height: `${(bot - top) * 100}%`,
                        borderColor: rgbCss(b.band.color),
                      }}
                    />
                  );
                })}
              </div>
              <div className="scale-col">
                <span className="end-lbl top">
                  {Number.isFinite(hiC) ? formatTemp(hiC, src.unit) : ""}
                </span>
                {ticks.map((t) => (
                  <span key={t.value} className="tick-lbl" style={{ top: `${t.frac * 100}%` }}>
                    {t.value}
                  </span>
                ))}
                <span className="end-lbl bot">
                  {Number.isFinite(loC) ? formatTemp(loC, src.unit) : ""}
                </span>
              </div>
            </div>
          ) : null}
        </div>

        {choices.infoBar ? (
          <div className="lv-ex-info">
            <span className="left">
              <strong>{src.captureTitle?.trim() || "DIY-Thermocam"}</strong>
              <span>
                {" · "}
                {src.palette.label} · {UPSCALER_LABEL[src.pipeline.upscaler]}
              </span>
            </span>
            <span className="meta-vals">
              <span>
                {Number.isFinite(loC) && Number.isFinite(hiC)
                  ? `${fromCelsius(loC, src.unit).toFixed(1)}–${formatTemp(hiC, src.unit)}`
                  : ""}
              </span>
              <span>ε {src.rad.emissivity.toFixed(2)}</span>
            </span>
          </div>
        ) : null}
      </div>

      <div className="lv-ex-prev-meta">
        <code>
          {dims.outW} × {dims.outH} px · {fmtInfo.note}
        </code>
        <span>{fmtInfo.meta}</span>
      </div>
    </div>
  );
}

const SM = { size: 14, strokeWidth: 1.75, "aria-hidden": true } as const;

export function ExportDialog({
  open,
  onOpenChange,
  api,
  toasts,
  source,
  recordings,
  hideVideo = false,
  dialogTitle,
  initialTab,
  initialVideoFrom,
  onCopyImage,
  platform,
  reportHeader,
  onReportHeaderChange,
  locale,
  now = () => new Date(),
}: ExportDialogProps): React.JSX.Element {
  const [c, setC] = useState<ExportChoices>(readChoices);
  const [busy, setBusy] = useState<{ label: string; pct: number | null } | null>(null);
  const [selectedRoiIds, setSelectedRoiIds] = useState<Set<string>>(() => new Set());
  const headerRef = useRef(reportHeader);
  headerRef.current = reportHeader;
  const sourceRef = useRef(source);
  sourceRef.current = source;

  useEffect(() => {
    if (!open) return;
    const stored = readChoices();
    const src = sourceRef.current();
    const visibleIds = new Set(src.rois.filter((r) => r.visible).map((r) => r.id));
    setSelectedRoiIds(visibleIds);
    const nextTab: ExportTab =
      initialTab ?? (hideVideo && stored.tab === "video" ? "image" : stored.tab);
    setC({
      ...stored,
      ...(headerRef.current ?? {}),
      tab: nextTab,
      ...(src.showHotCold !== undefined
        ? { hotCold: src.showHotCold, center: src.showHotCold }
        : {}),
      ...(src.showGrid !== undefined ? { grid: src.showGrid } : {}),
      ...(initialTab === "video" && initialVideoFrom ? { videoFrom: initialVideoFrom } : {}),
    });
  }, [open, initialTab, initialVideoFrom, hideVideo]);

  const update = (patch: Partial<ExportChoices>) => {
    setC((prev) => {
      const next = { ...prev, ...patch };
      writeChoices(next);
      return next;
    });
  };

  const toggleRoiId = (id: string) => {
    setSelectedRoiIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const src = open ? source() : null;
  const visibleRois = src ? src.rois.filter((r) => r.visible) : [];
  const hasSeries = Boolean(recordings.video?.regions && recordings.video.regions.length > 0);

  const videoFrom: ExportChoices["videoFrom"] =
    c.videoFrom === "video" && !recordings.video && recordings.timelapse
      ? "timelapse"
      : c.videoFrom === "timelapse" && !recordings.timelapse && recordings.video
        ? "video"
        : c.videoFrom;
  const choices = { ...c, videoFrom };

  const tabs: { id: ExportTab; label: string; icon: typeof Image }[] = [
    { id: "image", label: "Image", icon: Image },
    ...(!hideVideo ? [{ id: "video" as const, label: "Video", icon: Film }] : []),
    { id: "data", label: "Radiometric & Data", icon: Table },
    { id: "report", label: "Report", icon: File },
  ];

  const dataChoices = DATA_CHOICES.filter(
    (d) => (!d.recordingOnly || !hideVideo) && (!d.seriesOnly || hasSeries),
  );
  const activeDataKind: DataKind = dataChoices.some((d) => d.id === choices.data)
    ? choices.data
    : "tiff32";
  const effectiveChoices: ExportChoices = { ...choices, data: activeDataKind };

  const nothingToExport =
    (effectiveChoices.tab === "video" && !recordings.video && !recordings.timelapse) ||
    (effectiveChoices.tab === "data" &&
      (effectiveChoices.data === "frames" || effectiveChoices.data === "series-csv") &&
      !recordings.video) ||
    (effectiveChoices.tab !== "video" &&
      !(
        effectiveChoices.tab === "data" &&
        (effectiveChoices.data === "frames" || effectiveChoices.data === "series-csv")
      ) &&
      !src?.frame);

  const primaryLabel =
    effectiveChoices.tab === "image"
      ? IMAGE_META[effectiveChoices.imageFormat].btn
      : effectiveChoices.tab === "video"
        ? `Export ${effectiveChoices.videoFormat.toUpperCase()}…`
        : effectiveChoices.tab === "data"
          ? DATA_BTN[effectiveChoices.data].btn
          : "Export Report…";

  const run = async () => {
    const curSrc = source();
    const report =
      effectiveChoices.tab === "report"
        ? reportRequest(effectiveChoices, curSrc, now(), locale, selectedRoiIds)
        : null;
    const { req, label } =
      effectiveChoices.tab === "report"
        ? { req: {}, label: "the report" }
        : exportRequest(effectiveChoices, curSrc, recordings, selectedRoiIds);
    setBusy({ label, pct: null });
    let off: (() => void) | null = null;
    try {
      off = await api.onProgress((p) => {
        if (p.total && p.total > 0 && p.done !== undefined) {
          setBusy({ label, pct: Math.round((p.done / p.total) * 100) });
        }
      });
      let path: string;
      if (report) {
        onReportHeaderChange?.({ title: c.title, site: c.site, inspector: c.inspector });
        path = await api.exportReport(report);
      } else {
        path = await api.exportMedia(req);
      }
      toasts.show({
        tone: "ok",
        text: `Exported ${baseName(path)}`,
        actions: [
          { label: revealLabel(platform), onClick: () => void api.reveal(path).catch(() => {}) },
        ],
      });
      onOpenChange(false);
    } catch (err) {
      const e = commandError(err);
      if (e.kind !== "cancelled") {
        toasts.show({ tone: "error", text: `Couldn’t export ${label}: ${e.detail}` });
      }
    } finally {
      off?.();
      setBusy(null);
    }
  };

  const dims = src
    ? computeExportDimensions(
        src.frame?.width ?? 160,
        src.frame?.height ?? 120,
        src.pipeline,
        effectiveChoices,
      )
    : { thermalW: 3840, thermalH: 2880, outW: 3840, outH: 2880 };
  const framed = effectiveChoices.colorbar || effectiveChoices.infoBar;

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="st-scrim z-50" />
        <Dialog.Popup className="st-dialog lv-export z-50" style={{ width: 820 }}>
          <div className="dlg-h">
            <div className="dlg-t">
              <span className="dlg-ic">
                <Upload size={16} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <Dialog.Title>{dialogTitle ?? "Export"}</Dialog.Title>
            </div>
            <Dialog.Close className="st-icon-btn" aria-label="Close" disabled={Boolean(busy)}>
              <X size={16} strokeWidth={1.75} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="dlg-b">
            <div className="st-tabs" role="tablist" aria-label="What to export">
              {tabs.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    className="st-tab"
                    type="button"
                    role="tab"
                    aria-selected={effectiveChoices.tab === t.id}
                    tabIndex={effectiveChoices.tab === t.id ? 0 : -1}
                    onClick={() => update({ tab: t.id })}
                  >
                    <Icon {...SM} />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {effectiveChoices.tab === "image" && src ? (
              <div role="tabpanel" aria-label="Image" className="lv-export-image pro">
                <LiveExportPreview
                  src={src}
                  choices={effectiveChoices}
                  selectedRoiIds={selectedRoiIds}
                />
                <div className="lv-export-col">
                  <SettingRow
                    icon={FileImage}
                    title="Format"
                    control={
                      <Segmented
                        label="Format"
                        small
                        value={effectiveChoices.imageFormat}
                        onChange={(v) => update({ imageFormat: v })}
                        options={[
                          { id: "png", label: "PNG" },
                          { id: "jpg", label: "JPEG" },
                          { id: "tiff_rgb", label: "TIFF" },
                          { id: "webp", label: "WebP" },
                        ]}
                      />
                    }
                  />
                  <SettingRow
                    icon={Scaling}
                    title="Resolution"
                    value={`${dims.thermalW} × ${dims.thermalH} thermal`}
                    stacked
                    control={
                      <Segmented
                        label="Resolution"
                        small
                        full
                        value={normalizeImageSize(effectiveChoices.imageSize)}
                        onChange={(v) => update({ imageSize: v })}
                        options={IMAGE_SIZES}
                      />
                    }
                  />

                  <div className="lv-ex-divider" />
                  <div className="lv-ex-sec-h">Readings on image</div>

                  <SettingRow
                    icon={Tag}
                    title="Regions"
                    value={
                      visibleRois.length === 0
                        ? "None on screen"
                        : effectiveChoices.labels
                          ? `${selectedRoiIds.size} of ${visibleRois.length}`
                          : "Off"
                    }
                    control={
                      <Switch
                        label="Regions"
                        checked={effectiveChoices.labels}
                        disabled={visibleRois.length === 0}
                        onChange={(v) => update({ labels: v })}
                      />
                    }
                  />
                  {effectiveChoices.labels && visibleRois.length > 0 ? (
                    <div className="lv-ex-roi-block">
                      <fieldset
                        className="lv-ex-chips"
                        aria-label="Choose regions to export"
                        style={{ border: 0, margin: 0, padding: 0 }}
                      >
                        {visibleRois.map((roi) => {
                          const idx = src.rois.findIndex((x) => x.id === roi.id);
                          const pressed = selectedRoiIds.has(roi.id);
                          return (
                            <button
                              key={roi.id}
                              type="button"
                              className="lv-ex-rchip"
                              aria-pressed={pressed}
                              onClick={() => toggleRoiId(roi.id)}
                            >
                              <span className="dot" style={{ background: roiColor(roi, idx) }} />
                              {roi.label}
                            </button>
                          );
                        })}
                      </fieldset>
                      <div className="lv-ex-subrow">
                        <span>Region labels</span>
                        <Segmented
                          label="Region labels"
                          small
                          value={effectiveChoices.roiDetail}
                          onChange={(v) => update({ roiDetail: v })}
                          options={[
                            { id: "compact", label: "As on screen" },
                            { id: "full", label: "Min / Avg / Max" },
                          ]}
                        />
                      </div>
                    </div>
                  ) : null}

                  <SettingRow
                    icon={Flame}
                    title="Hot & cold points"
                    control={
                      <Switch
                        label="Hot & cold points"
                        checked={effectiveChoices.hotCold}
                        onChange={(v) => update({ hotCold: v })}
                      />
                    }
                  />
                  <SettingRow
                    icon={Crosshair}
                    title="Center reading"
                    control={
                      <Switch
                        label="Center reading"
                        checked={effectiveChoices.center}
                        onChange={(v) => update({ center: v })}
                      />
                    }
                  />
                  <SettingRow
                    icon={Grid3x3}
                    title="Temperature grid"
                    control={
                      <Switch
                        label="Temperature grid"
                        checked={effectiveChoices.grid}
                        onChange={(v) => update({ grid: v })}
                      />
                    }
                  />

                  <div className="lv-ex-divider" />
                  <div className="lv-ex-sec-h">Scale &amp; framing</div>

                  <SettingRow
                    icon={Ruler}
                    title="Color scale"
                    control={
                      <Switch
                        label="Color scale"
                        checked={effectiveChoices.colorbar}
                        onChange={(v) => update({ colorbar: v })}
                      />
                    }
                  />
                  {effectiveChoices.colorbar ? (
                    <div className="lv-ex-subrow">
                      <span>Include histogram</span>
                      <Switch
                        label="Include histogram"
                        checked={effectiveChoices.histogram}
                        onChange={(v) => update({ histogram: v })}
                      />
                    </div>
                  ) : null}
                  <SettingRow
                    icon={LayoutPanelTop}
                    title="Info bar"
                    control={
                      <Switch
                        label="Info bar"
                        checked={effectiveChoices.infoBar}
                        onChange={(v) => update({ infoBar: v })}
                      />
                    }
                  />
                  {framed ? (
                    <SettingRow
                      icon={Sun}
                      title="Canvas"
                      control={
                        <Segmented
                          label="Canvas"
                          small
                          value={effectiveChoices.theme}
                          onChange={(v) => update({ theme: v })}
                          options={[
                            { id: "dark", label: "Dark" },
                            { id: "light", label: "Light" },
                          ]}
                        />
                      }
                    />
                  ) : null}
                </div>
              </div>
            ) : effectiveChoices.tab === "video" ? (
              <div role="tabpanel" aria-label="Video" className="lv-export-col">
                <SettingRow
                  icon={Film}
                  title="Source"
                  desc={
                    !recordings.video && !recordings.timelapse
                      ? "Record a video or a time-lapse first, with Record."
                      : undefined
                  }
                  stacked
                  control={
                    <Segmented
                      label="Source"
                      value={videoFrom}
                      onChange={(v) => update({ videoFrom: v })}
                      options={[
                        {
                          id: "video",
                          label: recordings.video
                            ? `Last recording · ${durationShort(recordings.video.duration_ms)}`
                            : "Last recording",
                          icon: CircleDot,
                          disabled: !recordings.video,
                        },
                        {
                          id: "timelapse",
                          label: recordings.timelapse
                            ? `Time-lapse · ${recordings.timelapse.frames} frames`
                            : "Time-lapse",
                          icon: Clock,
                          disabled: !recordings.timelapse,
                        },
                      ]}
                    />
                  }
                />
                <SettingRow
                  icon={FileVideo}
                  title="Format"
                  control={
                    <Segmented
                      label="Format"
                      value={effectiveChoices.videoFormat}
                      onChange={(v) => update({ videoFormat: v })}
                      options={[
                        { id: "mp4", label: "MP4" },
                        { id: "gif", label: "GIF" },
                      ]}
                    />
                  }
                />
                <SettingRow
                  icon={Scaling}
                  title="Size"
                  control={
                    <Segmented
                      label="Size"
                      value={effectiveChoices.videoSize}
                      onChange={(v) => update({ videoSize: v })}
                      options={VIDEO_SIZES}
                    />
                  }
                />
              </div>
            ) : effectiveChoices.tab === "data" ? (
              <div role="tabpanel" aria-label="Radiometric & Data">
                <div className="lv-radio-list grid">
                  {dataChoices.map((d) => {
                    const Icon = d.icon;
                    const disabled =
                      (d.id === "frames" || d.id === "series-csv") && !recordings.video;
                    return (
                      <label key={d.id} className="lv-radio">
                        <input
                          type="radio"
                          name="export-data"
                          checked={effectiveChoices.data === d.id}
                          disabled={disabled}
                          onChange={() => update({ data: d.id })}
                        />
                        <span className="lv-radio-t">
                          <Icon {...SM} className="lv-radio-ic" />
                          {d.title}
                          {d.badge ? <span className="lv-ex-badge">{d.badge}</span> : null}
                        </span>
                        <span className="lv-radio-d">{d.detail}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div role="tabpanel" aria-label="Report" className="lv-export-col">
                <label className="st-field">
                  <span>Title</span>
                  <input
                    className="st-input"
                    value={c.title}
                    placeholder="Thermal inspection"
                    onChange={(e) => update({ title: e.target.value })}
                  />
                </label>
                <div className="st-two">
                  <label className="st-field">
                    <span>Site</span>
                    <input
                      className="st-input"
                      value={c.site}
                      onChange={(e) => update({ site: e.target.value })}
                    />
                  </label>
                  <label className="st-field">
                    <span>Inspected by</span>
                    <input
                      className="st-input"
                      value={c.inspector}
                      onChange={(e) => update({ inspector: e.target.value })}
                    />
                  </label>
                </div>
                <label className="st-field">
                  <span>Notes</span>
                  <textarea
                    className="st-input"
                    rows={3}
                    style={{ height: "auto", padding: "8px 9px", resize: "vertical" }}
                    value={c.notes}
                    onChange={(e) => update({ notes: e.target.value })}
                  />
                </label>
                <div className="st-field">
                  <span>Format</span>
                  <Segmented
                    label="Format"
                    value={c.reportFormat}
                    onChange={(v) => update({ reportFormat: v })}
                    options={[
                      { id: "html", label: "HTML", icon: Globe },
                      { id: "md", label: "Markdown", icon: FileCode },
                    ]}
                  />
                </div>
              </div>
            )}
          </div>
          <div className="dlg-f">
            {busy ? (
              <span className="lv-export-progress" role="status">
                {busy.pct === null
                  ? `Exporting ${busy.label}…`
                  : `Exporting ${busy.label} · ${busy.pct}%`}
                {busy.pct !== null ? (
                  <span className="tt-bar">
                    <i style={{ width: `${busy.pct}%` }} />
                  </span>
                ) : null}
              </span>
            ) : onCopyImage ? (
              <button
                className="tc-btn tc-btn-ghost"
                type="button"
                title="Copy image with your chosen overlays and resolution"
                onClick={() => onCopyImage(effectiveChoices, selectedRoiIds)}
              >
                <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
                Copy image
              </button>
            ) : (
              <span />
            )}
            <div className="st-row-actions">
              <button
                className="tc-btn tc-btn-ghost"
                type="button"
                disabled={Boolean(busy)}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </button>
              <button
                className="tc-btn tc-btn-primary"
                type="button"
                disabled={Boolean(busy) || nothingToExport}
                onClick={() => void run()}
              >
                {primaryLabel}
              </button>
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
