import { describe, expect, test } from "bun:test";
import { within } from "@testing-library/react";
import { useState } from "react";
import type { AlarmRule } from "@/lib/alarms";
import { alarmLabel } from "@/lib/alarms";
import type { Roi } from "@/lib/types";
import { renderApp } from "@/test/render";
import { type AlarmLogEntry, AlarmsTab, alarmStatus, draftFor, ruleFromDraft } from "./AlarmsTab";

const BOX: Roi = {
  id: "box1",
  label: "Box 1",
  geometry: { kind: "box", x: 10, y: 10, w: 20, h: 20 },
} as unknown as Roi;

function rule(over: Partial<AlarmRule> = {}): AlarmRule {
  return {
    id: "r1",
    enabled: true,
    target: "box1",
    targetName: "Box 1",
    direction: "above",
    limitC: 60,
    action: "notify",
    cooldownS: 5,
    ...over,
  };
}

describe("the alarm list's titles", () => {
  test("as drawn: ranges, rates, limits", () => {
    expect(alarmLabel(rule({ direction: "outside", limitC: 30, limitHighC: 45 }), "celsius")).toBe(
      "Box 1 outside 30–45\u00a0°C",
    );
    expect(alarmLabel(rule({ target: "hottest", direction: "rises", limitC: 2 }), "celsius")).toBe(
      "Hottest > 2.0\u00a0°C/min",
    );
    expect(alarmLabel(rule({ target: "hottest", direction: "falls", limitC: 2 }), "celsius")).toBe(
      "Hottest < −2.0\u00a0°C/min",
    );
    expect(alarmLabel(rule({ target: "coldest", direction: "below", limitC: 0 }), "celsius")).toBe(
      "Coldest below 0.0\u00a0°C",
    );
    expect(
      alarmLabel(rule({ direction: "between", limitC: -50, limitHighC: 500 }), "celsius"),
    ).toBe("Box 1 between −50 to 500 °C");
    expect(
      alarmLabel(rule({ direction: "between", limitC: 30.5, limitHighC: 45 }), "fahrenheit"),
    ).toBe("Box 1 between 86.9–113\u00a0°F");
  });

  test("status: since while firing, fired after a once-alarm switched itself off", () => {
    const at = new Date(2026, 11, 5, 14, 3, 12).getTime();
    expect(alarmStatus(rule(), true, at)).toBe(
      `since ${new Date(at).toLocaleTimeString(undefined, { hour12: false })}`,
    );
    expect(alarmStatus(rule({ enabled: false, once: true, firedAt: at }), false, null)).toMatch(
      /^fired /,
    );
    expect(alarmStatus(rule(), false, null)).toBe("");
    expect(alarmStatus(rule({ enabled: false, regionGone: true }), false, null)).toBe(
      "off, its region was deleted",
    );
  });
});

function Harness({ initial }: { initial: AlarmRule[] }) {
  const [rules, setRules] = useState(initial);
  const log: AlarmLogEntry[] = [];
  return (
    <AlarmsTab
      rules={rules}
      onRulesChange={setRules}
      firing={new Set()}
      since={() => null}
      log={log}
      onClearLog={() => {}}
      rois={[BOX]}
      unit="celsius"
    />
  );
}

describe("the form", () => {
  test("a range, a rate and a once-only alarm survive the round trip", () => {
    const range = ruleFromDraft(
      { ...draftFor(null, [BOX], "celsius"), direction: "outside", limit: 30, limitHigh: 45 },
      null,
      [BOX],
      "celsius",
      "x",
    );
    expect(range).toMatchObject({
      direction: "outside",
      limitC: 30,
      limitHighC: 45,
      enabled: true,
    });
    expect(draftFor(range, [BOX], "celsius")).toMatchObject({ limit: 30, limitHigh: 45 });

    const rate = ruleFromDraft(
      { ...draftFor(null, [BOX], "fahrenheit"), direction: "rises", rate: 3.6, once: true },
      null,
      [BOX],
      "fahrenheit",
      "y",
    );
    expect(rate.limitC).toBeCloseTo(2, 6);
    expect(rate.once).toBe(true);
    expect(rate.limitHighC).toBeUndefined();
    expect(draftFor(rate, [BOX], "fahrenheit")).toMatchObject({ rate: 3.6, once: true });
  });

  test("adding an alarm that is between two values and plays a sound only once", async () => {
    const { user, container } = renderApp(<Harness initial={[]} />);
    const q = within(container);
    await user.click(q.getByRole("button", { name: "New alarm" }));
    await user.selectOptions(q.getByRole("combobox", { name: "Condition" }), "between");
    const from = q.getByRole("textbox", { name: "From" });
    await user.clear(from);
    await user.type(from, "30{Enter}");
    const to = q.getByRole("textbox", { name: "To" });
    await user.clear(to);
    await user.type(to, "45{Enter}");
    await user.click(q.getByRole("button", { name: "Play a sound" }));
    await user.click(q.getByRole("button", { name: "Only once, then off" }));
    expect(q.queryByRole("textbox", { name: "Seconds between alerts" })).toBeNull();
    await user.click(q.getByRole("button", { name: "Add alarm" }));
    expect(q.getByText("Box 1 between 30–45 °C")).toBeTruthy();
    expect(q.getByRole("img", { name: "Play a sound" })).toBeTruthy();
    expect(q.getByRole("img", { name: "Only once, then off" })).toBeTruthy();
  });

  test("a rate shows one °C/min field; editing keeps the condition", async () => {
    const { user, container } = renderApp(
      <Harness
        initial={[
          rule({ target: "hottest", targetName: "Hottest point", direction: "rises", limitC: 2 }),
        ]}
      />,
    );
    const q = within(container);
    expect(q.getByText("Hottest > 2.0 °C/min")).toBeTruthy();
    await user.click(q.getByRole("button", { name: "Edit Hottest point alarm" }));
    const cond = q.getByRole("combobox", { name: "Condition" }) as HTMLSelectElement;
    expect(cond.value).toBe("rises");
    expect((q.getByRole("textbox", { name: "Rate" }) as HTMLInputElement).value).toBe("2.0");
    expect(q.queryByRole("textbox", { name: "Limit" })).toBeNull();
    await user.click(q.getByRole("button", { name: "Delete" }));
    expect(q.queryByText("Hottest > 2.0 °C/min")).toBeNull();
  });
});
