import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { act, fireEvent, within } from "@testing-library/react";
import { useState } from "react";
import { ColorbarHistogram } from "@/components/ColorbarHistogram";
import { ThermalViewport } from "@/components/ThermalViewport";
import { keepReference } from "@/lib/changes";
import { createFrameStore, type FrameStore } from "@/lib/frameStore";
import { DEFAULT_PALETTES } from "@/lib/palettes";
import { DEFAULT_PIPELINE } from "@/lib/pipeline";
import { generateDemoFrame } from "@/lib/thermal";
import type { DisplayPipeline, RadiometryParams, Roi, RoiTool, ThermalFrame } from "@/lib/types";
import { renderApp } from "@/test/render";
import { Toolbar } from "./Toolbar";

/** A quarter-turned image is drawn 480 × 640 at the page's origin: 4 screen px per pixel. */
const SCALE = 4;
const realRect = HTMLElement.prototype.getBoundingClientRect;
beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = function rect() {
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 120 * SCALE,
      height: 160 * SCALE,
      right: 120 * SCALE,
      bottom: 160 * SCALE,
      toJSON: () => ({}),
    } as DOMRect;
  };
});
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = realRect;
});

const RAD: RadiometryParams = {
  cal_offset: -273.15,
  cal_slope: 0.01,
  emissivity: 0.95,
  reflected_temp_c: 22,
};

const TURNED: DisplayPipeline = { ...DEFAULT_PIPELINE, upscaler: "nearest", quarter_turns: 1 };

function immediateStore(frame: ThermalFrame): FrameStore {
  const store = createFrameStore({
    scheduler: {
      schedule: (fn) => {
        fn();
        return 0;
      },
      cancel: () => {},
    },
  });
  store.push(frame);
  return store;
}

function Harness({
  store,
  seen,
  pipeline = TURNED,
  changes = null,
  initialRois = [],
}: {
  store: FrameStore;
  seen: { rois: Roi[] };
  pipeline?: DisplayPipeline;
  changes?: React.ComponentProps<typeof ThermalViewport>["changes"];
  /** Regions already there, the first one selected. */
  initialRois?: Roi[];
}) {
  const [rois, setRois] = useState<Roi[]>(initialRois);
  const [selected, setSelected] = useState<string | null>(initialRois[0]?.id ?? null);
  const [tool, setTool] = useState<RoiTool>("select");
  seen.rois = rois;
  return (
    <div>
      <Toolbar
        tool={tool}
        onToolChange={setTool}
        showHotCold={false}
        onToggleHotCold={() => {}}
        showLoupe={false}
        onToggleLoupe={() => {}}
        showGrid={false}
        gridSize={[4, 3]}
        onGridChange={() => {}}
      />
      <ThermalViewport
        store={store}
        palette={DEFAULT_PALETTES[0]}
        range={{ mode: "auto" }}
        rad={RAD}
        pipeline={pipeline}
        unit="celsius"
        rois={rois}
        selectedRoiId={selected}
        tool={tool}
        showHotCold={false}
        showGrid={false}
        gridCols={4}
        gridRows={3}
        zoom={1}
        changes={changes}
        onRoisChange={setRois}
        onSelectRoi={setSelected}
        onToolChange={setTool}
      />
    </div>
  );
}

/** Pointer events at screen pixels of the turned image (view coordinates × SCALE). */
const at = (x: number, y: number) => ({
  clientX: x * SCALE,
  clientY: y * SCALE,
  pointerId: 1,
  button: 0,
  buttons: 1,
});

describe("a quarter-turned image", () => {
  test("is portrait, and a box drawn and dragged on it stays in sensor coordinates", async () => {
    const store = immediateStore(generateDemoFrame(3));
    const seen = { rois: [] as Roi[] };
    const { container, getByRole, user } = renderApp(<Harness store={store} seen={seen} />);
    const surface = container.querySelector("[data-viewport-surface]") as HTMLElement;
    expect(surface.style.aspectRatio).toBe("120 / 160");
    expect(surface.getAttribute("data-orientation")).toBe("90");

    // Drag a box on screen from (10, 20) to (40, 30) in view pixels.
    await user.click(
      within(getByRole("toolbar", { name: "Measuring tools" })).getByRole("button", {
        name: "Box",
      }),
    );
    act(() => {
      fireEvent.pointerDown(surface, at(10, 20));
      fireEvent.pointerMove(surface, at(25, 25));
      fireEvent.pointerMove(surface, at(40, 30));
      fireEvent.pointerUp(surface, at(40, 30));
    });
    // A clockwise turn puts view (u, v) at sensor (v, 120 − u): x 20…30, y 80…110.
    expect(seen.rois).toHaveLength(1);
    expect(seen.rois[0].geometry).toEqual({ kind: "box", x: 20, y: 80, w: 10, h: 30 });

    // It is drawn where it was dragged: view x 10…40, y 20…30.
    const rect = container.querySelector("svg.st-ov rect.w, svg.st-ov rect.a") as SVGRectElement;
    expect(rect.getAttribute("x")).toBe("10");
    expect(rect.getAttribute("y")).toBe("20");
    expect(rect.getAttribute("width")).toBe("30");
    expect(rect.getAttribute("height")).toBe("10");
    // Its label sits under it on screen, upright.
    const chip = container.querySelector("[data-region-label]") as HTMLElement;
    expect(chip.style.left).toBe(`${(25 / 120) * 100}%`);
    expect(chip.style.top).toBe(`${(30 / 160) * 100}%`);

    // Dragging it 10 px to the right on screen moves it 10 rows up in the sensor.
    act(() => {
      fireEvent.pointerDown(surface, at(25, 25));
      fireEvent.pointerMove(surface, at(30, 25));
      fireEvent.pointerMove(surface, at(35, 25));
      fireEvent.pointerUp(surface, at(35, 25));
    });
    expect(seen.rois[0].geometry).toEqual({ kind: "box", x: 20, y: 70, w: 10, h: 30 });
  });

  test("a circle's handle is drawn where it resizes the circle", () => {
    const store = immediateStore(generateDemoFrame(3));
    const seen = { rois: [] as Roi[] };
    const circle: Roi = {
      id: "c",
      label: "Circle 1",
      geometry: { kind: "circle", cx: 40, cy: 30, radius: 10 },
      emissivity_override: null,
      reflected_temp_override_c: null,
      visible: true,
    };
    const { container } = renderApp(<Harness store={store} seen={seen} initialRois={[circle]} />);
    const surface = container.querySelector("[data-viewport-surface]") as HTMLElement;
    // The sensor handle (50.5, 30.5), right of the centre, is below it after a clockwise turn.
    const handle = container.querySelector(".st-handle") as HTMLElement;
    expect(Number.parseFloat(handle.style.left)).toBeCloseTo((89.5 / 120) * 100, 5);
    expect(Number.parseFloat(handle.style.top)).toBeCloseTo((50.5 / 160) * 100, 5);

    // Dragging the drawn handle 5 px further out on screen makes the circle 5 px larger.
    act(() => {
      fireEvent.pointerDown(surface, at(89.5, 50.5));
      fireEvent.pointerMove(surface, at(89.5, 53));
      fireEvent.pointerMove(surface, at(89.5, 55.5));
      fireEvent.pointerUp(surface, at(89.5, 55.5));
    });
    const g = seen.rois[0].geometry;
    if (g.kind !== "circle") throw new Error("a circle");
    expect([g.cx, g.cy]).toEqual([40, 30]);
    expect(g.radius).toBeGreaterThan(14);
  });

  test("the cursor reads the sensor pixel under it", () => {
    const store = immediateStore(generateDemoFrame(3));
    const { container } = renderApp(<Harness store={store} seen={{ rois: [] }} />);
    const surface = container.querySelector("[data-viewport-surface]") as HTMLElement;
    // View pixel (5, 7) is sensor pixel (7, 114) after a clockwise turn.
    act(() => {
      fireEvent.pointerMove(surface, { ...at(5.5, 7.5), buttons: 0 });
    });
    const hover = store.getHover();
    expect(hover && [hover.x, hover.y]).toEqual([7, 114]);
  });

  test("labels read the change since the reference while changes are shown", () => {
    const frame = generateDemoFrame(3);
    const ref = keepReference(frame);
    const warmer = { ...frame, pixels: frame.pixels.map((v) => v + 200) };
    const store = immediateStore(warmer);
    const roi: Roi = {
      id: "b",
      label: "Box 1",
      geometry: { kind: "box", x: 20, y: 20, w: 10, h: 10 },
      emissivity_override: null,
      reflected_temp_override_c: null,
      visible: true,
    };
    const { container } = renderApp(
      <ThermalViewport
        store={store}
        palette={DEFAULT_PALETTES[0]}
        range={{ mode: "auto" }}
        rad={RAD}
        pipeline={TURNED}
        unit="celsius"
        rois={[roi]}
        selectedRoiId={null}
        tool="select"
        showHotCold={false}
        showGrid={false}
        gridCols={4}
        gridRows={3}
        zoom={1}
        changes={{ ref, temps: new Float32Array(frame.pixels.length), spanC: 4 }}
        onRoisChange={() => {}}
        onSelectRoi={() => {}}
        onToolChange={() => {}}
      />,
    );
    const chip = container.querySelector("[data-region-label]") as HTMLElement;
    // 200 counts × 0.01 °C, read with emissivity 0.95: a little over +2 °C.
    expect(chip.textContent).toMatch(/Box 1\+2\.\d °C/);
  });
});

describe("the color scale", () => {
  test("outlines each band at its edges, in its color, and labels the edges", () => {
    const store = immediateStore(generateDemoFrame(3));
    const { container } = renderApp(
      <ColorbarHistogram
        store={store}
        palette={DEFAULT_PALETTES[0]}
        range={{ mode: "manual", lo: 29315, hi: 30315 }}
        onRangeChange={() => {}}
        rad={{ ...RAD, emissivity: 1 }}
        unit="celsius"
        bands={[
          { mode: "above", low_c: 0, high_c: 27.5, color: [52, 211, 120] },
          { mode: "interval", low_c: 21, high_c: 23, color: [56, 189, 248] },
        ]}
      />,
    );
    const bands = Array.from(container.querySelectorAll<HTMLElement>(".st-cbar .band"));
    expect(bands).toHaveLength(2);
    // 20 °C at the bottom, 30 °C at the top: above 27.5 is the top quarter.
    expect(bands[0].style.top).toBe("0%");
    expect(Number.parseFloat(bands[0].style.height)).toBeCloseTo(25, 5);
    expect(bands[0].style.color.replace(/,/g, "")).toBe("rgb(52 211 120)");
    const edges = Array.from(container.querySelectorAll(".st-cbar .band-edge")).map(
      (e) => e.textContent,
    );
    expect(edges).toEqual(["27.5", "23.0", "21.0"]);
  });

  test("shows ± the change span while changes are shown", () => {
    const store = immediateStore(generateDemoFrame(3));
    const { container } = renderApp(
      <ColorbarHistogram
        store={store}
        palette={DEFAULT_PALETTES[0]}
        range={{ mode: "auto" }}
        onRangeChange={() => {}}
        rad={RAD}
        unit="celsius"
        changeSpanC={4}
      />,
    );
    const text = container.querySelector(".st-cbar")?.textContent;
    expect(text).toBe("+4.0 °C0−4.0 °C");
    expect(container.querySelector(".st-cbar .handle")).toBeNull();
  });
});
