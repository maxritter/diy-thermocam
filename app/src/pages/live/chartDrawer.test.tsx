import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { act, fireEvent, screen } from "@testing-library/react";
import { createFrameStore, type FrameStore } from "@/lib/frameStore";
import { SessionSeries } from "@/lib/series";
import { generateDemoFrame } from "@/lib/thermal";
import type { RadiometryParams } from "@/lib/types";
import { renderApp } from "@/test/render";
import { ChartDrawer } from "./ChartDrawer";

/** happy-dom lays nothing out: the chart is 560 × 150 px at the page's origin. */
const realRect = Element.prototype.getBoundingClientRect;
beforeAll(() => {
  Element.prototype.getBoundingClientRect = function rect() {
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 560,
      height: 150,
      right: 560,
      bottom: 150,
      toJSON: () => ({}),
    } as DOMRect;
  };
});
afterAll(() => {
  Element.prototype.getBoundingClientRect = realRect;
});

const RAD: RadiometryParams = {
  cal_offset: -273.15,
  cal_slope: 0.01,
  emissivity: 0.95,
  reflected_temp_c: 22,
};

/** Every frame reaches the sampled listeners at once (null: nothing stays pending). */
function immediateStore(): FrameStore {
  const store = createFrameStore({
    scheduler: {
      schedule: (fn) => {
        fn();
        return null;
      },
      cancel: () => {},
    },
  });
  store.push(generateDemoFrame(1));
  return store;
}

describe("the over-time chart's markers", () => {
  test("a new chart session (a reconnect) starts without the old markers", () => {
    const store = immediateStore();
    const series = new SessionSeries();
    for (let t = 0; t <= 60_000; t += 1000) series.append(t, {});
    renderApp(
      <ChartDrawer
        store={store}
        series={series}
        rois={[]}
        rad={RAD}
        unit="celsius"
        height={220}
        onHeightChange={() => {}}
        onClear={() => {}}
        onSaveCsv={() => {}}
        onCopy={() => {}}
      />,
    );
    const chart = screen.getByRole("img", { name: /The value of each row/ });
    for (const x of [200, 400]) {
      act(() => {
        fireEvent.pointerDown(chart, { clientX: x, pointerId: 1, button: 0 });
        fireEvent.pointerUp(chart, { clientX: x, pointerId: 1 });
      });
    }
    expect(screen.queryByRole("button", { name: "Remove markers" })).not.toBeNull();

    // The camera comes back: the series starts over, and the next frame redraws the drawer.
    series.clear();
    series.startedAt -= 1; // a later session, even within the same millisecond of the test
    for (let t = 0; t <= 60_000; t += 1000) series.append(t, {});
    act(() => store.push(generateDemoFrame(2)));
    expect(screen.queryByRole("button", { name: "Remove markers" })).toBeNull();
  });
});
