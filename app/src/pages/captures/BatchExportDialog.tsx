import { Dialog } from "@base-ui/react/dialog";
import {
  CircleCheck,
  Crosshair,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Globe,
  Heading,
  Image,
  type LucideIcon,
  MapPin,
  Radio,
  Ruler,
  Table,
  Tag,
  Upload,
  User,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  defaultExportChoices,
  type ExportChoices,
  type ExportSource,
  exportRequest,
  type ReportHeaderFields,
  reportDate,
} from "@/app/ExportDialog";
import { type Platform, revealLabel, type ToastStore } from "@/app/Toasts";
import type { CaptureItem, CaptureRef, SidecarLoad } from "@/lib/api/captures";
import { applyCorrection, type TempCorrection } from "@/lib/correction";
import type { ReportCapture, ReportRequest, ThermalFrame } from "@/lib/types";
import { commandError } from "@/lib/utils";
import { type BatchKind, batchPlan, type SummaryCapture, summaryCsv } from "./batchExport";
import { DEFAULT_MATERIAL, roiFromRegion } from "./edits";
import type { LibraryEntry } from "./Library";
import { formatTaken, parseCaptureName, systemLocale } from "./names";

/** What the batch export calls; tests pass stubs. */
export interface BatchExportApi {
  /** A folder to put the new export folder in; null when cancelled. */
  pickFolder(): Promise<string | null>;
  loadFirstFrame(item: CaptureItem): Promise<ThermalFrame>;
  sidecarLoad(ref: CaptureRef): Promise<SidecarLoad>;
  /** `cmd_export_media` with `output_path`. */
  exportMedia(req: Record<string, unknown>): Promise<string>;
  exportReport(req: ReportRequest): Promise<string>;
  saveFile(name: string, data: Uint8Array, mime: string, outputPath: string): Promise<string>;
  reveal(path: string): Promise<void>;
  openReport(path: string): Promise<void>;
}

type PictureSize = "native" | "full_hd1080p" | "uhd4k";

interface BatchChoices {
  kinds: BatchKind[];
  regions: "own" | "live";
  pictureFormat: "png" | "jpg";
  pictureSize: PictureSize;
  colorbar: boolean;
  labels: boolean;
  reportFormat: "html" | "md";
}

const DEFAULT_BATCH: BatchChoices = {
  kinds: ["pictures", "summary"],
  regions: "own",
  pictureFormat: "png",
  pictureSize: "full_hd1080p",
  colorbar: true,
  labels: true,
  reportFormat: "html",
};

const BATCH_KEY = "thermocam.batchExport";

function readBatch(): BatchChoices {
  try {
    const raw = JSON.parse(localStorage.getItem(BATCH_KEY) ?? "null");
    if (raw && typeof raw === "object") return { ...DEFAULT_BATCH, ...raw };
  } catch {
    // Storage unavailable: the defaults.
  }
  return { ...DEFAULT_BATCH, kinds: [...DEFAULT_BATCH.kinds] };
}

function writeBatch(c: BatchChoices): void {
  try {
    localStorage.setItem(BATCH_KEY, JSON.stringify(c));
  } catch {
    // Storage unavailable: choices last for this session.
  }
}

/** For tests: forget the remembered choices. */
export function resetBatchChoices(): void {
  try {
    localStorage.removeItem(BATCH_KEY);
  } catch {
    // Nothing to forget.
  }
}

const TILES: { id: BatchKind; label: string; title: string; icon: LucideIcon }[] = [
  { id: "pictures", label: "Pictures", title: "One picture per capture", icon: Image },
  {
    id: "temperatures",
    label: "Temperatures",
    title: "A CSV per capture, every pixel",
    icon: Table,
  },
  { id: "tiff", label: "TIFF", title: "Radiometric 16-bit TIFF, in kelvin", icon: FileImage },
  {
    id: "summary",
    label: "Summary",
    title: "One CSV: every capture and region",
    icon: FileSpreadsheet,
  },
  { id: "report", label: "Report", title: "One document for all captures", icon: FileText },
];

const SIZES: { id: PictureSize; label: string; title: string }[] = [
  { id: "native", label: "×4", title: "640 × 480, four pixels per sensor pixel" },
  { id: "full_hd1080p", label: "1080p", title: "1920 × 1080" },
  { id: "uhd4k", label: "4K", title: "3840 × 2160" },
];

const SM = { size: 14, strokeWidth: 1.75, "aria-hidden": true } as const;

/** "Box 1 and Spot 1", "Box 1, Box 2 and Spot 1". */
function listWords(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Pressed-or-not buttons in a segmented track, one value out of a few. */
function Seg<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: { id: T; label: string; title?: string; icon?: LucideIcon; disabled?: boolean }[];
  onChange: (v: T) => void;
  className?: string;
}): React.JSX.Element {
  return (
    <fieldset className={`st-seg sm${className ? ` ${className}` : ""}`} aria-label={label}>
      {options.map((o) => {
        const Icon = o.icon;
        return (
          <button
            key={o.id}
            type="button"
            title={o.title}
            aria-pressed={value === o.id}
            disabled={o.disabled}
            onClick={() => onChange(o.id)}
          >
            {Icon ? <Icon {...SM} /> : null}
            {o.label}
          </button>
        );
      })}
    </fieldset>
  );
}

function Row({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="st-row solo">
      <Icon size={15} strokeWidth={1.75} aria-hidden="true" className="st-row-ic" />
      <div className="st-row-txt">
        <span className="st-row-n">{title}</span>
      </div>
      <div className="st-row-ctl cp-bx-ctl">{children}</div>
    </div>
  );
}

export interface BatchExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The selected captures, in the order shown. */
  entries: LibraryEntry[];
  /** Card pictures, by capture id. */
  pictures: ReadonlyMap<string, string | null>;
  api: BatchExportApi;
  /** Live's display settings and regions, read when Export… is pressed. */
  live: () => ExportSource;
  reportHeader: ReportHeaderFields;
  onReportHeaderChange: (h: ReportHeaderFields) => void;
  toasts: ToastStore;
  platform?: Platform;
  locale?: string;
  now?: () => Date;
}

interface Progress {
  name: string;
  index: number;
  total: number;
}

/**
 * Export several captures at once (captures.html#batch-export): pictures, temperatures, TIFF, a
 * summary table and one report, into a new folder. Recordings are exported from their player.
 */
export function BatchExportDialog({
  open,
  onOpenChange,
  entries,
  pictures,
  api,
  live,
  reportHeader,
  onReportHeaderChange,
  toasts,
  platform,
  locale = systemLocale(),
  now = () => new Date(),
}: BatchExportDialogProps): React.JSX.Element {
  const [c, setC] = useState<BatchChoices>(readBatch);
  const [header, setHeader] = useState<ReportHeaderFields>(reportHeader);
  const [notes, setNotes] = useState("");
  const [progress, setProgress] = useState<Progress | null>(null);
  const stopRef = useRef(false);

  const headerRef = useRef(reportHeader);
  headerRef.current = reportHeader;
  useEffect(() => {
    if (!open) return;
    setC(readBatch());
    setHeader(headerRef.current);
    setNotes("");
    setProgress(null);
  }, [open]);

  const update = (patch: Partial<BatchChoices>) => {
    setC((prev) => {
      const next = { ...prev, ...patch };
      writeBatch(next);
      return next;
    });
  };
  const toggleKind = (k: BatchKind) =>
    update({ kinds: c.kinds.includes(k) ? c.kinds.filter((x) => x !== k) : [...c.kinds, k] });

  const captures = entries.filter((e) => e.item.kind === "snapshot");
  const skipped = entries.filter((e) => e.item.kind === "recording").length;
  const liveRois = open ? live().rois : [];
  const regions = c.regions === "live" && liveRois.length > 0 ? "live" : "own";
  const on = (k: BatchKind) => c.kinds.includes(k);
  const count = captures.length;
  const title = `Export ${count} ${count === 1 ? "capture" : "captures"}`;

  const run = async () => {
    const parent = await api.pickFolder();
    if (!parent) return;
    const src = live();
    const names = captures.map((e) => e.title);
    const plan = batchPlan({
      kinds: c.kinds,
      names,
      parent,
      pictureFormat: c.pictureFormat,
      reportFormat: c.reportFormat,
      reportTitle: header.title,
      now: now(),
    });
    if (on("report")) onReportHeaderChange(header);
    stopRef.current = false;
    const failed: { name: string; detail: string }[] = [];
    const summary: SummaryCapture[] = [];
    const reportCaptures: ReportCapture[] = [];
    let done = 0;
    let stopped = false;

    for (let i = 0; i < captures.length; i++) {
      if (stopRef.current) {
        stopped = true;
        break;
      }
      const e = captures[i];
      setProgress({ name: e.title, index: i + 1, total: captures.length });
      try {
        const frame = await api.loadFirstFrame(e.item);
        const { sidecar } = await api
          .sidecarLoad(e.item.ref)
          .catch((): SidecarLoad => ({ sidecar: null, quarantined: null }));
        const material = sidecar?.material ?? DEFAULT_MATERIAL;
        const correction = (sidecar as { correction?: TempCorrection | null } | null)?.correction;
        const cal = applyCorrection(frame, correction);
        const rad = {
          ...cal,
          emissivity: material.emissivity,
          reflected_temp_c: material.reflected_c,
          sensor_material: sidecar?.sensor_material ?? null,
        };
        const rois =
          regions === "live"
            ? src.rois
            : (sidecar?.regions ?? []).map((r, ri) => roiFromRegion(r, ri));
        // Live's display: palette, color scale, filters and turn; the capture's own readings.
        const capSrc: ExportSource = { ...src, frame, rad, rois };
        const base = defaultExportChoices();
        const choicesFor = (kind: "pictures" | "temperatures" | "tiff"): ExportChoices =>
          kind === "pictures"
            ? {
                ...base,
                tab: "image",
                imageFormat: c.pictureFormat,
                imageSize: c.pictureSize,
                colorbar: c.colorbar,
                labels: c.labels,
              }
            : { ...base, tab: "data", data: kind === "temperatures" ? "csv" : "tiff16" };
        for (const f of plan.files.filter((f) => f.capture === i)) {
          const { req } = exportRequest(choicesFor(f.kind), capSrc, {
            video: null,
            timelapse: null,
          });
          await api.exportMedia({ ...req, output_path: f.path });
        }
        // A named capture's time comes from the library (its file's time), not its name.
        const taken = e.taken ?? parseCaptureName(e.item.fileName).taken;
        const takenText = taken ? formatTaken(taken, locale) : "";
        summary.push({
          name: e.title,
          file: e.item.fileName,
          taken: takenText,
          frame,
          rad,
          rois,
        });
        const { req: shown } = exportRequest(
          { ...base, tab: "image", colorbar: true, labels: true },
          capSrc,
          { video: null, timelapse: null },
        );
        reportCaptures.push({
          name: e.title,
          taken: takenText,
          notes: sidecar?.notes.text ?? "",
          pixels: Array.from(frame.pixels),
          width: frame.width,
          height: frame.height,
          min_raw: shown.min_raw as number,
          max_raw: shown.max_raw as number,
          palette_id: src.palette.id,
          rad: shown.rad as ReportCapture["rad"],
          pipeline: shown.pipeline as ReportCapture["pipeline"],
          rois,
        });
        done++;
      } catch (err) {
        failed.push({ name: e.title, detail: commandError(err).detail });
      }
    }

    let reportPath: string | null = null;
    // The summary and the report each fail on their own: one failing never skips the other.
    try {
      if (!stopped && plan.summary && summary.length > 0) {
        const bytes = new TextEncoder().encode(summaryCsv(summary, src.unit));
        await api.saveFile("Summary.csv", bytes, "text/csv", plan.summary);
      }
    } catch (err) {
      failed.push({ name: "the summary", detail: commandError(err).detail });
    }
    try {
      if (!stopped && plan.report && reportCaptures.length > 0) {
        reportPath = await api.exportReport({
          output_path: plan.report,
          header: {
            title: header.title.trim(),
            site: header.site.trim(),
            inspector: header.inspector.trim(),
            date: reportDate(now(), locale),
            camera: "DIY-Thermocam",
            notes,
          },
          captures: reportCaptures,
          resolution: "full_hd1080p",
          show_colorbar: true,
          show_hud: true,
          unit: src.unit,
          format: c.reportFormat,
        });
      }
    } catch (err) {
      failed.push({ name: "the report", detail: commandError(err).detail });
    }

    setProgress(null);
    onOpenChange(false);
    const actions = [
      {
        label: revealLabel(platform),
        icon: FolderOpen,
        onClick: () => void api.reveal(plan.folder).catch(() => {}),
      },
      ...(reportPath
        ? [
            {
              label: "Open report",
              icon: FileText,
              onClick: () => void api.openReport(reportPath ?? "").catch(() => {}),
            },
          ]
        : []),
    ];
    const n = (k: number) => `${k} ${k === 1 ? "capture" : "captures"}`;
    if (done === 0 && failed.length > 0 && !stopped) {
      toasts.show({
        tone: "error",
        text: `Couldn’t export ${failed.map((f) => f.name).join(", ")}: ${failed[0].detail}`,
      });
      return;
    }
    const skippedText = failed.length
      ? ` · Couldn’t read ${failed.map((f) => f.name).join(", ")}`
      : "";
    toasts.show({
      tone: stopped || failed.length ? "info" : "ok",
      icon: "check",
      text: stopped
        ? `Stopped after ${n(done)} of ${count}${skippedText}`
        : `Exported ${n(done)}${skippedText}`,
      actions,
      dismissible: true,
    });
  };

  const busy = progress !== null;
  const rowsLive = liveRois.map((r) => r.label);

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="st-scrim z-50" />
        <Dialog.Popup className="st-dialog lv-export cp-bx z-50" style={{ width: 640 }}>
          <div className="dlg-h">
            <div className="dlg-t">
              <span className="dlg-ic">
                <Upload size={16} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <Dialog.Title>{title}</Dialog.Title>
            </div>
            {busy ? null : (
              <Dialog.Close className="st-icon-btn" aria-label="Close">
                <X size={16} strokeWidth={1.75} aria-hidden="true" />
              </Dialog.Close>
            )}
          </div>
          {progress ? (
            <>
              <div className="dlg-b cp-bx-progress">
                <div className="cp-bx-now">
                  <span>{progress.name}</span>
                  <span className="cp-bx-count">
                    {progress.index} / {progress.total}
                  </span>
                </div>
                <div
                  className="cp-bx-bar"
                  role="progressbar"
                  aria-label="Export progress"
                  aria-valuemin={0}
                  aria-valuemax={progress.total}
                  aria-valuenow={progress.index - 1}
                >
                  <span
                    className="fill"
                    style={{ width: `${((progress.index - 0.5) / progress.total) * 100}%` }}
                  />
                </div>
              </div>
              <div className="dlg-f">
                <span />
                <div className="st-row-actions">
                  <button
                    className="tc-btn tc-btn-ghost"
                    type="button"
                    onClick={() => {
                      stopRef.current = true;
                    }}
                  >
                    Stop
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="dlg-b cp-bx-body">
                <div className="cp-bx-top">
                  <ul className="cp-bx-thumbs" aria-label="The captures">
                    {captures.map((e) => {
                      const pic = pictures.get(e.item.id);
                      return (
                        <li key={e.item.id} className="cp-bx-thumb">
                          {pic ? (
                            <img className="pic" src={pic} alt="" />
                          ) : (
                            <span className="pic" />
                          )}
                          <span className="nm" title={e.title}>
                            {e.title}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  {skipped > 0 ? (
                    <span className="cp-bx-chip" title="Export recordings from their player">
                      <Film size={12} strokeWidth={1.75} aria-hidden="true" />
                      {skipped} {skipped === 1 ? "recording" : "recordings"} skipped
                    </span>
                  ) : null}
                </div>
                <fieldset className="cp-bx-tiles" aria-label="Save">
                  {TILES.map((t) => {
                    const Icon = t.icon;
                    return (
                      <button
                        key={t.id}
                        className="cp-bx-tile"
                        type="button"
                        aria-pressed={on(t.id)}
                        title={t.title}
                        onClick={() => toggleKind(t.id)}
                      >
                        <CircleCheck
                          size={14}
                          strokeWidth={1.75}
                          aria-hidden="true"
                          className="ck"
                        />
                        <Icon size={20} strokeWidth={1.75} aria-hidden="true" className="kind" />
                        {t.label}
                      </button>
                    );
                  })}
                </fieldset>
                <div className="st-rows-set">
                  <Row icon={Crosshair} title="Regions">
                    <Seg
                      label="Regions"
                      value={regions}
                      onChange={(v) => update({ regions: v })}
                      options={[
                        { id: "own", label: "Their own", title: "Each capture’s own regions" },
                        {
                          id: "live",
                          label: `Live’s · ${liveRois.length}`,
                          icon: Radio,
                          disabled: liveRois.length === 0,
                          title:
                            liveRois.length === 0
                              ? "Live has no regions"
                              : `${listWords(rowsLive)} from Live, on every capture`,
                        },
                      ]}
                    />
                  </Row>
                  {on("pictures") ? (
                    <Row icon={Image} title="Pictures">
                      <Seg
                        label="Picture format"
                        value={c.pictureFormat}
                        onChange={(v) => update({ pictureFormat: v })}
                        options={[
                          { id: "png", label: "PNG" },
                          { id: "jpg", label: "JPEG" },
                        ]}
                      />
                      <Seg
                        label="Picture size"
                        value={c.pictureSize}
                        onChange={(v) => update({ pictureSize: v })}
                        options={SIZES}
                      />
                      <fieldset className="st-seg sm cp-bx-icons" aria-label="On the pictures">
                        <button
                          type="button"
                          aria-pressed={c.colorbar}
                          aria-label="Temperature scale"
                          title="Temperature scale"
                          onClick={() => update({ colorbar: !c.colorbar })}
                        >
                          <Ruler {...SM} />
                        </button>
                        <button
                          type="button"
                          aria-pressed={c.labels}
                          aria-label="Measurements and labels"
                          title="Measurements and labels"
                          onClick={() => update({ labels: !c.labels })}
                        >
                          <Tag {...SM} />
                        </button>
                      </fieldset>
                    </Row>
                  ) : null}
                </div>
                {on("report") ? (
                  <fieldset className="cp-bx-sub" aria-label="Report">
                    <div className="cp-bx-sub-h">
                      <FileText {...SM} className="cp-bx-sub-ic" />
                      Report
                      <Seg
                        label="Report format"
                        className="end"
                        value={c.reportFormat}
                        onChange={(v) => update({ reportFormat: v })}
                        options={[
                          { id: "html", label: "HTML", icon: Globe },
                          { id: "md", label: "Markdown", icon: FileCode },
                        ]}
                      />
                    </div>
                    <div className="cp-bx-fields">
                      <span className="cp-iconin wide" title="Title">
                        <Heading {...SM} className="lead" />
                        <input
                          className="st-input"
                          aria-label="Title"
                          placeholder="Title"
                          value={header.title}
                          onChange={(ev) => setHeader({ ...header, title: ev.target.value })}
                        />
                      </span>
                      <span className="cp-iconin" title="Site">
                        <MapPin {...SM} className="lead" />
                        <input
                          className="st-input"
                          aria-label="Site"
                          placeholder="Site"
                          value={header.site}
                          onChange={(ev) => setHeader({ ...header, site: ev.target.value })}
                        />
                      </span>
                      <span className="cp-iconin" title="Inspected by">
                        <User {...SM} className="lead" />
                        <input
                          className="st-input"
                          aria-label="Inspected by"
                          placeholder="Inspected by"
                          value={header.inspector}
                          onChange={(ev) => setHeader({ ...header, inspector: ev.target.value })}
                        />
                      </span>
                      <textarea
                        className="st-input wide cp-bx-notes"
                        aria-label="Notes"
                        placeholder="Notes"
                        rows={2}
                        value={notes}
                        onChange={(ev) => setNotes(ev.target.value)}
                      />
                    </div>
                  </fieldset>
                ) : null}
              </div>
              <div className="dlg-f">
                <span />
                <div className="st-row-actions">
                  <button
                    className="tc-btn tc-btn-ghost"
                    type="button"
                    onClick={() => onOpenChange(false)}
                  >
                    Cancel
                  </button>
                  <button
                    className="tc-btn tc-btn-primary"
                    type="button"
                    disabled={count === 0 || c.kinds.length === 0}
                    onClick={() => void run()}
                  >
                    Export…
                  </button>
                </div>
              </div>
            </>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
