import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { act, render } from "@testing-library/react";
import { NO_SHIFT } from "@/lib/webcam";
import { WebcamLayer } from "./WebcamLayer";

// The canvas, the video and the display refresh, driven by hand.
let frames: FrameRequestCallback[] = [];
const ctx = {
  clearRect: mock(() => {}),
  drawImage: mock(() => {}),
  getImageData: mock((_x: number, _y: number, w: number, h: number) => ({
    data: new Uint8ClampedArray(w * h * 4),
  })),
  putImageData: mock(() => {}),
};
const saved = {
  raf: globalThis.requestAnimationFrame,
  caf: globalThis.cancelAnimationFrame,
  getContext: HTMLCanvasElement.prototype.getContext,
  play: HTMLMediaElement.prototype.play,
};
const videoProps = ["videoWidth", "videoHeight", "readyState"] as const;
const savedVideo = videoProps.map((p) =>
  Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, p),
);

beforeEach(() => {
  frames = [];
  for (const fn of Object.values(ctx)) fn.mockClear();
  globalThis.requestAnimationFrame = (cb) => frames.push(cb);
  globalThis.cancelAnimationFrame = () => {
    frames = [];
  };
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  HTMLMediaElement.prototype.play = async () => {};
  const values = { videoWidth: 640, videoHeight: 480, readyState: 4 };
  for (const p of videoProps) {
    Object.defineProperty(HTMLVideoElement.prototype, p, {
      configurable: true,
      get: () => values[p],
    });
  }
});

afterEach(() => {
  globalThis.requestAnimationFrame = saved.raf;
  globalThis.cancelAnimationFrame = saved.caf;
  HTMLCanvasElement.prototype.getContext = saved.getContext;
  HTMLMediaElement.prototype.play = saved.play;
  videoProps.forEach((p, i) => {
    const d = savedVideo[i];
    if (d) Object.defineProperty(HTMLVideoElement.prototype, p, d);
    else delete (HTMLVideoElement.prototype as unknown as Record<string, unknown>)[p];
  });
});

/** Runs one display refresh at `now` milliseconds. */
function tick(now: number) {
  const due = frames;
  frames = [];
  act(() => {
    for (const cb of due) cb(now);
  });
}

const stream = Object.assign(new MediaStream(), {
  getVideoTracks: () =>
    [{ getSettings: () => ({ frameRate: 30 }) }] as unknown as MediaStreamTrack[],
});

describe("WebcamLayer", () => {
  test("a 120 Hz display redraws a 30 fps webcam once per webcam picture", () => {
    const props = { stream, strength: 0.5, align: NO_SHIFT, aspect: 4 / 3 };
    const { rerender } = render(<WebcamLayer {...props} mode="edges" />);
    for (let i = 0; i < 9; i++) tick(i * (1000 / 120));
    // 0, 33.3 and 66.7 ms: three webcam pictures in nine refreshes.
    expect(ctx.drawImage).toHaveBeenCalledTimes(3);
    expect(ctx.getImageData).toHaveBeenCalledTimes(3);

    // A new strength shows at the next refresh, without waiting for the next picture.
    rerender(<WebcamLayer {...props} strength={0.9} mode="edges" />);
    tick(9 * (1000 / 120));
    expect(ctx.drawImage).toHaveBeenCalledTimes(4);
  });

  test("every display rate keeps up with a 30 fps webcam, without drawing pictures twice", () => {
    const props = { stream, strength: 0.5, align: NO_SHIFT, aspect: 4 / 3, mode: "blend" as const };
    for (const hz of [50, 60, 75, 120, 144]) {
      ctx.drawImage.mockClear();
      const { unmount } = render(<WebcamLayer {...props} />);
      // One second of refreshes: about 30 draws, whatever the display does.
      for (let i = 0; i < hz; i++) tick(i * (1000 / hz));
      const draws = ctx.drawImage.mock.calls.length;
      expect(draws >= 29 && draws <= 31, `${hz} Hz drew ${draws} times`).toBe(true);
      unmount();
    }
  });

  test("dragging the strength slider does not hold back the webcam's next picture", () => {
    const props = { stream, align: NO_SHIFT, aspect: 4 / 3, mode: "edges" as const };
    const hz = 1000 / 120;
    const { rerender } = render(<WebcamLayer {...props} strength={0.5} />);
    // One second of dragging: a new strength at every refresh.
    let t = 0;
    for (let i = 0; i < 120; i++, t += hz) {
      rerender(<WebcamLayer {...props} strength={0.3 + (i % 50) / 100} />);
      tick(t);
    }
    // Let go: the next webcam picture still shows within one webcam frame (about 34 ms).
    ctx.drawImage.mockClear();
    for (let i = 0; i < 5; i++, t += hz) tick(t);
    expect(ctx.drawImage.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  test("after a hidden window it starts again from now, not with a burst", () => {
    const props = { stream, strength: 0.5, align: NO_SHIFT, aspect: 4 / 3, mode: "blend" as const };
    render(<WebcamLayer {...props} />);
    tick(0);
    // No refresh for 5 s, then 60 Hz again: pictures at 5000 and 5033 ms, not 150 to catch up.
    for (let i = 0; i < 4; i++) tick(5000 + i * (1000 / 60));
    expect(ctx.drawImage).toHaveBeenCalledTimes(3);
  });
});
