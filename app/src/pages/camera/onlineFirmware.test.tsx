import { describe, expect, mock, test } from "bun:test";
import { within } from "@testing-library/react";
import type { FirmwareCheckResult } from "@/lib/api/camera";
import {
  type CameraFirmwareDriver,
  cameraModelLabel,
  createCameraFirmwareUpdater,
  friendlyCameraUpdaterError,
} from "@/lib/cameraFirmwareUpdater";
import { renderApp } from "@/test/render";
import { CameraPage } from "./CameraPage";
import { OnlineFirmwareDialog } from "./OnlineFirmwareDialog";

const V3_UPDATE: FirmwareCheckResult = {
  hw_version: 3,
  board_label: "DIY-Thermocam V3/V4 (Teensy 4.1)",
  current_fw_version: 401,
  current_version: "4.0.1",
  latest_fw_version: 402,
  latest_version: "4.0.2",
  update_available: true,
  tag: "v4.0.2",
  release_url: "https://github.com/maxritter/diy-thermocam/releases/tag/v4.0.2",
  published_at: "2026-11-30T21:00:00Z",
  notes: "On-device Emissivity menu and HalfKay bootloader trigger.",
  asset_name: "firmware.hex",
  download_url: "https://github.com/maxritter/diy-thermocam/releases/download/v4.0.2/firmware.hex",
  checksums_url:
    "https://github.com/maxritter/diy-thermocam/releases/download/v4.0.2/SHA256SUMS.txt",
};

function makeDriver(overrides: Partial<CameraFirmwareDriver> = {}): CameraFirmwareDriver {
  return {
    isSupported: () => true,
    check: async () => V3_UPDATE,
    download: async () => ({
      path: "/tmp/firmware.hex",
      name: "firmware.hex",
      sha256_hex: "b6afc6fc807627204e8dc32ce4b9f8145d7bd6de846e6f9eed47edfde8ca02f8",
      checksum_verified: true,
      total_bytes: 251804,
      block_count: 250,
      board: "teensy41",
      board_label: "V3/V4 (Teensy 4.1)",
    }),
    readFile: async (path) => ({ name: "firmware.hex", path, text: ":00000001FF\n" }),
    ...overrides,
  };
}

describe("cameraFirmwareUpdater state machine", () => {
  test("detects newer firmware, caches per (hw, fw), and downloads + verifies", async () => {
    const check = mock(async () => V3_UPDATE);
    const updater = createCameraFirmwareUpdater(makeDriver({ check }));

    const s1 = await updater.check(3, 401, { silent: true });
    expect(s1.kind).toBe("available");
    expect(updater.availableUpdate()?.latest_version).toBe("4.0.2");

    // Repeated non-forced check for same (hw, fw) hits cache without extra API call.
    await updater.check(3, 401, { silent: true });
    expect(check).toHaveBeenCalledTimes(1);

    const bundle = await updater.downloadAndVerify();
    expect(bundle).not.toBeNull();
    expect(bundle?.downloaded.board).toBe("teensy41");
    expect(bundle?.file.path).toBe("/tmp/firmware.hex");

    updater.reset();
    expect(updater.getState().kind).toBe("idle");
  });

  test("silent offline error stays idle; manual check surfaces friendly error", async () => {
    const updater = createCameraFirmwareUpdater(
      makeDriver({
        check: async () => {
          throw new Error("could not reach GitHub: dns failed");
        },
      }),
    );

    expect((await updater.check(3, 401, { silent: true })).kind).toBe("idle");
    const manual = await updater.check(3, 401, { silent: false });
    expect(manual.kind).toBe("error");
    if (manual.kind === "error") {
      expect(manual.message).toContain("internet connection");
    }
    expect(friendlyCameraUpdaterError(new Error("SHA256 mismatch"))).toContain("SHA-256");
    expect(cameraModelLabel(1)).toBe("Thermocam V1");
    expect(cameraModelLabel(2)).toBe("Thermocam V2");
    // Firmware 4.x reports V3 and V4 boards alike (Teensy 4.1).
    expect(cameraModelLabel(3)).toBe("Thermocam V3/V4");
    expect(cameraModelLabel(4)).toBe("Thermocam V3/V4");
    expect(cameraModelLabel(null)).toBe("Thermocam");
  });
});

describe("OnlineFirmwareDialog & CameraPage update banner", () => {
  test("renders available, downloading, up_to_date, and error states with custom .hex fallback", async () => {
    const onDownload = mock(() => {});
    const onCustom = mock(() => {});
    const onRetry = mock(() => {});

    const { rerender, getByRole, user } = renderApp(
      <OnlineFirmwareDialog
        open
        onOpenChange={() => {}}
        state={{ kind: "available", info: V3_UPDATE }}
        hwVersion={3}
        onCheckAgain={onRetry}
        onDownloadAndFlash={onDownload}
        onChooseCustomHex={onCustom}
      />,
    );

    const dlg = getByRole("dialog", { name: "Update camera firmware" });
    expect(within(dlg).getByText("4.0.1")).toBeTruthy();
    expect(within(dlg).getByText("4.0.2")).toBeTruthy();
    await user.click(within(dlg).getByRole("button", { name: "Download & Flash 4.0.2" }));
    expect(onDownload).toHaveBeenCalledTimes(1);
    await user.click(within(dlg).getByRole("button", { name: "Flash custom .hex…" }));
    expect(onCustom).toHaveBeenCalledTimes(1);

    rerender(
      <OnlineFirmwareDialog
        open
        onOpenChange={() => {}}
        state={{ kind: "downloading", info: V3_UPDATE }}
        hwVersion={3}
        onCheckAgain={onRetry}
        onDownloadAndFlash={onDownload}
        onChooseCustomHex={onCustom}
      />,
    );
    expect(getByRole("progressbar", { name: "Downloading firmware" })).toBeTruthy();

    rerender(
      <OnlineFirmwareDialog
        open
        onOpenChange={() => {}}
        state={{
          kind: "up_to_date",
          info: {
            ...V3_UPDATE,
            current_fw_version: 402,
            current_version: "4.0.2",
            update_available: false,
          },
        }}
        hwVersion={3}
        onCheckAgain={onRetry}
        onDownloadAndFlash={onDownload}
        onChooseCustomHex={onCustom}
      />,
    );
    expect(getByRole("dialog", { name: "Camera firmware is up to date" })).toBeTruthy();

    rerender(
      <OnlineFirmwareDialog
        open
        onOpenChange={() => {}}
        state={{ kind: "error", message: "Offline", silent: false }}
        hwVersion={3}
        onCheckAgain={onRetry}
        onDownloadAndFlash={onDownload}
        onChooseCustomHex={onCustom}
      />,
    );
    await user.click(getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  test("CameraPage displays real hardware model, inline update bar, and Custom .hex… button", async () => {
    const onOpen = mock(() => {});
    const { findByRole, user } = renderApp(
      <CameraPage
        state="camera"
        port="/dev/cu.usbmodem93126801"
        hello={{
          proto_major: 2,
          proto_minor: 0,
          fw_version: 401,
          fw_build_str: "4.0.1 (2026-11-30)",
          hw_version: 3,
          lepton_type: 1,
          sensor_w: 160,
          sensor_h: 120,
          display_w: 320,
          display_h: 240,
          diagnostic_mask: 0xff,
          teensy_uid: 1,
          capabilities: 0x03ff,
          max_chunk_size: 8192,
          heartbeat_timeout_ms: 5000,
        }}
        unit="celsius"
        buttonAction="snapshot"
        onButtonActionChange={() => {}}
        materialOnCamera={false}
        onMaterialOnCameraChange={() => {}}
        liveMaterial={{ emissivity: 0.95, reflected_c: 22 }}
        onDisconnect={() => {}}
        onUseDemo={() => {}}
        onReconnect={async () => {}}
        onOpenFirmwareUpdate={onOpen}
        firmwareUpdateState={{ kind: "available", info: V3_UPDATE }}
      />,
    );

    const card = await findByRole("region", { name: "Thermocam V3/V4" });
    expect(within(card).getByText("4.0.2 available")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Custom .hex…" })).toBeTruthy();
    await user.click(within(card).getByRole("button", { name: "Update to 4.0.2" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
