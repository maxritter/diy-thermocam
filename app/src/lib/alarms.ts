import { formatTemp, fromCelsius, toCelsius, unitSymbol } from "./thermal";
import type { TempUnit } from "./types";

/**
 * Alarms (`live.html#alarms`): a rule reads as a sentence ("MCU above 48.5 °C", "Box 1 between
 * 30.0 and 45.0 °C", "Hottest rises faster than 2.0 °C/min") and fires when its reading crosses
 * into that condition, at most once per crossing and once per cooldown, or only once. Readings
 * come keyed by target: "hottest", "coldest", or a region's id (the value its row shows).
 */

export type AlarmAction = "notify" | "snapshot" | "record" | "sound";

export type AlarmCondition = "above" | "below" | "between" | "outside" | "rises" | "falls";

export interface AlarmRule {
  id: string;
  enabled: boolean;
  /** "hottest", "coldest" or a region's id. */
  target: string;
  /** The target's name when the rule was made, kept when the region is deleted. */
  targetName: string;
  direction: AlarmCondition;
  /**
   * The limit in °C (a difference in °C for a difference region); the range's low end for
   * between and outside; the rate in °C per minute for rises and falls.
   */
  limitC: number;
  /** The range's high end in °C, for between and outside. */
  limitHighC?: number;
  action: AlarmAction;
  /** At most once every … s. */
  cooldownS: number;
  /** Fires once, then switches itself off. */
  once?: boolean;
  /** When a once-only rule fired and switched itself off. */
  firedAt?: number;
  /** The target is a difference region: its limit is a difference. */
  delta?: boolean;
  /** Switched off because its region was deleted. */
  regionGone?: boolean;
}

export interface AlarmFire {
  ruleId: string;
  valueC: number;
  atMs: number;
}

export interface AlarmEngine {
  /** One set of readings at `nowMs`; returns the rules that fire now. */
  evaluate(
    rules: readonly AlarmRule[],
    readings: Readonly<Record<string, number | undefined>>,
    nowMs: number,
  ): AlarmFire[];
  /** Rules past their limit at the last reading. */
  firing(): ReadonlySet<string>;
  /** When a rule went past its limit, or null. */
  since(ruleId: string): number | null;
  /** The last value each rule read. */
  value(ruleId: string): number | null;
  /** The last rate a rises/falls rule measured, in °C per minute. */
  rate(ruleId: string): number | null;
  clear(): void;
}

interface RuleState {
  over: boolean;
  sinceMs: number | null;
  lastFiredMs: number | null;
  value: number | null;
  rate: number | null;
  /** Recent readings for a rate, oldest first. */
  history: { t: number; v: number }[];
}

export const TARGET_HOTTEST = "hottest";
export const TARGET_COLDEST = "coldest";

/** A rate is the change over the last 10 seconds, and needs at least 5 seconds of readings. */
export const RATE_WINDOW_MS = 10_000;
export const RATE_MIN_SPAN_MS = 5_000;

export function isRateRule(rule: Pick<AlarmRule, "direction">): boolean {
  return rule.direction === "rises" || rule.direction === "falls";
}

export function isRangeRule(rule: Pick<AlarmRule, "direction">): boolean {
  return rule.direction === "between" || rule.direction === "outside";
}

/** The range's ends in order, for between and outside. */
function range(rule: AlarmRule): [number, number] {
  const hi = rule.limitHighC ?? rule.limitC;
  return rule.limitC <= hi ? [rule.limitC, hi] : [hi, rule.limitC];
}

/** Past the condition: `valueC` for limits and ranges, `ratePerMin` for rises and falls. */
export function isPast(rule: AlarmRule, valueC: number, ratePerMin: number | null = null): boolean {
  switch (rule.direction) {
    case "above":
      return valueC > rule.limitC;
    case "below":
      return valueC < rule.limitC;
    case "between": {
      const [lo, hi] = range(rule);
      return valueC >= lo && valueC <= hi;
    }
    case "outside": {
      const [lo, hi] = range(rule);
      return valueC < lo || valueC > hi;
    }
    case "rises":
      return ratePerMin !== null && ratePerMin > rule.limitC;
    case "falls":
      return ratePerMin !== null && -ratePerMin > rule.limitC;
  }
}

function measureRate(st: RuleState, nowMs: number, v: number): number | null {
  st.history.push({ t: nowMs, v });
  while (st.history.length > 0 && nowMs - st.history[0].t > RATE_WINDOW_MS) st.history.shift();
  const first = st.history[0];
  const span = nowMs - first.t;
  if (span < RATE_MIN_SPAN_MS) return null;
  return ((v - first.v) / span) * 60_000;
}

export function createAlarmEngine(): AlarmEngine {
  const states = new Map<string, RuleState>();
  let firing = new Set<string>();

  return {
    evaluate(rules, readings, nowMs) {
      const fired: AlarmFire[] = [];
      const nowFiring = new Set<string>();
      const live = new Set<string>();
      for (const rule of rules) {
        live.add(rule.id);
        const st = states.get(rule.id) ?? {
          over: false,
          sinceMs: null,
          lastFiredMs: null,
          value: null,
          rate: null,
          history: [],
        };
        states.set(rule.id, st);
        if (!rule.enabled) {
          st.over = false;
          st.sinceMs = null;
          st.history = [];
          st.rate = null;
          continue;
        }
        const v = readings[rule.target];
        if (v === undefined || !Number.isFinite(v)) {
          if (st.over) nowFiring.add(rule.id);
          continue;
        }
        st.value = v;
        if (isRateRule(rule)) st.rate = measureRate(st, nowMs, v);
        const past = isPast(rule, v, st.rate);
        if (past && !st.over) {
          st.sinceMs = nowMs;
          const cooled = st.lastFiredMs === null || nowMs - st.lastFiredMs >= rule.cooldownS * 1000;
          if (cooled || rule.once) {
            st.lastFiredMs = nowMs;
            fired.push({ ruleId: rule.id, valueC: v, atMs: nowMs });
          }
        }
        if (!past) st.sinceMs = null;
        st.over = past;
        if (past) nowFiring.add(rule.id);
      }
      for (const id of states.keys()) if (!live.has(id)) states.delete(id);
      firing = nowFiring;
      return fired;
    },
    firing: () => firing,
    since: (id) => states.get(id)?.sinceMs ?? null,
    value: (id) => states.get(id)?.value ?? null,
    rate: (id) => states.get(id)?.rate ?? null,
    clear() {
      states.clear();
      firing = new Set();
    },
  };
}

/** A once-only rule after it fired: off, with the time it fired. */
export function afterFiring(rule: AlarmRule, atMs: number): AlarmRule {
  return rule.once ? { ...rule, enabled: false, firedAt: atMs } : rule;
}

/** Rules whose region no longer exists switch off and say so. Unchanged input comes back as is. */
export function reconcileRegions(
  rules: readonly AlarmRule[],
  regionIds: ReadonlySet<string>,
): AlarmRule[] {
  let changed = false;
  const next = rules.map((r) => {
    const isRegion = r.target !== TARGET_HOTTEST && r.target !== TARGET_COLDEST;
    if (!isRegion || regionIds.has(r.target) || r.regionGone) return r;
    changed = true;
    return { ...r, enabled: false, regionGone: true };
  });
  return changed ? next : (rules as AlarmRule[]);
}

/** A limit in the chosen unit (a difference or a rate converts by scale only). */
export function limitInUnit(
  rule: Pick<AlarmRule, "limitC" | "delta"> & Partial<Pick<AlarmRule, "direction">>,
  unit: TempUnit,
): number {
  const scaleOnly = rule.delta || (rule.direction !== undefined && isRateRule(rule as AlarmRule));
  if (scaleOnly) return unit === "fahrenheit" ? (rule.limitC * 9) / 5 : rule.limitC;
  return fromCelsius(rule.limitC, unit);
}

/** A typed limit back to °C (`delta` for differences and rates). */
export function limitToC(value: number, unit: TempUnit, delta: boolean): number {
  if (delta) return unit === "fahrenheit" ? (value * 5) / 9 : value;
  return toCelsius(value, unit);
}

function fmtLimit(rule: AlarmRule, c: number, unit: TempUnit): string {
  return oneDecimal(limitInUnit({ limitC: c, delta: rule.delta }, unit));
}

function formatLimit(rule: AlarmRule, unit: TempUnit): string {
  // A no-break space keeps the unit on its number's line.
  const sym = unitSymbol(unit);
  if (isRateRule(rule)) {
    return `${limitInUnit({ limitC: rule.limitC, delta: true }, unit).toFixed(1)} ${sym}/min`;
  }
  if (isRangeRule(rule)) {
    const [lo, hi] = range(rule);
    const joiner = rule.direction === "between" ? "and" : "to";
    return `${fmtLimit(rule, lo, unit)} ${joiner} ${fmtLimit(rule, hi, unit)} ${sym}`;
  }
  return `${fmtLimit(rule, rule.limitC, unit)} ${sym}`;
}

function formatValue(rule: AlarmRule, valueC: number, unit: TempUnit): string {
  if (!rule.delta) return formatTemp(valueC, unit);
  return `${limitInUnit({ limitC: valueC, delta: true }, unit).toFixed(1)} ${unitSymbol(unit)}`;
}

const VERB: Record<AlarmCondition, string> = {
  above: "above",
  below: "below",
  between: "between",
  outside: "outside",
  rises: "rises faster than",
  falls: "falls faster than",
};

const STATE: Record<AlarmCondition, string> = {
  above: "is above",
  below: "is below",
  between: "is between",
  outside: "is outside",
  rises: "rises faster than",
  falls: "falls faster than",
};

/** "MCU above 48.5 °C": the rule's name. */
export function alarmSentence(rule: AlarmRule, unit: TempUnit): string {
  return `${rule.targetName} ${VERB[rule.direction]} ${formatLimit(rule, unit)}`;
}

/** A short number with a true minus: "30", "30.5", "−2". */
function shortNumber(v: number): string {
  const s = String(Number(v.toFixed(1)));
  return s.startsWith("-") ? `−${s.slice(1)}` : s;
}

/** "−2.0": one decimal with a true minus. */
function oneDecimal(v: number): string {
  const s = v.toFixed(1);
  return s.startsWith("-") && s !== "-0.0" ? `−${s.slice(1)}` : s.replace("-", "");
}

/**
 * The alarm list's title (`live.html#alarms`): "Box 1 outside 30–45 °C", "Hottest > 2.0 °C/min",
 * "Coldest below 0.0 °C".
 */
export function alarmLabel(rule: AlarmRule, unit: TempUnit): string {
  const name =
    rule.target === TARGET_HOTTEST
      ? "Hottest"
      : rule.target === TARGET_COLDEST
        ? "Coldest"
        : rule.targetName;
  // A no-break space keeps the unit on its number's line.
  const sym = ` ${unitSymbol(unit)}`;
  if (isRateRule(rule)) {
    const rate = limitInUnit({ limitC: rule.limitC, delta: true }, unit);
    return rule.direction === "rises"
      ? `${name} > ${oneDecimal(rate)}${sym}/min`
      : `${name} < ${oneDecimal(-rate)}${sym}/min`;
  }
  if (isRangeRule(rule)) {
    const [lo, hi] = range(rule);
    const a = limitInUnit({ limitC: lo, delta: rule.delta }, unit);
    const b = limitInUnit({ limitC: hi, delta: rule.delta }, unit);
    // "−50–500" reads as a subtraction; below zero the ends are joined by "to".
    const join = a < 0 || b < 0 ? " to " : "–";
    return `${name} ${rule.direction} ${shortNumber(a)}${join}${shortNumber(b)}${sym}`;
  }
  return `${name} ${rule.direction} ${oneDecimal(limitInUnit(rule, unit))}${sym}`;
}

/** "MCU is above 48.5 °C · 52.7 °C now". */
export function alarmBanner(rule: AlarmRule, valueC: number, unit: TempUnit): string {
  return `${alarmMessage(rule, unit)} · ${formatValue(rule, valueC, unit)} now`;
}

/** "MCU is above 48.5 °C": the message away from Live. */
export function alarmMessage(rule: AlarmRule, unit: TempUnit): string {
  return `${rule.targetName} ${STATE[rule.direction]} ${formatLimit(rule, unit)}`;
}

export function alarmValue(rule: AlarmRule, valueC: number, unit: TempUnit): string {
  return formatValue(rule, valueC, unit);
}

/** "above", "outside", "rising": how a firing rule's state reads in a summary. */
export function pastWord(rule: AlarmRule): string {
  switch (rule.direction) {
    case "above":
    case "below":
      return rule.direction;
    case "between":
      return "in range";
    case "outside":
      return "outside";
    case "rises":
      return "rising";
    case "falls":
      return "falling";
  }
}

export const ACTION_LABELS: Record<AlarmAction, string> = {
  notify: "Notify me",
  snapshot: "Take a snapshot",
  record: "Start recording",
  sound: "Play a sound",
};

export const CONDITION_LABELS: Record<AlarmCondition, string> = {
  above: "goes above",
  below: "goes below",
  between: "is between",
  outside: "is outside",
  rises: "rises faster than",
  falls: "falls faster than",
};
