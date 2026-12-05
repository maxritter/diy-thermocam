import { describe, expect, test } from "bun:test";
import { act } from "@testing-library/react";
import { pixelChange } from "@/lib/changes";
import { applyCorrection } from "@/lib/correction";
import { createFrameStore, type FrameStore } from "@/lib/frameStore";
import { DEFAULT_PIPELINE } from "@/lib/pipeline";
import { generateDemoFrame } from "@/lib/thermal";
import type { RadiometryParams } from "@/lib/types";
import { DEFAULT_WEBCAM } from "@/lib/webcam";
import { renderApp } from "@/test/render";
import { type LiveTools, useLiveTools } from "./useLiveTools";

function immediateStore(): FrameStore {
  const store = createFrameStore({
    scheduler: {
      schedule: (fn) => {
        fn();
        return 0;
      },
      cancel: () => {},
    },
  });
  store.push(generateDemoFrame(5));
  return store;
}

function Harness({
  store,
  rad,
  seen,
}: {
  store: FrameStore;
  rad: RadiometryParams;
  seen: { tools: LiveTools | null };
}) {
  seen.tools = useLiveTools({
    store,
    rad,
    pipeline: DEFAULT_PIPELINE,
    away: false,
    webcam: DEFAULT_WEBCAM,
    onWebcamChange: () => {},
  });
  return null;
}

describe("changes since a reference in Live", () => {
  test("pinning with a correction on shows no change in an unchanged scene", () => {
    const store = immediateStore();
    const frame = store.getFrame();
    if (!frame) throw new Error("a frame");
    // Live reads with the camera's line plus the saved correction (+2 °C).
    const rad: RadiometryParams = {
      cal_offset: frame.cal_offset,
      cal_slope: frame.cal_slope,
      emissivity: 0.95,
      reflected_temp_c: 22,
    };
    const liveRad = { ...rad, ...applyCorrection(rad, { offset_c: 2, gain: 1 }) };
    expect(liveRad.cal_offset).not.toBe(frame.cal_offset);
    const seen: { tools: LiveTools | null } = { tools: null };
    renderApp(<Harness store={store} rad={liveRad} seen={seen} />);

    act(() => seen.tools?.imageTab.changes.onPin());
    const ref = seen.tools?.imageTab.changes.state.ref;
    if (!ref) throw new Error("pinned");
    expect(pixelChange(frame, liveRad, ref, 80, 60)).toBeCloseTo(0, 5);
    expect(seen.tools?.imageTab.changes.state.autoSpanC).toBe(0.5);
  });
});
