import { Eye, GitCompareArrows, MoveVertical, Pin, PinOff, RefreshCw } from "lucide-react";
import { Group } from "@/app/ui/Group";
import { SettingRow } from "@/app/ui/SettingRow";
import { type ChangesState, shownSpan } from "@/lib/changes";
import { unitSymbol } from "@/lib/thermal";
import type { TempUnit } from "@/lib/types";
import { NumberField, Switch } from "./fields";

const SM = { size: 14, strokeWidth: 1.75, "aria-hidden": true } as const;

/** "14:02:10": when the reference was pinned. */
export function clockTime(ms: number): string {
  const d = new Date(ms);
  const p = (v: number) => String(v).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** A temperature difference in the chosen unit (no offset, unlike a temperature). */
function deltaIn(c: number, unit: TempUnit): number {
  return unit === "fahrenheit" ? (c * 9) / 5 : c;
}

function deltaToC(v: number, unit: TempUnit): number {
  return unit === "fahrenheit" ? (v * 5) / 9 : v;
}

export interface ChangesControls {
  state: ChangesState;
  /** A frame is on screen to pin. */
  canPin: boolean;
  onPin: () => void;
  onUnpin: () => void;
  onShow: (show: boolean) => void;
  onSpan: (spanC: number) => void;
}

/**
 * Changes (`live.html#changes`): pin the image, then see what warmed (red) or cooled (blue).
 * Readings, the chart, snapshots and exports keep temperatures.
 */
export function ChangesGroup({
  controls,
  unit,
}: {
  controls: ChangesControls;
  unit: TempUnit;
}): React.JSX.Element {
  const { state, canPin } = controls;
  const ref = state.ref;
  if (!ref) {
    return (
      <Group icon={GitCompareArrows} title="Changes" collapsible defaultOpen>
        <button
          className="tc-btn tc-btn-sm lv-wide"
          type="button"
          disabled={!canPin}
          onClick={controls.onPin}
        >
          <Pin {...SM} />
          Pin this image
        </button>
      </Group>
    );
  }
  return (
    <Group
      icon={GitCompareArrows}
      title="Changes"
      collapsible
      defaultOpen
      aside={
        <span className="st-grp-aside-t" title="Reference pinned">
          <Pin size={12} strokeWidth={1.75} aria-hidden="true" />
          {clockTime(ref.at)}
        </span>
      }
    >
      <div className="st-rows-set">
        <SettingRow
          icon={Eye}
          title="Show changes"
          control={<Switch label="Show changes" checked={state.show} onChange={controls.onShow} />}
        />
        <SettingRow
          icon={MoveVertical}
          title="Scale ±"
          control={
            <NumberField
              className="lv-span-in"
              label="Largest change shown, plus or minus"
              value={deltaIn(shownSpan(state), unit)}
              decimals={1}
              unit={unitSymbol(unit)}
              onCommit={(v) => controls.onSpan(Math.abs(deltaToC(v, unit)))}
            />
          }
        />
        <SettingRow
          icon={Pin}
          title="Reference"
          control={
            <span className="lv-btns">
              <button
                className="st-icon-btn"
                type="button"
                aria-label="Pin a new reference"
                title="Pin a new reference"
                disabled={!canPin}
                onClick={controls.onPin}
              >
                <RefreshCw {...SM} />
              </button>
              <button
                className="st-icon-btn"
                type="button"
                aria-label="Unpin"
                title="Unpin"
                onClick={controls.onUnpin}
              >
                <PinOff {...SM} />
              </button>
            </span>
          }
        />
      </div>
    </Group>
  );
}
