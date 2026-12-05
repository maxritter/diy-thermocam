import { Popover } from "@base-ui/react/popover";
import {
  Camera,
  ChevronDown,
  Clock,
  PanelRight,
  Pause,
  Play,
  Share,
  Square,
  Tag,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Segmented } from "@/app/ui/Segmented";
import { capturesApi } from "@/lib/api/captures";
import { cleanCaptureName, MAX_NAME_CHARS, nextCaptureStem } from "@/lib/captureNames";
import type { CaptureNaming as CaptureNamingMode } from "@/lib/settings";
import type { CaptureActions } from "./captureActions";
import { type LiveConnection, useRecorder } from "./RecordingBar";

const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
const SM = { size: 14, strokeWidth: 1.75, "aria-hidden": true } as const;

/** The Record menu's intervals, in the order drawn (`live.html#menus`). */
export const TIMELAPSE_INTERVALS: { label: string; ms: number }[] = [
  { label: "5 seconds", ms: 5_000 },
  { label: "1 second", ms: 1_000 },
  { label: "2 seconds", ms: 2_000 },
  { label: "10 seconds", ms: 10_000 },
  { label: "30 seconds", ms: 30_000 },
  { label: "1 minute", ms: 60_000 },
];

export interface CaptureBarProps {
  actions: CaptureActions;
  streaming: boolean;
  connection: LiveConnection;
  panelHidden: boolean;
  onTogglePause: () => void;
  onCalibrate: () => void;
  onExport: () => void;
  onTogglePanel: () => void;
  /** Change… beside "Save to" in the Record menu: the Captures folder. */
  onChangeFolder?: () => void;
  /** How captures are named; without it the bar has no name button. */
  naming?: CaptureNaming;
}

/** Captures named by date and time, or "Kitchen 001", "Kitchen 002", … (`live.html#names`). */
export interface CaptureNaming {
  mode: CaptureNamingMode;
  /** The typed name, kept while naming by date and time. */
  name: string;
  onChange: (next: { mode: CaptureNamingMode; name: string }) => void;
  /** The Captures folder, whose highest number the next name continues after. */
  capturesDir: string | null;
  /** The file and folder names in the Captures folder (default: Studio's Captures listing). */
  listNames?: () => Promise<readonly string[]>;
}

function parentDir(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i > 0 ? path.slice(0, i) : path;
}

async function listCapturesFolder(capturesDir: string | null): Promise<readonly string[]> {
  // Rust numbers from every name in the folder; the Captures listing hides edits whose
  // capture is gone, so it could preview "Kitchen 009" while Rust writes "Kitchen 010".
  const raw = await capturesApi.captureFolderNames();
  if (raw) return raw;
  const items = await capturesApi.listComputer();
  return items.flatMap((i) =>
    i.ref.kind === "local" && (!capturesDir || parentDir(i.ref.path) === capturesDir)
      ? [i.fileName]
      : [],
  );
}

/** The names already in the Captures folder, read again after every capture. */
function useCapturesNames(
  enabled: boolean,
  naming: CaptureNaming,
  actions: CaptureActions,
): [readonly string[], () => void] {
  const [names, setNames] = useState<readonly string[]>([]);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => actions.subscribeSaved(refresh), [actions, refresh]);
  const { capturesDir, listNames } = naming;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` asks for a fresh listing.
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void (listNames ? listNames() : listCapturesFolder(capturesDir))
      .then((list) => active && setNames(list))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [enabled, capturesDir, listNames, version]);
  return [names, refresh];
}

/** The tag button left of Snapshot and its popover: Name or Date and time, and the next name. */
function CaptureNameButton({
  naming,
  actions,
}: {
  naming: CaptureNaming;
  actions: CaptureActions;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const named = naming.mode === "name" && cleanCaptureName(naming.name) !== "";
  const [existing, refresh] = useCapturesNames(named || open, naming, actions);
  // Date and time: the stamp a capture taken now gets, kept current while the popover shows.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!open || named) return;
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, [open, named]);
  const next = nextCaptureStem(existing, named ? naming.name : null, now);

  const choose = (mode: CaptureNamingMode) => {
    naming.onChange({ mode, name: naming.name });
    if (mode === "name") requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) refresh();
      }}
    >
      <Popover.Trigger
        className={named ? "tc-btn tc-btn-ghost lv-name" : "st-icon-btn"}
        aria-label={named ? `Capture names: next ${next}` : "Capture names"}
        title="Capture names"
      >
        <Tag {...ICON} />
        {named ? <span className="lv-name-next">{next}</span> : null}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
          <Popover.Popup className="st-pop lv-name-pop" aria-label="Capture names">
            <div className="pop-row">
              <Segmented<CaptureNamingMode>
                label="Name captures"
                value={naming.mode}
                full
                small
                options={[
                  { id: "name", label: "Name", icon: Tag },
                  { id: "time", label: "Date and time", icon: Clock },
                ]}
                onChange={choose}
              />
            </div>
            {naming.mode === "name" ? (
              <div className="pop-row">
                <input
                  ref={inputRef}
                  className="st-input"
                  aria-label="Capture name"
                  placeholder="Kitchen"
                  maxLength={MAX_NAME_CHARS}
                  value={naming.name}
                  onChange={(e) => naming.onChange({ mode: "name", name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setOpen(false);
                  }}
                />
              </div>
            ) : null}
            <div className="pop-row lv-name-line">
              <span>Next</span>
              <b>{next}.DAT</b>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function RecordMenu({
  actions,
  disabled,
  onChangeFolder,
}: {
  actions: CaptureActions;
  disabled: boolean;
  onChangeFolder?: () => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [intervalMs, setIntervalMs] = useState(TIMELAPSE_INTERVALS[0].ms);
  const sub = { display: "block", color: "var(--tc-text-muted)", fontSize: 12 } as const;
  return (
    <div className="st-splitbtn">
      <button
        className="tc-btn"
        type="button"
        disabled={disabled}
        onClick={() => void actions.recorder.startVideo()}
      >
        <span className="st-rec-dot" aria-hidden="true" />
        Record
      </button>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          className="tc-btn"
          aria-label="Recording options"
          aria-haspopup="menu"
          disabled={disabled}
        >
          <ChevronDown {...SM} />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
            <Popover.Popup className="st-pop" aria-label="Recording options">
              <button
                className="item"
                type="button"
                onClick={() => {
                  setOpen(false);
                  void actions.recorder.startVideo();
                }}
              >
                <span className="st-rec-dot" aria-hidden="true" />
                <span>
                  Record video
                  <span className="sub">
                    Every frame with full temperatures, for as long as there is disk space
                  </span>
                </span>
                <span className="end st-kbd">R</span>
              </button>
              <hr />
              <div className="pop-h">Time-lapse</div>
              <div className="pop-row">
                <span>One capture every</span>
                <select
                  className="st-select"
                  style={{ width: 118 }}
                  aria-label="Time-lapse interval"
                  value={intervalMs}
                  onChange={(e) => setIntervalMs(Number(e.target.value))}
                >
                  {TIMELAPSE_INTERVALS.map((o) => (
                    <option key={o.ms} value={o.ms}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="pop-row">
                <span style={{ minWidth: 0 }}>
                  Save to
                  <span
                    style={{
                      ...sub,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Captures (this computer)
                  </span>
                </span>
                {onChangeFolder ? (
                  <button
                    className="tc-btn tc-btn-sm"
                    type="button"
                    aria-label="Change the Captures folder"
                    onClick={() => {
                      setOpen(false);
                      onChangeFolder();
                    }}
                  >
                    Change…
                  </button>
                ) : null}
              </div>
              <div className="pop-row">
                <button
                  className="tc-btn tc-btn-sm"
                  type="button"
                  style={{ width: "100%" }}
                  onClick={() => {
                    setOpen(false);
                    void actions.recorder.startTimelapse(intervalMs);
                  }}
                >
                  <Clock {...SM} />
                  Start time-lapse
                </button>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

/** The right of the bar above the image: Pause, Calibrate, Snapshot, Record and Export. */
export function CaptureBar({
  actions,
  streaming,
  connection,
  panelHidden,
  onTogglePause,
  onCalibrate,
  onExport,
  onTogglePanel,
  onChangeFolder,
  naming,
}: CaptureBarProps): React.JSX.Element | null {
  const rec = useRecorder(actions.recorder);
  if (connection === "none") return null;

  const recording = rec.mode === "recording" || (rec.mode === "starting" && !rec.timelapse);
  const timelapse = rec.mode === "timelapse" || (rec.mode === "starting" && rec.timelapse);
  const lost = connection === "lost";
  // The recording clock or time-lapse badge needs room: narrow bars then show icons only.
  const compact = rec.mode === "idle" ? "" : " lv-compact";

  const panelToggle = (
    <button
      className="st-icon-btn"
      type="button"
      aria-label={panelHidden ? "Show side panel" : "Hide side panel"}
      aria-pressed={panelHidden}
      title="Hide side panel · ⌘\"
      onClick={onTogglePanel}
    >
      <PanelRight {...ICON} />
    </button>
  );

  const stopButton = recording ? (
    <button
      className="tc-btn tc-btn-danger"
      type="button"
      disabled={rec.mode === "starting"}
      onClick={() => void actions.recorder.stop()}
    >
      <Square {...ICON} />
      Stop recording
    </button>
  ) : timelapse ? (
    <button
      className="tc-btn tc-btn-danger"
      type="button"
      disabled={rec.mode === "starting"}
      onClick={() => void actions.recorder.stop()}
    >
      <Square {...ICON} />
      Stop time-lapse
    </button>
  ) : null;

  return (
    <>
      {lost ? null : (
        <>
          {streaming ? (
            <button
              className={`tc-btn tc-btn-ghost${compact}`}
              type="button"
              aria-label="Pause"
              title="Pause · K"
              disabled={recording}
              onClick={onTogglePause}
            >
              <Pause {...ICON} />
              <span className="lv-lbl">Pause</span>
            </button>
          ) : (
            <button className="tc-btn" type="button" disabled={recording} onClick={onTogglePause}>
              <Play {...ICON} />
              Resume
            </button>
          )}
          <button
            className={`tc-btn tc-btn-ghost${compact}`}
            type="button"
            aria-label="Calibrate"
            disabled={recording}
            title="Closes the shutter for a moment to even out the image"
            onClick={onCalibrate}
          >
            <Zap {...ICON} />
            <span className="lv-lbl">Calibrate</span>
          </button>
          <span className="st-vsep" aria-hidden="true" />
        </>
      )}
      {naming ? <CaptureNameButton naming={naming} actions={actions} /> : null}
      <button
        className="tc-btn tc-btn-primary"
        type="button"
        onClick={() => void actions.snapshot()}
      >
        <Camera {...ICON} />
        Snapshot
      </button>
      {stopButton ??
        (lost ? null : (
          <RecordMenu actions={actions} disabled={!streaming} onChangeFolder={onChangeFolder} />
        ))}
      <button
        className={`tc-btn${compact}`}
        type="button"
        aria-label="Export…"
        title="Export… · ⌘E"
        disabled={recording}
        onClick={onExport}
      >
        <Share {...ICON} />
        <span className="lv-lbl">Export…</span>
      </button>
      {panelToggle}
    </>
  );
}
