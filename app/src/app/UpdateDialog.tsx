import { Dialog } from "@base-ui/react/dialog";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import { type AppUpdaterState, formatBytesMb, STUDIO_RELEASES_URL } from "@/lib/appUpdater";
import { reportDate } from "./ExportDialog";
import { ReleaseNotes } from "./ReleaseNotes";

export interface UpdateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: AppUpdaterState;
  /** True while recording, time-lapse, or camera firmware flashing is active. */
  busy: boolean;
  onCheckAgain: () => void;
  onDownload: () => void;
  onRestart: () => void;
  onOpenReleases: (url: string) => void;
}

/** "5 Dec 2026": day first, like the Captures library and reports. */
export function formatPublishedDate(raw: string | null, locale?: string): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return reportDate(d, locale);
}

function dialogTitle(state: AppUpdaterState): string {
  switch (state.kind) {
    case "checking":
      return "Checking for updates…";
    case "available":
      return "Update available";
    case "downloading":
      return "Downloading update…";
    case "ready":
      return "Ready to restart";
    case "up_to_date":
      return "Studio is up to date";
    case "unsupported":
      return "Updates";
    case "error":
      return "Update check failed";
    default:
      return "Check for updates";
  }
}

export function UpdateDialog({
  open,
  onOpenChange,
  state,
  busy,
  onCheckAgain,
  onDownload,
  onRestart,
  onOpenReleases,
}: UpdateDialogProps): React.JSX.Element {
  const pct =
    state.kind === "downloading" && state.totalBytes && state.totalBytes > 0
      ? Math.min(100, Math.round((state.downloadedBytes / state.totalBytes) * 100))
      : null;

  const pubDate = state.kind === "available" ? formatPublishedDate(state.date) : null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="st-scrim z-50" />
        <Dialog.Popup className="st-dialog z-50" style={{ width: 460 }}>
          <div className="dlg-h">
            <Dialog.Title>{dialogTitle(state)}</Dialog.Title>
            <Dialog.Close className="st-icon-btn" aria-label="Close">
              <X size={16} strokeWidth={1.75} aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="dlg-b">
            {state.kind === "checking" || state.kind === "idle" ? (
              <div className="st-upd-checking">
                <LoaderCircle size={16} className="st-spin" aria-hidden="true" />
                <span>Checking GitHub Releases for a newer signed Studio build…</span>
              </div>
            ) : null}

            {state.kind === "available" ? (
              <>
                <div className="st-upd-ver-row">
                  <span className="st-upd-chip">{state.currentVersion}</span>
                  <span className="st-upd-arrow" aria-hidden="true">
                    →
                  </span>
                  <span className="st-upd-chip is-new">{state.version}</span>
                  <span className="st-upd-meta">
                    Signed release{pubDate ? ` · ${pubDate}` : ""}
                  </span>
                </div>
                {state.body ? (
                  <ReleaseNotes
                    markdown={state.body}
                    label="Release notes"
                    onOpenLink={onOpenReleases}
                  />
                ) : (
                  <p className="st-upd-copy">
                    DIY-Thermocam Studio {state.version} is ready to download and install.
                  </p>
                )}
              </>
            ) : null}

            {state.kind === "downloading" ? (
              <>
                <p className="st-upd-copy">
                  Downloading and verifying signed package for Studio {state.version}.
                </p>
                <div
                  className="st-upd-track"
                  role="progressbar"
                  aria-label="Download progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct ?? undefined}
                >
                  <div
                    className={`st-upd-fill${pct === null ? " is-indeterminate" : ""}`}
                    style={pct !== null ? { width: `${pct}%` } : undefined}
                  />
                </div>
                <div className="st-upd-prog-meta">
                  <span>
                    {state.totalBytes
                      ? `${formatBytesMb(state.downloadedBytes)} / ${formatBytesMb(state.totalBytes)}`
                      : formatBytesMb(state.downloadedBytes)}
                  </span>
                  <span>{pct !== null ? `${pct}%` : "Downloading…"}</span>
                </div>
              </>
            ) : null}

            {state.kind === "ready" ? (
              busy ? (
                <div className="st-upd-banner is-warn" role="status">
                  <TriangleAlert
                    size={16}
                    strokeWidth={1.75}
                    className="st-upd-banner-ic"
                    aria-hidden="true"
                  />
                  <span>
                    A recording or firmware update is in progress. Stop it first before restarting
                    Studio so no data is lost.
                  </span>
                </div>
              ) : (
                <div className="st-upd-banner is-ok" role="status">
                  <CheckCircle2
                    size={16}
                    strokeWidth={1.75}
                    className="st-upd-banner-ic"
                    aria-hidden="true"
                  />
                  <span>
                    Studio {state.version} has been downloaded and verified. Restart Studio to
                    finish installing the update.
                  </span>
                </div>
              )
            ) : null}

            {state.kind === "up_to_date" ? (
              <div className="st-upd-banner is-ok" role="status">
                <CheckCircle2
                  size={16}
                  strokeWidth={1.75}
                  className="st-upd-banner-ic"
                  aria-hidden="true"
                />
                <span>
                  You are running the latest version of DIY-Thermocam Studio ({state.currentVersion}
                  ).
                </span>
              </div>
            ) : null}

            {state.kind === "unsupported" ? <p className="st-upd-copy">{state.reason}</p> : null}

            {state.kind === "error" ? (
              <div className="st-upd-banner is-err" role="alert">
                <TriangleAlert
                  size={16}
                  strokeWidth={1.75}
                  className="st-upd-banner-ic"
                  aria-hidden="true"
                />
                <span>{state.message}</span>
              </div>
            ) : null}
          </div>

          <div className="dlg-f">
            {state.kind === "available" ? (
              <>
                <span className="muted" />
                <div className="st-upd-actions">
                  <button className="tc-btn" type="button" onClick={() => onOpenChange(false)}>
                    Later
                  </button>
                  <button className="tc-btn tc-btn-primary" type="button" onClick={onDownload}>
                    <Download size={14} strokeWidth={1.75} aria-hidden="true" />
                    Download &amp; Install
                  </button>
                </div>
              </>
            ) : state.kind === "downloading" ? (
              <>
                <span className="muted">You can keep using Studio while it downloads.</span>
                <button className="tc-btn tc-btn-primary" type="button" disabled>
                  Downloading…
                </button>
              </>
            ) : state.kind === "ready" ? (
              <>
                <span className="muted" />
                <div className="st-upd-actions">
                  <button className="tc-btn" type="button" onClick={() => onOpenChange(false)}>
                    Later
                  </button>
                  <button
                    className="tc-btn tc-btn-primary"
                    type="button"
                    disabled={busy}
                    onClick={onRestart}
                  >
                    <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
                    Restart Studio
                  </button>
                </div>
              </>
            ) : state.kind === "error" ? (
              <>
                <button
                  className="tc-btn"
                  type="button"
                  onClick={() => onOpenReleases(STUDIO_RELEASES_URL)}
                >
                  <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
                  Open Releases
                </button>
                <button className="tc-btn tc-btn-primary" type="button" onClick={onCheckAgain}>
                  Try again
                </button>
              </>
            ) : state.kind === "unsupported" ? (
              <>
                <button
                  className="tc-btn"
                  type="button"
                  onClick={() => onOpenReleases(STUDIO_RELEASES_URL)}
                >
                  <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
                  Open Releases
                </button>
                <button
                  className="tc-btn tc-btn-primary"
                  type="button"
                  onClick={() => onOpenChange(false)}
                >
                  Close
                </button>
              </>
            ) : (
              <>
                <span className="muted" />
                <button
                  className="tc-btn tc-btn-primary"
                  type="button"
                  onClick={() => onOpenChange(false)}
                >
                  Close
                </button>
              </>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
