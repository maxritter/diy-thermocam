import { Popover } from "@base-ui/react/popover";
import {
  ArrowDownFromLine,
  ArrowUpFromLine,
  FoldVertical,
  Highlighter,
  type LucideIcon,
  Plus,
  X,
} from "lucide-react";
import { Group } from "@/app/ui/Group";
import {
  BAND_COLORS,
  colorName,
  newBand,
  type Rgb,
  removeBand,
  rgbCss,
  withMode,
} from "@/lib/bands";
import { DEFAULT_PIPELINE } from "@/lib/pipeline";
import type { DisplayPipeline, IsothermConfig, IsothermMode, TempUnit } from "@/lib/types";
import { TempField } from "./fields";

const SM = { size: 14, strokeWidth: 1.75, "aria-hidden": true } as const;

const MODES: { id: Exclude<IsothermMode, "off">; label: string; icon: LucideIcon }[] = [
  { id: "above", label: "Above", icon: ArrowUpFromLine },
  { id: "below", label: "Below", icon: ArrowDownFromLine },
  { id: "interval", label: "Between", icon: FoldVertical },
];

function BandColor({
  n,
  color,
  onChange,
}: {
  n: 1 | 2;
  color: Rgb;
  onChange: (c: Rgb) => void;
}): React.JSX.Element {
  const name = colorName(color);
  return (
    <Popover.Root>
      <Popover.Trigger
        className="lv-color"
        aria-label={`Band ${n} color: ${name.toLowerCase()}`}
        title="Color"
        style={{ "--c": rgbCss(color) } as React.CSSProperties}
      />
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50">
          <Popover.Popup className="st-pop lv-colors" aria-label={`Band ${n} color`}>
            {BAND_COLORS.map((c) => (
              <Popover.Close
                key={c.name}
                className="lv-color"
                aria-label={c.name}
                title={c.name}
                aria-pressed={c.name === name}
                style={{ "--c": rgbCss(c.rgb) } as React.CSSProperties}
                onClick={() => onChange(c.rgb)}
              />
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function BandRow({
  n,
  band,
  unit,
  loC,
  hiC,
  onChange,
  onRemove,
}: {
  n: 1 | 2;
  band: IsothermConfig;
  unit: TempUnit;
  loC: number;
  hiC: number;
  onChange: (b: IsothermConfig) => void;
  onRemove: () => void;
}): React.JSX.Element {
  const between = band.mode === "interval";
  return (
    <div className="lv-band" data-band={n}>
      <BandColor n={n} color={band.color} onChange={(color) => onChange({ ...band, color })} />
      <fieldset className="st-seg sm icons" aria-label={`Band ${n}`}>
        {MODES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={band.mode === id}
            onClick={() => onChange(withMode(band, id, loC, hiC))}
          >
            <Icon {...SM} />
          </button>
        ))}
      </fieldset>
      {between ? (
        <span />
      ) : (
        <TempField
          label={`Band ${n} ${band.mode === "below" ? "below" : "above"}`}
          valueC={band.mode === "below" ? band.low_c : band.high_c}
          unit={unit}
          onCommit={(c) =>
            onChange(band.mode === "below" ? { ...band, low_c: c } : { ...band, high_c: c })
          }
        />
      )}
      <button
        className="st-icon-btn"
        type="button"
        aria-label={`Remove band ${n}`}
        title="Remove"
        onClick={onRemove}
      >
        <X {...SM} />
      </button>
      {between ? (
        <>
          <span />
          <div className="range">
            <TempField
              label={`Band ${n} from`}
              valueC={band.low_c}
              unit={unit}
              onCommit={(c) => onChange({ ...band, low_c: Math.min(c, band.high_c) })}
            />
            –
            <TempField
              label={`Band ${n} to`}
              valueC={band.high_c}
              unit={unit}
              onCommit={(c) => onChange({ ...band, high_c: Math.max(c, band.low_c) })}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}

/**
 * Highlight (`live.html#highlight`): up to two bands, each a color, Above, Below or Between,
 * and its temperatures. Band 1 wins where both match.
 */
export function HighlightGroup({
  pipeline,
  unit,
  loC,
  hiC,
  onPipelineChange,
}: {
  pipeline: DisplayPipeline;
  unit: TempUnit;
  /** The shown range, so a new band starts where it shows something. */
  loC: number;
  hiC: number;
  onPipelineChange: (p: DisplayPipeline) => void;
}): React.JSX.Element {
  const b1 = pipeline.isotherm;
  const b2 = pipeline.isotherm2 ?? DEFAULT_PIPELINE.isotherm2;
  const count = b1.mode === "off" ? 0 : b2.mode === "off" ? 1 : 2;
  const lo = Number.isFinite(loC) ? loC : 20;
  const hi = Number.isFinite(hiC) ? hiC : 40;
  return (
    <Group
      icon={Highlighter}
      title="Highlight"
      aside={
        count < 2 ? (
          <button
            className="st-icon-btn lv-grp-btn"
            type="button"
            aria-label="Add a band"
            title="Add a band"
            onClick={() => onPipelineChange(newBand(pipeline, lo, hi))}
          >
            <Plus {...SM} />
          </button>
        ) : undefined
      }
    >
      {count >= 1 ? (
        <BandRow
          n={1}
          band={b1}
          unit={unit}
          loC={lo}
          hiC={hi}
          onChange={(isotherm) => onPipelineChange({ ...pipeline, isotherm })}
          onRemove={() => onPipelineChange(removeBand(pipeline, 1))}
        />
      ) : null}
      {count >= 2 ? (
        <BandRow
          n={2}
          band={b2}
          unit={unit}
          loC={lo}
          hiC={hi}
          onChange={(isotherm2) => onPipelineChange({ ...pipeline, isotherm2 })}
          onRemove={() => onPipelineChange(removeBand(pipeline, 2))}
        />
      ) : null}
    </Group>
  );
}
