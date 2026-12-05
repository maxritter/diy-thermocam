import { afterEach, describe, expect, mock, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { CAMERA_PRIVACY_URL, cameraPrivacyUrl, DEFAULT_WEBCAM } from "@/lib/webcam";
import { renderApp } from "@/test/render";
import { useWebcam } from "./useWebcam";
import { type WebcamControls, WebcamGroup } from "./WebcamGroup";

function controls(patch: Partial<WebcamControls>): WebcamControls {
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
    ...patch,
  };
}

describe("camera access refused", () => {
  test("only macOS has a camera setting to open", () => {
    expect(cameraPrivacyUrl("mac")).toBe(CAMERA_PRIVACY_URL);
    expect(cameraPrivacyUrl("windows")).toBeNull();
    expect(cameraPrivacyUrl("linux")).toBeNull();
  });

  test("without a setting to open, no System Settings button; Try again stays", async () => {
    const c = controls({ status: "denied" });
    const { getByText, queryByRole, getByRole, user } = renderApp(<WebcamGroup c={c} />);
    expect(getByText("Camera access is off.")).toBeTruthy();
    expect(queryByRole("button", { name: "System Settings" })).toBeNull();
    await user.click(getByRole("button", { name: "Try again" }));
    expect(c.onToggle).toHaveBeenCalledWith(true);
  });
});

type Listener = () => void;

function fakeTrack() {
  const listeners = new Map<string, Listener[]>();
  return {
    stop: mock(() => {}),
    getSettings: () => ({ deviceId: "cam-1" }),
    addEventListener: (type: string, fn: Listener) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    removeEventListener: () => {},
    fire: (type: string) => {
      for (const fn of listeners.get(type) ?? []) fn();
    },
  };
}

describe("useWebcam", () => {
  const saved = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  afterEach(() => {
    if (saved) Object.defineProperty(navigator, "mediaDevices", saved);
    else delete (navigator as unknown as Record<string, unknown>).mediaDevices;
  });

  test("a webcam unplugged while on: the picture goes and it says none is found", async () => {
    const track = fakeTrack();
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: mock(async () => stream),
        enumerateDevices: async () => [{ kind: "videoinput", deviceId: "cam-1", label: "Cam" }],
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
    const { result } = renderHook(() => useWebcam(null));
    await act(async () => result.current.setOn(true));
    expect(result.current.status).toBe("on");
    expect(result.current.stream).not.toBeNull();

    await act(async () => track.fire("ended"));
    expect(result.current.status).toBe("missing");
    expect(result.current.on).toBe(false);
    expect(result.current.stream).toBeNull();
    expect(track.stop).toHaveBeenCalled();
  });
});
