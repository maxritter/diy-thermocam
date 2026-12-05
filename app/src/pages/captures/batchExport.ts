import { evaluateRoi, fromCelsius, rawToObjectC, unitSymbol } from "@/lib/thermal";
import type { RadiometryParams, Roi, TempUnit, ThermalFrame } from "@/lib/types";

/**
 * Export several captures at once (captures.html#batch-export): what goes where. One new folder
 * in the chosen parent; with more than one kind of file, each per-capture kind (pictures,
 * temperatures, TIFF) gets its own sub-folder. The summary table and the report are single
 * files at the top of the new folder. File names follow the captures' names.
 */

export type BatchKind = "pictures" | "temperatures" | "tiff" | "summary" | "report";

export const BATCH_KINDS: readonly BatchKind[] = [
  "pictures",
  "temperatures",
  "tiff",
  "summary",
  "report",
];

/** Kinds that write one file per capture, with their sub-folder and extension. */
const PER_CAPTURE: Record<"pictures" | "temperatures" | "tiff", { folder: string }> = {
  pictures: { folder: "Pictures" },
  temperatures: { folder: "Temperatures" },
  tiff: { folder: "TIFF" },
};

export interface BatchPlanInput {
  kinds: readonly BatchKind[];
  /** The captures' names, in export order. */
  names: readonly string[];
  /** The folder the person chose. */
  parent: string;
  pictureFormat: "png" | "jpg";
  reportFormat: "html" | "md";
  reportTitle: string;
  now: Date;
}

export interface BatchFile {
  kind: "pictures" | "temperatures" | "tiff";
  capture: number;
  path: string;
}

export interface BatchPlan {
  /** The new folder everything goes in. */
  folder: string;
  files: BatchFile[];
  summary: string | null;
  report: string | null;
}

/** A name as a file name: characters no file system takes become a dash (Rust's twin). */
export function fileSafeName(name: string): string {
  const cleaned = Array.from(name.trim(), (ch) =>
    /[/\\:*?"<>|]/.test(ch) || ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? "-" : ch,
  )
    .join("")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  return cleaned || "Capture";
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** "Thermocam export 2026-12-05 10.20.14": sorts by date, and never collides in a minute. */
export function exportFolderName(now: Date): string {
  return `Thermocam export ${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(
    now.getDate(),
  )} ${pad2(now.getHours())}.${pad2(now.getMinutes())}.${pad2(now.getSeconds())}`;
}

/** The path separator the chosen folder uses. */
function separatorOf(path: string): string {
  return path.includes("\\") && !path.includes("/") ? "\\" : "/";
}

function join(sep: string, ...parts: string[]): string {
  return parts
    .map((p, i) => (i === 0 ? p.replace(/[/\\]+$/, "") : p))
    .filter((p) => p.length > 0)
    .join(sep);
}

/** Unique names within one folder: "House", "House 2", "House 3" (case does not count). */
function uniqueStems(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.map((n) => {
    const base = fileSafeName(n);
    let stem = base;
    for (let i = 2; seen.has(stem.toLowerCase()); i++) stem = `${base} ${i}`;
    seen.add(stem.toLowerCase());
    return stem;
  });
}

export function batchPlan(input: BatchPlanInput): BatchPlan {
  const sep = separatorOf(input.parent);
  const folder = join(sep, input.parent, exportFolderName(input.now));
  const kinds = BATCH_KINDS.filter((k) => input.kinds.includes(k));
  const nested = kinds.length > 1;
  const stems = uniqueStems(input.names);
  const files: BatchFile[] = [];
  for (const kind of kinds) {
    if (kind === "summary" || kind === "report") continue;
    const dir = nested ? join(sep, folder, PER_CAPTURE[kind].folder) : folder;
    const ext =
      kind === "pictures" ? input.pictureFormat : kind === "temperatures" ? "csv" : "tiff";
    stems.forEach((stem, capture) => {
      files.push({ kind, capture, path: join(sep, dir, `${stem}.${ext}`) });
    });
  }
  const title = input.reportTitle.trim();
  return {
    folder,
    files,
    summary: kinds.includes("summary") ? join(sep, folder, "Summary.csv") : null,
    report: kinds.includes("report")
      ? join(
          sep,
          folder,
          `${title ? fileSafeName(title) : "Thermal inspection"}.${input.reportFormat}`,
        )
      : null,
  };
}

// ---------- The summary table ----------

export interface SummaryCapture {
  name: string;
  file: string;
  /** When it was taken, for people; may be empty. */
  taken: string;
  frame: ThermalFrame;
  rad: RadiometryParams;
  rois: Roi[];
}

function csvCell(s: string): string {
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function num(c: number, unit: TempUnit): string {
  return Number.isFinite(c) ? fromCelsius(c, unit).toFixed(2) : "";
}

/**
 * One CSV for every capture and region: a row for the whole image (hottest and coldest), then a
 * row per region with its lowest, average and highest reading.
 */
export function summaryCsv(captures: readonly SummaryCapture[], unit: TempUnit): string {
  const u = unitSymbol(unit);
  const lines = [`capture,file,taken,region,min ${u},avg ${u},max ${u}`];
  for (const c of captures) {
    const { frame, rad } = c;
    let sum = 0;
    for (let i = 0; i < frame.pixels.length; i++) sum += frame.pixels[i];
    const mean = sum / Math.max(1, frame.pixels.length);
    const head = [csvCell(c.name), csvCell(c.file), csvCell(c.taken)].join(",");
    lines.push(
      `${head},Whole image,${num(rawToObjectC(frame.min_raw, rad), unit)},${num(
        rawToObjectC(mean, rad),
        unit,
      )},${num(rawToObjectC(frame.max_raw, rad), unit)}`,
    );
    for (const r of c.rois) {
      const s = evaluateRoi(r, frame.pixels, frame.width, frame.height, rad);
      if (s.pixel_count === 0) continue;
      lines.push(
        `${head},${csvCell(r.label)},${num(s.min_c, unit)},${num(s.mean_c, unit)},${num(
          s.max_c,
          unit,
        )}`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}
