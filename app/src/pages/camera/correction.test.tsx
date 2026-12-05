import { describe, expect, mock, test } from "bun:test";
import { act, within } from "@testing-library/react";
import type { SavedCorrection } from "@/lib/correction";
import { createFrameStore, type FrameStore } from "@/lib/frameStore";
import { DEFAULT_PALETTES } from "@/lib/palettes";
import type { ThermalFrame } from "@/lib/types";
import { renderApp } from "@/test/render";
import { AccuracyCard, type CorrectionControl, checkedDate } from "./AccuracyCard";
import { CorrectionDialog } from "./CorrectionDialog";
import { boxReading, createBoxAverage } from "./referenceBox";

const W = 160;
const H = 120;

/** A frame reading `c` °C everywhere (or `inner` inside the reference box's left half). */
function frameAt(c: number, inner?: number): ThermalFrame {
  const raw = (t: number) => Math.round((t + 273.15) / 0.01);
  const pixels = new Uint16Array(W * H).fill(raw(c));
  if (inner !== undefined) {
    for (let y = 46; y < 74; y++) for (let x = 64; x < 80; x++) pixels[y * W + x] = raw(inner);
  }
  return {
    frame_seq: 1,
    timestamp_us: 0,
    rtc_epoch: 0,
    dropped_frames: 0,
    width: W,
    height: H,
    min_raw: Math.min(...[c, inner ?? c].map(raw)),
    max_raw: Math.max(...[c, inner ?? c].map(raw)),
    min_x: 0,
    min_y: 0,
    max_x: 0,
    max_y: 0,
    spot_temp_c: c,
    cal_offset: -273.15,
    cal_slope: 0.01,
    fpa_temp_c: 30,
    bat_pct: -1,
    usb_power: true,
    pixels,
  };
}

function instantStore(): FrameStore {
  // Every frame reaches the sampled listeners at once (`null`: nothing left pending).
  return createFrameStore({
    scheduler: {
      schedule: (fn) => {
        fn();
        return null;
      },
      cancel: () => {},
    },
  });
}

function setup() {
  const store = instantStore();
  const onTurnOn = mock((_c: SavedCorrection) => {});
  const onOpenChange = mock((_o: boolean) => {});
  const view = renderApp(
    <CorrectionDialog
      open
      onOpenChange={onOpenChange}
      store={store}
      palette={DEFAULT_PALETTES[0]}
      unit="celsius"
      rangeText="−10 to 450 °C"
      onTurnOn={onTurnOn}
    />,
  );
  const show = (c: number, inner?: number) => act(() => store.push(frameAt(c, inner)));
  const dialog = view.getByRole("dialog", { name: "Check against a reference" });
  const real = () => within(dialog).getByRole("textbox", { name: "Real temperature" });
  const button = (name: string) => within(dialog).getByRole("button", { name });
  return { ...view, store, show, dialog, real, button, onTurnOn, onOpenChange };
}

describe("the reference box", () => {
  test("reads the centre with the camera's calibration, averaged over 3 s", () => {
    const r = boxReading(frameAt(20, 25));
    expect(r?.minC).toBeCloseTo(20, 1);
    expect(r?.maxC).toBeCloseTo(25, 1);
    const avg = createBoxAverage(3000);
    avg.add({ meanC: 10, minC: 9, maxC: 11 }, 0);
    avg.add({ meanC: 20, minC: 19, maxC: 21 }, 1000);
    expect(avg.get()).toEqual({ readC: 15, spreadC: 2, samples: 2 });
    avg.add({ meanC: 30, minC: 30, maxC: 30 }, 3500);
    expect(avg.get()?.readC).toBe(25);
  });
});

describe("Check against a reference", () => {
  test("one reference, a refusal, Skip, Back and Turn on", async () => {
    const { user, show, dialog, real, button, onTurnOn } = setup();
    expect((button("Next") as HTMLButtonElement).disabled).toBe(true);
    show(156.7);
    expect(within(dialog).getByText("156.7")).toBeTruthy();

    // A value far from the reading is refused, with the reason.
    await user.type(real(), "100");
    await user.click(button("Next"));
    expect(within(dialog).getByRole("alert").textContent).toContain(
      "That's 56.7 °C away from what Studio reads",
    );
    await user.clear(real());
    await user.type(real(), "154");
    await user.click(button("Next"));
    expect(within(dialog).queryByRole("alert")).toBeNull();

    // Step 2 is optional; Back returns to the first reference as typed.
    await user.click(button("Back"));
    expect((real() as HTMLInputElement).value).toBe("154");
    show(156.7);
    await user.click(button("Next"));
    await user.click(button("Skip"));

    const rows = within(dialog).getAllByRole("row");
    expect(rows.map((r) => r.textContent?.trim())).toEqual([
      "ReferenceStudio readRealOff byCorrected",
      "Reference 1156.7 °C154.0 °C+2.7 °C154.0 °C",
    ]);
    expect(within(dialog).getByText("This camera · −10 to 450 °C")).toBeTruthy();
    await user.click(button("Turn on"));
    const saved = onTurnOn.mock.calls[0][0];
    expect(saved.gain).toBe(1);
    expect(saved.offset_c).toBeCloseTo(-2.7, 1);
    expect(saved.on).toBe(true);
    expect(saved.points).toHaveLength(1);
  });

  test("an uneven box is refused; the examples fill in their temperature", async () => {
    const { user, show, dialog, real, button } = setup();
    show(1.2, 6);
    await user.click(button("0 °C"));
    expect((real() as HTMLInputElement).value).toBe("0.0");
    await user.click(button("Next"));
    expect(within(dialog).getByRole("alert").textContent).toContain("The box isn't even");
    await user.click(button("Contact"));
    expect(document.activeElement).toBe(real());
  });

  test("a second reference too close to the first is refused", async () => {
    const { user, show, dialog, real, button } = setup();
    show(1.2);
    await user.click(button("0 °C"));
    await user.click(button("Next"));
    show(14);
    await user.type(real(), "12");
    await user.click(button("Next"));
    expect(within(dialog).getByRole("alert").textContent).toContain("only 12.0 °C apart");
  });

  test("two references correct the slope", async () => {
    const { user, show, dialog, button, onTurnOn } = setup();
    show(1.2);
    await user.click(button("0 °C"));
    await user.click(button("Next"));
    show(101.5);
    await user.click(button("100 °C"));
    await user.click(button("Next"));
    const rows = within(dialog)
      .getAllByRole("row")
      .map((r) => r.textContent?.trim());
    expect(rows[1]).toBe("Ice water1.2 °C0.0 °C+1.2 °C0.0 °C");
    expect(rows[2]).toBe("Boiling water101.5 °C100.0 °C+1.5 °C100.0 °C");
    await user.click(button("Turn on"));
    const saved = onTurnOn.mock.calls[0][0];
    expect(saved.gain).toBeCloseTo(100 / 100.3, 5);
    expect(saved.points).toHaveLength(2);
  });
});

describe("the Accuracy card", () => {
  const control = (over: Partial<CorrectionControl> = {}): CorrectionControl => ({
    cameraId: "demo",
    range: "wide",
    saved: null,
    onSave: () => {},
    onSwitch: () => {},
    store: instantStore(),
    palette: DEFAULT_PALETTES[0],
    ...over,
  });

  test("not checked: Off with the range and Check…", () => {
    const { getByText, getByRole } = renderApp(
      <AccuracyCard control={control()} unit="celsius" rangeText="−10 to 450 °C" />,
    );
    expect(getByText("Off · −10 to 450 °C")).toBeTruthy();
    expect(getByRole("button", { name: "Check…" })).toBeTruthy();
  });

  test("corrected: On, how far off it read, Check again and the switch", async () => {
    const onSwitch = mock((_on: boolean) => {});
    const saved: SavedCorrection = {
      offset_c: -2.6,
      gain: 1.01,
      points: [
        { readC: 156.7, actualC: 154 },
        { readC: 1.2, actualC: 0 },
      ],
      at: new Date(2026, 11, 5, 14).getTime(),
      on: true,
    };
    const { getByText, getByRole, user } = renderApp(
      <AccuracyCard
        control={control({ saved, onSwitch })}
        unit="celsius"
        rangeText="−10 to 450 °C"
      />,
    );
    expect(getByText("On")).toBeTruthy();
    expect(getByText(/^−10 to 450 °C · read 1\.2–2\.7 °C high · 5 \S+ 2026$/)).toBeTruthy();
    expect(getByRole("button", { name: "Check again" })).toBeTruthy();
    await user.click(getByRole("switch", { name: "Temperature correction" }));
    expect(onSwitch).toHaveBeenCalledWith(false);
  });

  test("the check date reads day first in every locale", () => {
    const at = new Date(2026, 11, 5, 14).getTime();
    for (const locale of ["en-US", "en-GB", "de-DE", "fr-FR"]) {
      const month = new Intl.DateTimeFormat(locale, { month: "short" }).format(new Date(at));
      expect(checkedDate(at, locale)).toBe(`5 ${month} 2026`);
    }
    expect(checkedDate(at, "en-US")).toBe("5 Dec 2026");
  });
});
