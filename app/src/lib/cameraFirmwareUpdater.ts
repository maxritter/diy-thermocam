import {
  cameraApi,
  type DownloadedFirmware,
  type FirmwareCheckResult,
  type FirmwareFile,
} from "./api/camera";
import { isTauriRuntime } from "./backend";
import { commandError } from "./utils";

export interface CameraFirmwareDriver {
  isSupported(): boolean;
  check(hwVersion: number, currentFwVersion: number): Promise<FirmwareCheckResult>;
  download(args: {
    downloadUrl: string;
    checksumsUrl: string | null;
    assetName: string;
    expectedHwVersion: number;
  }): Promise<DownloadedFirmware>;
  readFile(path: string): Promise<FirmwareFile | null>;
}

export type CameraFirmwareState =
  | { kind: "idle" }
  | { kind: "checking"; hwVersion: number; silent: boolean }
  | { kind: "available"; info: FirmwareCheckResult }
  | { kind: "downloading"; info: FirmwareCheckResult }
  | { kind: "up_to_date"; info: FirmwareCheckResult }
  | { kind: "error"; message: string; silent: boolean };

export interface VerifiedDownloadBundle {
  downloaded: DownloadedFirmware;
  file: FirmwareFile;
  info: FirmwareCheckResult;
}

export interface CameraFirmwareController {
  getState(): CameraFirmwareState;
  subscribe(listener: () => void): () => void;
  check(
    hwVersion: number,
    currentFwVersion: number,
    opts?: { silent?: boolean; force?: boolean },
  ): Promise<CameraFirmwareState>;
  downloadAndVerify(): Promise<VerifiedDownloadBundle | null>;
  reset(): void;
  availableUpdate(): FirmwareCheckResult | null;
}

/**
 * The connected camera's name. Firmware 4.x reports every Teensy 4.1 board as hardware 3, so a
 * V3 and a V4 look the same to Studio: both read "Thermocam V3/V4".
 */
export function cameraModelLabel(hwVersion: number | null | undefined): string {
  switch (hwVersion) {
    case 1:
      return "Thermocam V1";
    case 2:
      return "Thermocam V2";
    case 3:
    case 4:
      return "Thermocam V3/V4";
    default:
      return "Thermocam";
  }
}

export function friendlyCameraUpdaterError(err: unknown): string {
  const detail = commandError(err).detail;
  const lower = detail.toLowerCase();
  if (
    lower.includes("network") ||
    lower.includes("could not reach") ||
    lower.includes("timed out") ||
    lower.includes("dns") ||
    lower.includes("connection")
  ) {
    return "Could not reach GitHub Releases. Check your internet connection, or flash a local .hex file offline.";
  }
  if (lower.includes("checksum") || lower.includes("sha")) {
    return "The downloaded firmware failed SHA-256 verification and was discarded.";
  }
  if (lower.includes("wrong_board") || lower.includes("targets ")) {
    return detail;
  }
  return detail.trim() || "Could not check GitHub Releases for camera firmware.";
}

export function createTauriCameraFirmwareDriver(): CameraFirmwareDriver {
  return {
    isSupported: () => isTauriRuntime(),
    check: (hwVersion, currentFwVersion) =>
      cameraApi.checkCameraFirmware(hwVersion, currentFwVersion),
    download: (args) => cameraApi.downloadCameraFirmware(args),
    readFile: (path) => cameraApi.readFirmwareFile(path),
  };
}

export function createCameraFirmwareUpdater(
  driver: CameraFirmwareDriver = createTauriCameraFirmwareDriver(),
): CameraFirmwareController {
  let state: CameraFirmwareState = { kind: "idle" };
  let lastCheckedKey: string | null = null;
  let inFlightCheck: Promise<CameraFirmwareState> | null = null;
  const listeners = new Set<() => void>();

  const setState = (next: CameraFirmwareState) => {
    state = next;
    for (const cb of listeners) cb();
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    availableUpdate() {
      if (state.kind === "available" || state.kind === "downloading") return state.info;
      return null;
    },
    reset() {
      lastCheckedKey = null;
      inFlightCheck = null;
      if (state.kind !== "idle") setState({ kind: "idle" });
    },
    async check(hwVersion, currentFwVersion, opts = {}) {
      const silent = opts.silent ?? false;
      const force = opts.force ?? false;
      if (state.kind === "downloading") return state;

      if (!driver.isSupported()) {
        if (!silent) {
          setState({
            kind: "error",
            message:
              "Online firmware checks are only available in the desktop app. Use Custom .hex… instead.",
            silent: false,
          });
        }
        return state;
      }

      const key = `${hwVersion}:${currentFwVersion}`;
      if (
        !force &&
        lastCheckedKey === key &&
        (state.kind === "available" || state.kind === "up_to_date")
      ) {
        return state;
      }
      if (inFlightCheck) return inFlightCheck;

      setState({ kind: "checking", hwVersion, silent });
      inFlightCheck = (async () => {
        try {
          const info = await driver.check(hwVersion, currentFwVersion);
          lastCheckedKey = key;
          if (info.update_available) {
            setState({ kind: "available", info });
          } else {
            setState({ kind: "up_to_date", info });
          }
          return state;
        } catch (err) {
          if (silent) {
            setState({ kind: "idle" });
          } else {
            setState({
              kind: "error",
              message: friendlyCameraUpdaterError(err),
              silent: false,
            });
          }
          return state;
        } finally {
          inFlightCheck = null;
        }
      })();
      return inFlightCheck;
    },
    async downloadAndVerify() {
      if (state.kind !== "available") return null;
      const info = state.info;
      setState({ kind: "downloading", info });
      try {
        const downloaded = await driver.download({
          downloadUrl: info.download_url,
          checksumsUrl: info.checksums_url,
          assetName: info.asset_name,
          expectedHwVersion: info.hw_version,
        });
        const file = await driver.readFile(downloaded.path);
        if (!file) {
          throw new Error("Could not read the verified firmware file from Studio's cache.");
        }
        // Return to available state until the camera finishes flashing and reconnects with the new version.
        setState({ kind: "available", info });
        return { downloaded, file, info };
      } catch (err) {
        setState({
          kind: "error",
          message: friendlyCameraUpdaterError(err),
          silent: false,
        });
        return null;
      }
    },
  };
}

export const cameraFirmwareUpdater = createCameraFirmwareUpdater();
