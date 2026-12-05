import {
  Blend,
  Contrast,
  Layers,
  Move,
  RefreshCw,
  ScanLine,
  Settings,
  Undo2,
  Video,
  VideoOff,
  Webcam,
} from "lucide-react";
import { Group } from "@/app/ui/Group";
import { Segmented } from "@/app/ui/Segmented";
import { SettingRow } from "@/app/ui/SettingRow";
import type { WebcamMode, WebcamSettings } from "@/lib/webcam";
import { Switch } from "./fields";
import type { WebcamDevice, WebcamStatus } from "./useWebcam";

const SM = { size: 14, strokeWidth: 1.75, "aria-hidden": true } as const;

export interface WebcamControls {
  on: boolean;
  status: WebcamStatus;
  devices: WebcamDevice[];
  activeId: string | null;
  settings: WebcamSettings;
  lining: boolean;
  onToggle: (on: boolean) => void;
  onSettings: (patch: Partial<WebcamSettings>) => void;
  onLineUp: () => void;
  onResetLineUp: () => void;
  /** Opens the system's camera setting; absent where the system has none to open. */
  onOpenPrivacy?: () => void;
}

/**
 * Webcam (`live.html#webcam`): a webcam's picture blended with the thermal image, or its
 * outlines. Display only.
 */
export function WebcamGroup({ c }: { c: WebcamControls }): React.JSX.Element {
  const s = c.settings;
  const strength = Math.round(s.strength * 100);
  const showing = c.on && c.status !== "denied" && c.status !== "missing";
  return (
    <Group
      icon={Webcam}
      title="Webcam"
      collapsible
      defaultOpen
      aside={<Switch label="Webcam" checked={c.on} onChange={c.onToggle} />}
    >
      {showing ? (
        <div className="st-rows-set">
          <SettingRow
            icon={Video}
            title="Camera"
            stacked
            control={
              <select
                className="st-select"
                aria-label="Webcam"
                value={c.activeId ?? ""}
                onChange={(e) => c.onSettings({ device_id: e.target.value || null })}
              >
                {c.devices.length === 0 ? <option value={c.activeId ?? ""}>Webcam</option> : null}
                {c.devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            }
          />
          <SettingRow
            icon={Layers}
            title="Show"
            control={
              <Segmented<WebcamMode>
                label="Show"
                small
                value={s.mode}
                onChange={(mode) => c.onSettings({ mode })}
                options={[
                  { id: "blend", label: "Blend", icon: Blend, title: "Blend the two pictures" },
                  { id: "edges", label: "Edges", icon: ScanLine, title: "Outlines only" },
                ]}
              />
            }
          />
          <SettingRow
            icon={Contrast}
            title="Strength"
            value={`${strength} %`}
            stacked
            control={
              <input
                type="range"
                min={0}
                max={100}
                value={strength}
                aria-label="Webcam strength"
                onChange={(e) => c.onSettings({ strength: Number(e.target.value) / 100 })}
              />
            }
          />
          <SettingRow
            icon={Move}
            title="Line up"
            control={
              <span className="lv-btns">
                <button
                  className="st-icon-btn"
                  type="button"
                  aria-label="Line up by dragging"
                  title="Line up by dragging"
                  aria-pressed={c.lining}
                  onClick={c.onLineUp}
                >
                  <Move {...SM} />
                </button>
                <button
                  className="st-icon-btn"
                  type="button"
                  aria-label="Reset"
                  title="Reset"
                  onClick={c.onResetLineUp}
                >
                  <Undo2 {...SM} />
                </button>
              </span>
            }
          />
        </div>
      ) : c.status === "denied" || c.status === "missing" ? (
        <div className="lv-callout" role="status">
          <VideoOff size={16} strokeWidth={1.75} aria-hidden="true" />
          <div>
            <b>{c.status === "denied" ? "Camera access is off." : "No webcam found."}</b>
          </div>
          <div className="st-row-actions">
            {c.status === "denied" && c.onOpenPrivacy ? (
              <button className="tc-btn tc-btn-sm" type="button" onClick={c.onOpenPrivacy}>
                <Settings {...SM} />
                System Settings
              </button>
            ) : null}
            <button
              className="st-icon-btn"
              type="button"
              aria-label="Try again"
              title="Try again"
              onClick={() => c.onToggle(true)}
            >
              <RefreshCw {...SM} />
            </button>
          </div>
        </div>
      ) : null}
    </Group>
  );
}
