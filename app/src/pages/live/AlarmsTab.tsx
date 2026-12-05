import {
  Bell,
  Camera,
  CircleDot,
  History,
  type LucideIcon,
  Pencil,
  Plus,
  Repeat,
  Repeat1,
  Volume2,
} from "lucide-react";
import { useState } from "react";
import { Group } from "@/app/ui/Group";
import {
  ACTION_LABELS,
  type AlarmAction,
  type AlarmCondition,
  type AlarmRule,
  alarmLabel,
  CONDITION_LABELS,
  isRangeRule,
  isRateRule,
  limitInUnit,
  limitToC,
  TARGET_COLDEST,
  TARGET_HOTTEST,
} from "@/lib/alarms";
import { unitSymbol } from "@/lib/thermal";
import type { Roi, TempUnit } from "@/lib/types";
import { NumberField, Switch } from "./fields";

/** One line of Recent: when, which alarm, the value then. */
export interface AlarmLogEntry {
  id: string;
  at: number;
  text: string;
  value: string;
}

export interface AlarmsTabProps {
  rules: AlarmRule[];
  onRulesChange: (rules: AlarmRule[]) => void;
  /** Rules past their limit now, with the time they went past it. */
  firing: ReadonlySet<string>;
  since: (ruleId: string) => number | null;
  log: AlarmLogEntry[];
  onClearLog: () => void;
  rois: Roi[];
  unit: TempUnit;
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

const ACTION_ICONS: Record<AlarmAction, LucideIcon> = {
  notify: Bell,
  snapshot: Camera,
  record: CircleDot,
  sound: Volume2,
};

const ONCE_TITLE = "Only once, then off";
const IC = { size: 14, strokeWidth: 1.75, "aria-hidden": true } as const;
const IC_SM = { size: 12, strokeWidth: 1.75, "aria-hidden": true } as const;

let ruleSeq = 0;

/** The form's values, in the person's unit. */
export interface Draft {
  target: string;
  direction: AlarmCondition;
  /** The limit (above, below) or the range's low end (between, outside). */
  limit: number;
  /** The range's high end. */
  limitHigh: number;
  /** °/min for rises and falls. */
  rate: number;
  action: AlarmAction;
  cooldownS: number;
  once: boolean;
}

function targetsFor(rois: Roi[]): { id: string; name: string; delta: boolean }[] {
  return [
    { id: TARGET_HOTTEST, name: "Hottest point", delta: false },
    { id: TARGET_COLDEST, name: "Coldest point", delta: false },
    ...rois.map((r) => ({ id: r.id, name: r.label, delta: r.geometry.kind === "delta" })),
  ];
}

const round1 = (v: number) => Number(v.toFixed(1));

/** The form's starting values for `rule`, or for a new alarm. */
export function draftFor(rule: AlarmRule | null, rois: Roi[], unit: TempUnit): Draft {
  const inUnit = (c: number, delta = false) => round1(limitInUnit({ limitC: c, delta }, unit));
  if (!rule) {
    return {
      target: rois[0]?.id ?? TARGET_HOTTEST,
      direction: "above",
      limit: inUnit(60),
      limitHigh: inUnit(75),
      rate: inUnit(2, true),
      action: "notify",
      cooldownS: 5,
      once: false,
    };
  }
  const delta = rule.delta ?? false;
  const base: Draft = {
    target: rule.target,
    direction: rule.direction,
    limit: inUnit(rule.limitC, delta),
    limitHigh: inUnit(rule.limitHighC ?? rule.limitC + 15, delta),
    rate: inUnit(2, true),
    action: rule.action,
    cooldownS: rule.cooldownS,
    once: rule.once ?? false,
  };
  if (isRateRule(rule)) {
    return { ...base, limit: inUnit(60), limitHigh: inUnit(75), rate: inUnit(rule.limitC, true) };
  }
  if (!isRangeRule(rule)) return { ...base, limitHigh: round1(base.limit + 15) };
  return base;
}

/** The rule a saved form makes; `existing` keeps its id. */
export function ruleFromDraft(
  d: Draft,
  existing: AlarmRule | null,
  rois: Roi[],
  unit: TempUnit,
  id: string,
): AlarmRule {
  const t = targetsFor(rois).find((x) => x.id === d.target);
  const delta = t?.delta ?? existing?.delta ?? false;
  const rule: AlarmRule = {
    id: existing?.id ?? id,
    enabled: Boolean(t),
    target: d.target,
    targetName: t?.name ?? existing?.targetName ?? d.target,
    direction: d.direction,
    limitC: limitToC(d.limit, unit, delta),
    action: d.action,
    cooldownS: d.cooldownS,
    delta,
  };
  if (isRangeRule(d)) rule.limitHighC = limitToC(d.limitHigh, unit, delta);
  if (isRateRule(d)) rule.limitC = Math.abs(limitToC(d.rate, unit, true));
  if (d.once) rule.once = true;
  if (!t && existing?.regionGone) rule.regionGone = true;
  return rule;
}

/** Icon-only choices with the words in their tooltips (`.st-seg.icons`). */
function IconChoice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; icon: LucideIcon; title: string }[];
  onChange: (id: T) => void;
}): React.JSX.Element {
  return (
    <fieldset className="st-seg icons" aria-label={label}>
      {options.map(({ id, icon: Icon, title }) => (
        <button
          key={id}
          type="button"
          title={title}
          aria-label={title}
          aria-pressed={value === id}
          onClick={() => onChange(id)}
        >
          <Icon {...IC} />
        </button>
      ))}
    </fieldset>
  );
}

function AlarmForm({
  initial,
  editing,
  rois,
  unit,
  onCancel,
  onSave,
  onDelete,
}: {
  initial: Draft;
  editing: boolean;
  rois: Roi[];
  unit: TempUnit;
  onCancel: () => void;
  onSave: (d: Draft) => void;
  onDelete?: () => void;
}): React.JSX.Element {
  const [d, setD] = useState<Draft>(initial);
  const targets = targetsFor(rois);
  const target = targets.find((t) => t.id === d.target);
  const sym = unitSymbol(unit);
  return (
    <fieldset className="lv-alarm-edit" aria-label={editing ? "Edit alarm" : "New alarm"}>
      <label className="st-field">
        <span>When</span>
        <select
          className="st-select"
          value={d.target}
          onChange={(e) => setD({ ...d, target: e.target.value })}
        >
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
          {target ? null : <option value={d.target}>Deleted region</option>}
        </select>
      </label>
      <label className="st-field">
        <span className="st-vh">Condition</span>
        <select
          className="st-select"
          aria-label="Condition"
          value={d.direction}
          onChange={(e) => {
            const direction = e.target.value as AlarmCondition;
            // A range opens from the limit upwards.
            const limitHigh = d.limitHigh > d.limit ? d.limitHigh : round1(d.limit + 15);
            setD({ ...d, direction, limitHigh });
          }}
        >
          {(Object.keys(CONDITION_LABELS) as AlarmCondition[]).map((c) => (
            <option key={c} value={c}>
              {CONDITION_LABELS[c]}
            </option>
          ))}
        </select>
      </label>
      {isRangeRule(d) ? (
        <div className="lv-range">
          <NumberField
            label="From"
            value={d.limit}
            decimals={1}
            unit={sym}
            onCommit={(v) => setD({ ...d, limit: v })}
          />
          <span aria-hidden="true">–</span>
          <NumberField
            label="To"
            value={d.limitHigh}
            decimals={1}
            unit={sym}
            onCommit={(v) => setD({ ...d, limitHigh: v })}
          />
        </div>
      ) : isRateRule(d) ? (
        <div className="st-field lv-rate" title="Over the last 10 seconds">
          <NumberField
            label="Rate"
            value={d.rate}
            decimals={1}
            unit={`${sym}/min`}
            onCommit={(v) => setD({ ...d, rate: Math.abs(v) })}
          />
        </div>
      ) : (
        <div className="st-field">
          <NumberField
            label="Limit"
            value={d.limit}
            decimals={1}
            unit={sym}
            onCommit={(v) => setD({ ...d, limit: v })}
          />
        </div>
      )}
      <div className="st-field">
        <span>Then</span>
        <IconChoice
          label="Then"
          value={d.action}
          options={(Object.keys(ACTION_LABELS) as AlarmAction[]).map((a) => ({
            id: a,
            icon: ACTION_ICONS[a],
            title: ACTION_LABELS[a],
          }))}
          onChange={(action) => setD({ ...d, action })}
        />
      </div>
      <div className="st-setrow lv-every">
        <IconChoice
          label="Repeat"
          value={d.once ? "once" : "every"}
          options={[
            { id: "every", icon: Repeat, title: "Every time" },
            { id: "once", icon: Repeat1, title: ONCE_TITLE },
          ]}
          onChange={(r) => setD({ ...d, once: r === "once" })}
        />
        {d.once ? null : (
          <span style={{ width: 84 }} title="At most once every">
            <NumberField
              label="Seconds between alerts"
              value={d.cooldownS}
              decimals={0}
              unit="s"
              onCommit={(v) => setD({ ...d, cooldownS: Math.max(0, Math.round(v)) })}
            />
          </span>
        )}
      </div>
      <div className="st-row-actions" style={{ justifyContent: "flex-end" }}>
        {onDelete ? (
          <button
            className="tc-btn tc-btn-sm tc-btn-ghost"
            type="button"
            style={{ marginRight: "auto", color: "var(--tc-danger)" }}
            onClick={onDelete}
          >
            Delete
          </button>
        ) : null}
        <button className="tc-btn tc-btn-sm tc-btn-ghost" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="tc-btn tc-btn-sm tc-btn-primary" type="button" onClick={() => onSave(d)}>
          {editing ? "Save alarm" : "Add alarm"}
        </button>
      </div>
    </fieldset>
  );
}

/** The status after a row's icons: "since 14:03:12", "fired 13:58:40", or why it is off. */
export function alarmStatus(rule: AlarmRule, firing: boolean, since: number | null): string {
  if (rule.regionGone) return "off, its region was deleted";
  if (firing && rule.enabled) return since !== null ? `since ${clock(since)}` : "";
  if (!rule.enabled && rule.once && rule.firedAt !== undefined)
    return `fired ${clock(rule.firedAt)}`;
  return "";
}

/** "1 firing", "2 firing". */
export function firingSummary(rules: AlarmRule[], firing: ReadonlySet<string>): string {
  return `${rules.filter((r) => firing.has(r.id)).length} firing`;
}

/** A small icon whose tooltip says what it means. */
function Glyph({ icon: Icon, title }: { icon: LucideIcon; title: string }): React.JSX.Element {
  return (
    <span className="lv-glyph" role="img" aria-label={title} title={title}>
      <Icon {...IC_SM} />
    </span>
  );
}

/** The Alarms tab (`live.html#alarms`). */
export function AlarmsTab({
  rules,
  onRulesChange,
  firing,
  since,
  log,
  onClearLog,
  rois,
  unit,
}: AlarmsTabProps): React.JSX.Element {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const firingCount = rules.filter((r) => firing.has(r.id)).length;

  const save = (d: Draft, existing: AlarmRule | null) => {
    const next = ruleFromDraft(d, existing, rois, unit, `alarm_${Date.now()}_${ruleSeq++}`);
    onRulesChange(
      existing ? rules.map((r) => (r.id === existing.id ? next : r)) : [...rules, next],
    );
    setEditing(null);
  };

  return (
    <>
      <Group
        icon={Bell}
        title="Alarms"
        aside={firingCount > 0 ? firingSummary(rules, firing) : undefined}
      >
        <div className="lv-alarms">
          {rules.map((rule) => {
            if (editing === rule.id) {
              return (
                <AlarmForm
                  key={rule.id}
                  initial={draftFor(rule, rois, unit)}
                  editing
                  rois={rois}
                  unit={unit}
                  onCancel={() => setEditing(null)}
                  onSave={(d) => save(d, rule)}
                  onDelete={() => {
                    onRulesChange(rules.filter((r) => r.id !== rule.id));
                    setEditing(null);
                  }}
                />
              );
            }
            const isFiring = firing.has(rule.id);
            const status = alarmStatus(rule, isFiring, since(rule.id));
            return (
              <div
                key={rule.id}
                className={`lv-alarm${isFiring ? " firing" : ""}${rule.enabled ? "" : " off"}`}
              >
                <Switch
                  label={`${rule.targetName} alarm on`}
                  checked={rule.enabled}
                  onChange={(on) =>
                    onRulesChange(
                      rules.map((r) =>
                        r.id === rule.id
                          ? {
                              ...r,
                              enabled: on && !r.regionGone,
                              firedAt: on ? undefined : r.firedAt,
                            }
                          : r,
                      ),
                    )
                  }
                />
                <span className="t">{alarmLabel(rule, unit)}</span>
                <button
                  className="st-icon-btn"
                  type="button"
                  aria-label={`Edit ${rule.targetName} alarm`}
                  title="Edit"
                  onClick={() => setEditing(rule.id)}
                >
                  <Pencil {...IC} />
                </button>
                <span className="s">
                  <Glyph icon={ACTION_ICONS[rule.action]} title={ACTION_LABELS[rule.action]} />
                  {rule.once ? <Glyph icon={Repeat1} title={ONCE_TITLE} /> : null}
                  {status ? <span>{status}</span> : null}
                </span>
              </div>
            );
          })}
          {editing === "new" ? (
            <AlarmForm
              initial={draftFor(null, rois, unit)}
              editing={false}
              rois={rois}
              unit={unit}
              onCancel={() => setEditing(null)}
              onSave={(d) => save(d, null)}
            />
          ) : (
            <div className="st-row-actions">
              <button className="tc-btn tc-btn-sm" type="button" onClick={() => setEditing("new")}>
                <Plus {...IC} />
                New alarm
              </button>
            </div>
          )}
        </div>
      </Group>
      <Group
        icon={History}
        title="Recent"
        aside={
          log.length > 0 ? (
            <button className="st-link" type="button" onClick={onClearLog}>
              Clear
            </button>
          ) : undefined
        }
      >
        {log.length > 0 ? (
          <div className="lv-log">
            {log.map((e) => (
              <div key={e.id}>
                <span className="tm">{clock(e.at)}</span>
                <span>{e.text}</span>
                <span className="v">{e.value}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="lv-log-empty">Alarms that fire are listed here.</p>
        )}
      </Group>
    </>
  );
}
