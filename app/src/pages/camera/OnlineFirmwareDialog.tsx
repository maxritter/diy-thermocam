import { Dialog } from "@base-ui/react/dialog";
import {
  CheckCircle2,
  CircuitBoard,
  Download,
  FileCode2,
  LoaderCircle,
  TriangleAlert,
  X,
} from "lucide-react";
import { ReleaseNotes } from "@/app/ReleaseNotes";
import { cameraApi } from "@/lib/api/camera";
import { type CameraFirmwareState, cameraModelLabel } from "@/lib/cameraFirmwareUpdater";

export interface OnlineFirmwareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: CameraFirmwareState;
  hwVersion: number | null;
  onCheckAgain: () => void;
  onDownloadAndFlash: () => void;
  onChooseCustomHex: () => void;
}

function dialogTitle(state: CameraFirmwareState): string {
  switch (state.kind) {
    case "checking":
      return "Checking for camera firmware…";
    case "available":
      return "Update camera firmware";
    case "downloading":
      return `Downloading Firmware ${state.info.latest_version}…`;
    case "up_to_date":
      return "Camera firmware is up to date";
    case "error":
      return "Could not check for firmware updates";
    default:
      return "Camera firmware";
  }
}

export function OnlineFirmwareDialog({
  open,
  onOpenChange,
  state,
  hwVersion,
  onCheckAgain,
  onDownloadAndFlash,
  onChooseCustomHex,
}: OnlineFirmwareDialogProps): React.JSX.Element {
  const model = cameraModelLabel(hwVersion);
  const closable = state.kind !== "downloading";

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !closable) return;
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="st-scrim z-50" />
        <Dialog.Popup
          className="st-dialog cm-dialog z-50"
          style={{ width: 500 }}
          role={state.kind === "error" ? "alertdialog" : "dialog"}
        >
          <div className="dlg-h">
            <div className="dlg-t">
              <span className="dlg-ic">
                <CircuitBoard size={16} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <Dialog.Title>{dialogTitle(state)}</Dialog.Title>
            </div>
            {closable ? (
              <Dialog.Close className="st-icon-btn" aria-label="Close">
                <X size={16} strokeWidth={1.75} aria-hidden="true" />
              </Dialog.Close>
            ) : null}
          </div>

          <div className="dlg-b">
            {state.kind === "checking" || state.kind === "idle" ? (
              <div className="st-upd-checking">
                <LoaderCircle size={16} className="st-spin" aria-hidden="true" />
                <span>Checking GitHub Releases for the latest {model} firmware…</span>
              </div>
            ) : null}

            {state.kind === "available" ? (
              <>
                <div className="st-upd-ver-row">
                  <span className="st-upd-chip">{state.info.current_version}</span>
                  <span className="st-upd-arrow" aria-hidden="true">
                    →
                  </span>
                  <span className="st-upd-chip is-new">{state.info.latest_version}</span>
                  <span className="st-upd-meta">
                    {state.info.board_label} · <code>{state.info.asset_name}</code>
                  </span>
                </div>

                {state.info.notes ? (
                  <ReleaseNotes
                    markdown={state.info.notes}
                    label="Firmware release notes"
                    onOpenLink={(url) => void cameraApi.openUrl(url)}
                  />
                ) : (
                  <p className="st-upd-copy">
                    Firmware {state.info.latest_version} is available for your {model}.
                  </p>
                )}

                <div className="st-upd-banner is-info">
                  <span>
                    The live image stops during the update. Studio downloads{" "}
                    <code>{state.info.asset_name}</code>, verifies its SHA-256 checksum and Teensy
                    board match, then flashes the camera. Keep the camera plugged in until it
                    restarts.
                  </span>
                </div>
              </>
            ) : null}

            {state.kind === "downloading" ? (
              <>
                <p className="st-upd-copy">
                  Fetching <code>{state.info.asset_name}</code> and verifying SHA-256 against{" "}
                  <code>SHA256SUMS.txt</code> from GitHub Releases…
                </p>
                <div className="st-upd-track" role="progressbar" aria-label="Downloading firmware">
                  <div className="st-upd-fill is-indeterminate" />
                </div>
                <p className="st-upd-copy">Nothing has been sent to the camera yet.</p>
              </>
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
                  Your {model} is running the latest firmware ({state.info.current_version}).
                </span>
              </div>
            ) : null}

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
            {state.kind === "downloading" ? (
              <span className="muted">Verifying downloaded firmware…</span>
            ) : (
              <>
                <button type="button" className="tc-btn tc-btn-ghost" onClick={onChooseCustomHex}>
                  <FileCode2 size={14} strokeWidth={1.75} aria-hidden="true" />
                  Flash custom .hex…
                </button>
                <div className="st-upd-actions">
                  {state.kind === "available" ? (
                    <>
                      <button type="button" className="tc-btn" onClick={() => onOpenChange(false)}>
                        Later
                      </button>
                      <button
                        type="button"
                        className="tc-btn tc-btn-primary"
                        onClick={onDownloadAndFlash}
                      >
                        <Download size={14} strokeWidth={1.75} aria-hidden="true" />
                        Download &amp; Flash {state.info.latest_version}
                      </button>
                    </>
                  ) : state.kind === "error" ? (
                    <button type="button" className="tc-btn tc-btn-primary" onClick={onCheckAgain}>
                      Try again
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="tc-btn tc-btn-primary"
                      onClick={() => onOpenChange(false)}
                    >
                      Close
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
