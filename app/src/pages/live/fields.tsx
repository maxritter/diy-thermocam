import { ChevronDown, ChevronUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { fromCelsius, toCelsius, unitSymbol } from "@/lib/thermal";
import type { TempUnit } from "@/lib/types";

/** The artifact's on/off switch, shared with the settings pages. */
export { Switch } from "@/app/ui/Switch";

function parseNum(text: string): number {
  return Number.parseFloat(text.replace(",", ".").replace("−", "-"));
}

/**
 * A numeric input that commits typed text on Enter/blur, and steps live on ↑/↓, Shift+↑/↓,
 * mouse wheel while focused (never hijacking panel scroll), and subtle ▲/▼ micro-steppers.
 */
export function NumberField({
  value,
  decimals,
  step,
  onCommit,
  label,
  unit,
  className,
}: {
  value: number;
  decimals: number;
  /** Single step size (defaults to `10 ** -decimals`, e.g. 0.1 for 1-decimal temps). Shift multiplies by 10. */
  step?: number;
  onCommit: (value: number) => void;
  label: string;
  /** Shown inside the field's right edge, such as "°C". */
  unit?: string;
  className?: string;
}): React.JSX.Element {
  const shown = Number.isFinite(value) ? value.toFixed(decimals) : "";
  const [text, setText] = useState(shown);
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editing) setText(shown);
  }, [shown, editing]);

  const baseStep = step ?? 10 ** -decimals;

  const liveRef = useRef({ value, text, editing, decimals, baseStep, onCommit });
  liveRef.current = { value, text, editing, decimals, baseStep, onCommit };

  const nudge = useCallback((dir: 1 | -1, coarse: boolean) => {
    const s = liveRef.current;
    const parsed = s.editing ? parseNum(s.text) : s.value;
    const base = Number.isFinite(parsed) ? parsed : s.value;
    if (!Number.isFinite(base)) return;
    const delta = dir * s.baseStep * (coarse ? 10 : 1);
    const factor = 10 ** Math.max(0, s.decimals);
    const next = Math.round((base + delta) * factor) / factor;
    setText(next.toFixed(s.decimals));
    s.onCommit(next);
  }, []);

  // Non-passive wheel listener so preventDefault works cleanly only when this field is focused.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (document.activeElement !== el || e.deltaY === 0) return;
      e.preventDefault();
      nudge(e.deltaY < 0 ? 1 : -1, e.shiftKey);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [nudge]);

  const commit = () => {
    setEditing(false);
    const v = parseNum(text);
    if (Number.isFinite(v)) onCommit(v);
    else setText(shown);
  };

  const input = (
    <input
      ref={inputRef}
      className={`st-input num ${className ?? ""}`}
      inputMode="decimal"
      aria-label={label}
      value={editing ? text : shown}
      onFocus={() => {
        setText(shown);
        setEditing(true);
      }}
      onChange={(e) => {
        setEditing(true);
        setText(e.target.value);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          nudge(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
        if (e.key === "Escape") {
          setEditing(false);
          setText(shown);
          e.currentTarget.blur();
        }
      }}
    />
  );

  const inner =
    unit !== undefined ? (
      <span className="st-unit-in" data-unit={unit}>
        {input}
      </span>
    ) : (
      input
    );

  return (
    <div className={`st-num-step${unit !== undefined ? " has-unit" : ""}`}>
      {inner}
      <div className="st-num-spin">
        <button
          type="button"
          className="st-num-btn"
          tabIndex={-1}
          aria-label={`Increase ${label}`}
          title="Increase (Shift for ×10)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            nudge(1, e.shiftKey);
          }}
        >
          <ChevronUp size={10} strokeWidth={2.5} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="st-num-btn"
          tabIndex={-1}
          aria-label={`Decrease ${label}`}
          title="Decrease (Shift for ×10)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            nudge(-1, e.shiftKey);
          }}
        >
          <ChevronDown size={10} strokeWidth={2.5} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** A temperature in the chosen unit; it commits in °C. */
export function TempField({
  valueC,
  unit,
  onCommit,
  label,
}: {
  valueC: number;
  unit: TempUnit;
  onCommit: (valueC: number) => void;
  label: string;
}): React.JSX.Element {
  return (
    <NumberField
      value={fromCelsius(valueC, unit)}
      decimals={1}
      unit={unitSymbol(unit)}
      label={label}
      onCommit={(v) => onCommit(toCelsius(v, unit))}
    />
  );
}
