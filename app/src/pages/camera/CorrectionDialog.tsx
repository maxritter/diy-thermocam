import { Dialog } from "@base-ui/react/dialog";
import {
  Check,
  ChevronLeft,
  Crosshair,
  Droplets,
  Info,
  type LucideIcon,
  Snowflake,
  Thermometer,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  correctedC,
  correctionFrom,
  problemText,
  type ReferencePoint,
  referenceProblem,
  type SavedCorrection,
} from "@/lib/correction";
import type { FrameStore } from "@/lib/frameStore";
import { samplePalette } from "@/lib/palettes";
import { formatDeltaTemp, formatTemp, fromCelsius, toCelsius, unitSymbol } from "@/lib/thermal";
import type { Palette, TempUnit } from "@/lib/types";
import { type AveragedReading, boxReading, createBoxAverage, REF_BOX } from "./referenceBox";

const SM = { size: 12, strokeWidth: 1.75, "aria-hidden": true } as const;
const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;

type RefKind = "ice" | "boil" | "contact";

const KINDS: Record<RefKind, { label: string; icon: LucideIcon; c: number | null }> = {
  ice: { label: "Ice water", icon: Snowflake, c: 0 },
  boil: { label: "Boiling water", icon: Droplets, c: 100 },
  contact: { label: "Contact", icon: Thermometer, c: null },
};

/** The temperature an example fills in; a typed change makes it a plain reference. */
function fixedC(k: RefKind): number | null {
  return KINDS[k].c;
}

interface Reference extends ReferencePoint {
  kind: RefKind | null;
  /** What was typed, to show again after Back. */
  text: string;
}

export interface CorrectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  store: FrameStore;
  palette: Palette;
  unit: TempUnit;
  /** "−10 to 450 °C": the measuring range the correction is kept for. */
  rangeText: string;
  onTurnOn: (c: SavedCorrection) => void;
}

/** A temperature difference without its sign, in the person's unit: "2.7 °C". */
export function deltaText(c: number, unit: TempUnit): string {
  const v = unit === "fahrenheit" ? (c * 9) / 5 : c;
  return `${Math.abs(v).toFixed(1)} ${unitSymbol(unit)}`;
}

function numberText(c: number, unit: TempUnit): string {
  return fromCelsius(c, unit).toFixed(1);
}

/** A typed temperature in the person's unit, as °C; null when it is not a number. */
function parseTemp(text: string, unit: TempUnit): number | null {
  const t = text.trim().replace("−", "-").replace(",", ".");
  if (t === "" || !/^[-+]?\d*\.?\d+$/.test(t)) return null;
  return toCelsius(Number(t), unit);
}

/** The live image with the reference box in the centre. */
function LiveImage({ store, palette }: { store: FrameStore; palette: Palette }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const lut = useMemo(() => {
    const out = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) out.set(samplePalette(palette, i / 255), i * 3);
    return out;
  }, [palette]);
  useEffect(() => {
    const draw = () => {
      const fr = store.getFrame();
      const cv = ref.current;
      const ctx = cv?.getContext?.("2d");
      if (!fr || !cv || !ctx) return;
      if (cv.width !== fr.width || cv.height !== fr.height) {
        cv.width = fr.width;
        cv.height = fr.height;
      }
      const img = ctx.createImageData(fr.width, fr.height);
      const lo = fr.min_raw;
      const span = Math.max(1, fr.max_raw - lo);
      for (let i = 0; i < fr.width * fr.height; i++) {
        const k = Math.max(0, Math.min(255, Math.round(((fr.pixels[i] - lo) / span) * 255))) * 3;
        img.data[i * 4] = lut[k];
        img.data[i * 4 + 1] = lut[k + 1];
        img.data[i * 4 + 2] = lut[k + 2];
        img.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    };
    draw();
    return store.subscribeSampled(draw);
  }, [store, lut]);
  const box = {
    left: `${REF_BOX.left * 100}%`,
    top: `${REF_BOX.top * 100}%`,
    width: `${REF_BOX.width * 100}%`,
    height: `${REF_BOX.height * 100}%`,
  };
  return (
    <div className="cm-ref-img">
      <canvas ref={ref} aria-label="Live image with the reference box in the centre" />
      <span className="cm-ref-box" style={box} aria-hidden="true" />
    </div>
  );
}

/** The box's average over the last 3 s, updated four times a second. */
function useBoxAverage(
  store: FrameStore,
  active: boolean,
  restart: number,
): AveragedReading | null {
  const [reading, setReading] = useState<AveragedReading | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `restart` starts a new average (the next reference).
  useEffect(() => {
    setReading(null);
    if (!active) return;
    const avg = createBoxAverage();
    const take = () => {
      const fr = store.getFrame();
      const r = fr ? boxReading(fr) : null;
      if (!r) return;
      avg.add(r, performance.now());
      setReading(avg.get());
    };
    // From the next frame on: a new reference is not averaged with the one before.
    return store.subscribeSampled(take);
  }, [store, active, restart]);
  return reading;
}

function Steps({ step }: { step: 1 | 2 | 3 }): React.JSX.Element {
  const item = (n: 1 | 2 | 3, label: string) => {
    const state = step === n ? "on" : step > n ? "done" : "";
    return (
      <span className={state} aria-current={step === n ? "step" : undefined}>
        <b>{step > n ? <Check size={11} strokeWidth={1.75} aria-hidden="true" /> : n}</b>
        {label}
      </span>
    );
  };
  return (
    <div className="cm-steps">
      {item(1, "Reference")}
      <i />
      {item(2, "Second")}
      <i />
      {item(3, "Result")}
    </div>
  );
}

/**
 * Check against a reference (`camera.html#correction`): one or two references of known
 * temperature, then the correction they give.
 */
export function CorrectionDialog({
  open,
  onOpenChange,
  store,
  palette,
  unit,
  rangeText,
  onTurnOn,
}: CorrectionDialogProps): React.JSX.Element {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [refs, setRefs] = useState<Reference[]>([]);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<RefKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reading = useBoxAverage(store, open && step < 3, step);

  // Every opening starts over.
  useEffect(() => {
    if (!open) return;
    setStep(1);
    setRefs([]);
    setText("");
    setKind(null);
    setProblem(null);
  }, [open]);

  const typedC = parseTemp(text, unit);
  const canNext = reading !== null && typedC !== null;

  const fill = (k: RefKind) => {
    setProblem(null);
    setKind(k);
    const c = KINDS[k].c;
    if (c !== null) setText(numberText(c, unit));
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      if (c === null) inputRef.current?.select();
    });
  };

  const take = () => {
    if (!reading || typedC === null) return;
    const point: Reference = { readC: reading.readC, actualC: typedC, kind, text };
    const previous = step === 2 ? refs[0] : null;
    const p = referenceProblem(point, reading.spreadC, previous);
    if (p) {
      setProblem(problemText(p, (c) => deltaText(c, unit)));
      return;
    }
    setRefs(step === 2 ? [refs[0], point] : [point]);
    setProblem(null);
    setText("");
    setKind(null);
    setStep(step === 1 ? 2 : 3);
  };

  const back = () => {
    setProblem(null);
    if (step === 2) {
      const first = refs[0];
      setRefs([]);
      setText(first?.text ?? "");
      setKind(first?.kind ?? null);
      setStep(1);
    } else if (step === 3) {
      const second = refs[1];
      setRefs(refs.slice(0, 1));
      setText(second?.text ?? "");
      setKind(second?.kind ?? null);
      setStep(2);
    }
  };

  const correction = correctionFrom(refs);
  const turnOn = () => {
    onTurnOn({
      ...correction,
      points: refs.map(({ readC, actualC }) => ({ readC, actualC })),
      at: Date.now(),
      on: true,
    });
    onOpenChange(false);
  };

  const t = (c: number) => formatTemp(c, unit);
  const whole = (c: number) => `${Math.round(fromCelsius(c, unit))} ${unitSymbol(unit)}`;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="st-scrim z-50" />
        <Dialog.Popup className="st-dialog cm-dialog cm-check z-50">
          <div className="dlg-h">
            <div className="dlg-t">
              <span className="dlg-ic">
                <Crosshair {...ICON} />
              </span>
              <Dialog.Title>Check against a reference</Dialog.Title>
            </div>
            <Dialog.Close className="st-icon-btn" aria-label="Close">
              <X {...ICON} />
            </Dialog.Close>
          </div>

          <div className="dlg-b">
            <Steps step={step} />
            {step < 3 ? (
              <div className="cm-check-grid">
                <LiveImage store={store} palette={palette} />
                <div className="cm-check-side">
                  <p>Fill the box with something of known temperature.</p>
                  {/* biome-ignore lint/a11y/useSemanticElements: a row of example buttons, not form fields. */}
                  <div className="cm-chips" role="group" aria-label="Examples">
                    <button
                      className="cm-chip"
                      type="button"
                      title="Stirred ice water"
                      onClick={() => fill("ice")}
                    >
                      <Snowflake {...SM} />
                      {whole(0)}
                    </button>
                    <button
                      className="cm-chip"
                      type="button"
                      title="Boiling water at sea level"
                      onClick={() => fill("boil")}
                    >
                      <Droplets {...SM} />
                      {whole(100)}
                    </button>
                    <button
                      className="cm-chip"
                      type="button"
                      title="Measured with a contact thermometer"
                      onClick={() => fill("contact")}
                    >
                      <Thermometer {...SM} />
                      Contact
                    </button>
                  </div>
                  <div className="cm-reading">
                    <div className="st-stat">
                      <div className="k">Studio reads</div>
                      <div className="v" aria-live="polite">
                        {reading ? numberText(reading.readC, unit) : "–"}
                        <small> {unitSymbol(unit)}</small>
                      </div>
                    </div>
                    <label className="st-field">
                      <span>Real</span>
                      <span className="st-unit-in" data-unit={unitSymbol(unit)}>
                        <input
                          ref={inputRef}
                          className="st-input num"
                          inputMode="decimal"
                          aria-label="Real temperature"
                          aria-invalid={problem ? true : undefined}
                          value={text}
                          onChange={(e) => {
                            setText(e.target.value);
                            setProblem(null);
                            setKind((k) => (k && fixedC(k) !== null ? null : k));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && canNext) take();
                          }}
                        />
                      </span>
                    </label>
                  </div>
                  {problem ? (
                    <p className="st-row-err cm-check-problem" role="alert">
                      {problem}
                    </p>
                  ) : null}
                  <span
                    className="st-hint cm-check-hint"
                    title="Shiny metal reflects the room and reads too low. Studio averages the box over 3 seconds."
                  >
                    <Info size={13} strokeWidth={1.75} aria-hidden="true" />
                    Matte surfaces work best
                  </span>
                </div>
              </div>
            ) : (
              <div className="cm-result">
                <table className="cm-table">
                  <thead>
                    <tr>
                      <th>Reference</th>
                      <th>Studio read</th>
                      <th>Real</th>
                      <th>Off by</th>
                      <th>Corrected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {refs.map((r, i) => {
                      const k = r.kind ? KINDS[r.kind] : null;
                      const Icon = k?.icon ?? Thermometer;
                      return (
                        <tr key={`${r.readC}:${r.actualC}`}>
                          <td>
                            <Icon {...SM} /> {k?.label ?? `Reference ${i + 1}`}
                          </td>
                          <td className="mono">{t(r.readC)}</td>
                          <td className="mono">{t(r.actualC)}</td>
                          <td className="mono">{formatDeltaTemp(r.readC - r.actualC, unit)}</td>
                          <td className="mono">
                            {t(correctedC(r.readC, correction))} <Check {...SM} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <span className="cm-chip">
                  <Thermometer {...SM} />
                  This camera · {rangeText}
                </span>
              </div>
            )}
          </div>

          <div className="dlg-f">
            {step > 1 ? (
              <button className="tc-btn tc-btn-ghost" type="button" onClick={back}>
                <ChevronLeft {...ICON} />
                Back
              </button>
            ) : (
              <span />
            )}
            <div className="st-row-actions">
              <Dialog.Close className="tc-btn tc-btn-ghost">Cancel</Dialog.Close>
              {step === 2 ? (
                <button className="tc-btn tc-btn-ghost" type="button" onClick={() => setStep(3)}>
                  Skip
                </button>
              ) : null}
              {step < 3 ? (
                <button
                  className="tc-btn tc-btn-primary"
                  type="button"
                  disabled={!canNext}
                  onClick={take}
                >
                  Next
                </button>
              ) : (
                <button className="tc-btn tc-btn-primary" type="button" onClick={turnOn}>
                  Turn on
                </button>
              )}
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
