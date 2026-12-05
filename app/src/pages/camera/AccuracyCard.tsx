import { BadgeCheck, Crosshair, RefreshCw, ThermometerSnowflake } from "lucide-react";
import { useState } from "react";
import { reportDate } from "@/app/ExportDialog";
import { GroupCard } from "@/app/ui/GroupCard";
import { SettingRow } from "@/app/ui/SettingRow";
import { Switch } from "@/app/ui/Switch";
import { type MeasuringRange, offWords, type SavedCorrection } from "@/lib/correction";
import type { FrameStore } from "@/lib/frameStore";
import type { Palette, TempUnit } from "@/lib/types";
import { CorrectionDialog, deltaText } from "./CorrectionDialog";

/** What the Camera page needs for the Accuracy card; App keeps the corrections in settings. */
export interface CorrectionControl {
  /** Null until the camera said who it is. */
  cameraId: string | null;
  /** The measuring range in use, from the camera's frames. */
  range: MeasuringRange;
  /** The correction kept for this camera and its current measuring range. */
  saved: SavedCorrection | null;
  onSave: (c: SavedCorrection) => void;
  onSwitch: (on: boolean) => void;
  store: FrameStore;
  palette: Palette;
}

/** "5 Dec 2026", day first like the Captures library and the report header. */
export function checkedDate(at: number, locale?: string): string {
  return reportDate(new Date(at), locale);
}

/** `camera.html#correction`: the Accuracy card, right after Image. */
export function AccuracyCard({
  control,
  unit,
  rangeText,
}: {
  control: CorrectionControl;
  unit: TempUnit;
  /** "−10 to 450 °C": the measuring range in use. */
  rangeText: string;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const { saved } = control;
  const ready = control.cameraId !== null;
  const dialog = (
    <CorrectionDialog
      open={open}
      onOpenChange={setOpen}
      store={control.store}
      palette={control.palette}
      unit={unit}
      rangeText={rangeText}
      onTurnOn={control.onSave}
    />
  );

  if (!saved) {
    return (
      <GroupCard title="Accuracy">
        <SettingRow
          icon={Crosshair}
          title="Temperature correction"
          desc={`Off · ${rangeText}`}
          control={
            <button
              type="button"
              className="tc-btn"
              disabled={!ready}
              onClick={() => setOpen(true)}
            >
              <ThermometerSnowflake size={14} strokeWidth={1.75} aria-hidden="true" />
              Check…
            </button>
          }
        />
        {dialog}
      </GroupCard>
    );
  }

  const words = offWords(
    saved.points,
    (c) => deltaText(c, unit),
    (c) => (unit === "fahrenheit" ? (Math.abs(c) * 9) / 5 : Math.abs(c)).toFixed(1),
  );
  const desc = [rangeText, words, saved.at > 0 ? checkedDate(saved.at) : ""]
    .filter(Boolean)
    .join(" · ");

  return (
    <GroupCard title="Accuracy">
      <div className="st-row">
        <Crosshair size={15} strokeWidth={1.75} aria-hidden="true" className="st-row-ic" />
        <div className="st-row-txt">
          <span className="st-row-n">
            <span className="cm-title-chip">
              <span>Temperature correction</span>
              {saved.on ? (
                <span className="cm-chip ok">
                  <BadgeCheck size={12} strokeWidth={1.75} aria-hidden="true" />
                  On
                </span>
              ) : null}
            </span>
          </span>
          <span className="st-row-d">{desc}</span>
        </div>
        <div className="st-row-ctl cm-row-actions">
          <button
            type="button"
            className="st-icon-btn"
            aria-label="Check again"
            title="Check again"
            disabled={!ready}
            onClick={() => setOpen(true)}
          >
            <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <Switch label="Temperature correction" checked={saved.on} onChange={control.onSwitch} />
        </div>
      </div>
      {dialog}
    </GroupCard>
  );
}
