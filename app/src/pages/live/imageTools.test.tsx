import { describe, expect, mock, test } from "bun:test";
import { within } from "@testing-library/react";
import { useState } from "react";
import { type ChangesState, keepReference } from "@/lib/changes";
import { createFrameStore, type FrameStore } from "@/lib/frameStore";
import { DEFAULT_PIPELINE } from "@/lib/pipeline";
import { generateDemoFrame } from "@/lib/thermal";
import type { DisplayPipeline, Palette, RadiometryParams } from "@/lib/types";
import { DEFAULT_WEBCAM } from "@/lib/webcam";
import { renderApp } from "@/test/render";
import type { ChangesControls } from "./ChangesGroup";
import { ImageTab } from "./ImageTab";
import type { WebcamControls } from "./WebcamGroup";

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

const RAD: RadiometryParams = {
  cal_offset: -273.15,
  cal_slope: 0.01,
  emissivity: 0.95,
  reflected_temp_c: 22,
};

const PALETTES: Palette[] = [
  {
    id: "inferno",
    label: "Inferno",
    category: "Perceptual",
    firmware_id: null,
    rgb: [
      [0, 0, 0],
      [255, 255, 255],
    ],
  },
];

const NOT_PINNED: ChangesState = { ref: null, show: false, fixedSpanC: null, autoSpanC: 1 };

function Harness({
  seen,
  changes,
  webcam,
}: {
  seen: { pipeline: DisplayPipeline };
  changes?: ChangesControls;
  webcam?: WebcamControls;
}) {
  const [store] = useState(immediateStore);
  const [pipeline, setPipeline] = useState<DisplayPipeline>(DEFAULT_PIPELINE);
  seen.pipeline = pipeline;
  return (
    <ImageTab
      store={store}
      palettes={PALETTES}
      paletteId="inferno"
      recentPaletteIds={["inferno"]}
      onSelectPalette={() => {}}
      onImportPalette={async () => {}}
      range={{ mode: "manual", lo: 29315, hi: 30315 }}
      onRangeChange={() => {}}
      rad={RAD}
      unit="celsius"
      pipeline={pipeline}
      onPipelineChange={setPipeline}
      changes={changes}
      webcam={webcam}
    />
  );
}

function changesControls(state: ChangesState): ChangesControls {
  return {
    state,
    canPin: true,
    onPin: mock(() => {}),
    onUnpin: mock(() => {}),
    onShow: mock(() => {}),
    onSpan: mock(() => {}),
  };
}

function webcamControls(patch: Partial<WebcamControls>): WebcamControls {
  return {
    on: false,
    status: "off",
    devices: [],
    activeId: null,
    settings: DEFAULT_WEBCAM,
    lining: false,
    onToggle: mock(() => {}),
    onSettings: mock(() => {}),
    onLineUp: mock(() => {}),
    onResetLineUp: mock(() => {}),
    onOpenPrivacy: mock(() => {}),
    ...patch,
  };
}

describe("Rotate", () => {
  test("turns in quarter turns and shows the angle", async () => {
    const seen = {} as { pipeline: DisplayPipeline };
    const { getByRole, user } = renderApp(<Harness seen={seen} />);
    const rotate = getByRole("group", { name: "Rotate" });
    expect(rotate.textContent).toBe("0°");
    await user.click(within(rotate).getByRole("button", { name: "Turn right" }));
    expect(seen.pipeline.quarter_turns).toBe(1);
    expect(rotate.textContent).toBe("90°");
    await user.click(within(rotate).getByRole("button", { name: "Turn left" }));
    await user.click(within(rotate).getByRole("button", { name: "Turn left" }));
    expect(rotate.textContent).toBe("270°");
  });
});

describe("Highlight", () => {
  test("Off shows only Add a band; two bands hide it; Between asks from and to", async () => {
    const seen = {} as { pipeline: DisplayPipeline };
    const { getByRole, queryByRole, user } = renderApp(<Harness seen={seen} />);
    const group = getByRole("group", { name: "Highlight" });
    expect(within(group).queryByRole("group", { name: "Band 1" })).toBeNull();

    await user.click(within(group).getByRole("button", { name: "Add a band" }));
    expect(seen.pipeline.isotherm.mode).toBe("above");
    await user.click(within(group).getByRole("button", { name: "Add a band" }));
    expect(seen.pipeline.isotherm2.mode).toBe("below");
    expect(within(group).queryByRole("button", { name: "Add a band" })).toBeNull();

    // Band 2 between two temperatures.
    const band2 = within(group).getByRole("group", { name: "Band 2" });
    await user.click(within(band2).getByRole("button", { name: "Between" }));
    expect(seen.pipeline.isotherm2.mode).toBe("interval");
    expect(within(group).getByRole("textbox", { name: "Band 2 from" })).toBeTruthy();
    expect(within(group).getByRole("textbox", { name: "Band 2 to" })).toBeTruthy();

    // Band 1's color from the six.
    await user.click(within(group).getByRole("button", { name: /Band 1 color/ }));
    await user.click(getByRole("button", { name: "Magenta" }));
    expect(seen.pipeline.isotherm.color).toEqual([232, 121, 249]);

    // Removing band 1 moves band 2 up; removing it too turns highlight off.
    await user.click(within(group).getByRole("button", { name: "Remove band 1" }));
    expect(seen.pipeline.isotherm.mode).toBe("interval");
    expect(seen.pipeline.isotherm2.mode).toBe("off");
    await user.click(within(group).getByRole("button", { name: "Remove band 1" }));
    expect(seen.pipeline.isotherm.mode).toBe("off");
    expect(queryByRole("group", { name: "Band 1" })).toBeNull();
  });
});

describe("Changes", () => {
  test("not pinned: one button; pinned: the time, Show changes, the scale and the reference", async () => {
    const seen = {} as { pipeline: DisplayPipeline };
    const none = changesControls(NOT_PINNED);
    const first = renderApp(<Harness seen={seen} changes={none} />);
    await first.user.click(first.getByRole("button", { name: "Pin this image" }));
    expect(none.onPin).toHaveBeenCalled();
    first.unmount();

    const ref = keepReference(generateDemoFrame(5), new Date(2026, 11, 5, 14, 2, 10).getTime());
    const on = changesControls({ ref, show: true, fixedSpanC: null, autoSpanC: 4 });
    const { getByRole, getByText, user } = renderApp(<Harness seen={seen} changes={on} />);
    expect(getByText("14:02:10")).toBeTruthy();
    expect((getByRole("textbox", { name: /Largest change shown/ }) as HTMLInputElement).value).toBe(
      "4.0",
    );
    await user.click(getByRole("switch", { name: "Show changes" }));
    expect(on.onShow).toHaveBeenCalledWith(false);
    await user.click(getByRole("button", { name: "Pin a new reference" }));
    expect(on.onPin).toHaveBeenCalled();
    await user.click(getByRole("button", { name: "Unpin" }));
    expect(on.onUnpin).toHaveBeenCalled();
  });
});

describe("Webcam", () => {
  test("on: camera, Blend or Edges, strength and line up", async () => {
    const seen = {} as { pipeline: DisplayPipeline };
    const c = webcamControls({
      on: true,
      status: "on",
      devices: [
        { id: "a", label: "FaceTime HD Camera" },
        { id: "b", label: "Logitech C920" },
      ],
      activeId: "a",
    });
    const { getByRole, user } = renderApp(<Harness seen={seen} webcam={c} />);
    await user.selectOptions(getByRole("combobox", { name: "Camera" }), "b");
    expect(c.onSettings).toHaveBeenCalledWith({ device_id: "b" });
    await user.click(getByRole("button", { name: "Edges" }));
    expect(c.onSettings).toHaveBeenCalledWith({ mode: "edges" });
    await user.click(getByRole("button", { name: "Line up by dragging" }));
    expect(c.onLineUp).toHaveBeenCalled();
    await user.click(getByRole("button", { name: "Reset" }));
    expect(c.onResetLineUp).toHaveBeenCalled();
  });

  test("no permission: says so, opens System Settings, tries again", async () => {
    const seen = {} as { pipeline: DisplayPipeline };
    const c = webcamControls({ status: "denied" });
    const { getByRole, getByText, user } = renderApp(<Harness seen={seen} webcam={c} />);
    expect(getByText("Camera access is off.")).toBeTruthy();
    expect((getByRole("switch", { name: "Webcam" }) as HTMLInputElement).checked).toBe(false);
    await user.click(getByRole("button", { name: "System Settings" }));
    expect(c.onOpenPrivacy).toHaveBeenCalled();
    await user.click(getByRole("button", { name: "Try again" }));
    expect(c.onToggle).toHaveBeenCalledWith(true);
  });
});
