import { describe, expect, test } from "bun:test";
import { within } from "@testing-library/react";
import type { SerialPortInfo } from "@/lib/types";
import { renderApp } from "@/test/render";
import { CameraChip, type CameraChipProps, cameraTitle } from "./CameraChip";
import { windowTitle } from "./windowTitle";

const teensy = (port_name: string): SerialPortInfo => ({
  port_name,
  vid: 0x16c0,
  pid: 0x0483,
  manufacturer: "Teensyduino",
  product: "USB Serial",
  is_teensy: true,
});

const props = (over: Partial<CameraChipProps> = {}): CameraChipProps => ({
  state: "camera",
  model: "Thermocam V3/V4",
  batteryPct: null,
  ports: [teensy("/dev/cu.usbmodem93126801"), teensy("/dev/cu.usbmodem1101")],
  connectedPort: "/dev/cu.usbmodem93126801",
  onChoosePort: () => {},
  onDisconnect: () => {},
  onOpenCameraSettings: () => {},
  ...over,
});

describe("the camera's name", () => {
  test("the bar and the window title name the connected camera by its model", () => {
    const { getByRole } = renderApp(<CameraChip {...props()} />);
    expect(getByRole("button", { name: "Camera: Thermocam V3/V4" })).toBeTruthy();
    expect(windowTitle("Live", cameraTitle("camera", "Thermocam V3/V4"))).toBe(
      "Live · Thermocam V3/V4 — DIY-Thermocam Studio",
    );
    expect(cameraTitle("demo", "Thermocam V3/V4")).toBe("Demo camera");
    expect(cameraTitle("none", "Thermocam V3/V4")).toBeNull();
  });

  test("the picker names only the connected port by its model; others read Thermocam", async () => {
    const { getByRole, findByRole, user } = renderApp(<CameraChip {...props()} />);
    await user.click(getByRole("button", { name: "Camera: Thermocam V3/V4" }));
    const menu = await findByRole("menu", { name: "Camera" });
    const connected = within(menu).getByRole("menuitemradio", { name: /usbmodem93126801/ });
    expect(connected.textContent).toContain("Thermocam V3/V4");
    const other = within(menu).getByRole("menuitemradio", { name: /usbmodem1101/ });
    expect(other.textContent).toContain("Thermocam");
    expect(other.textContent).not.toContain("V3/V4");
  });

  test("while connecting, no port is named by a model yet", async () => {
    const { getByRole, findByRole, user } = renderApp(
      <CameraChip {...props({ state: "connecting" })} />,
    );
    await user.click(getByRole("button", { name: "Camera: Connecting…" }));
    const menu = await findByRole("menu", { name: "Camera" });
    for (const item of within(menu).getAllByRole("menuitemradio", { name: /usbmodem/ })) {
      expect(item.textContent).not.toContain("V3/V4");
    }
  });
});
