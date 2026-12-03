import { isTauriRuntime } from "./backend";

export type UpdateDownloadEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number } }
  | { event: "Finished" };

export interface UpdateHandle {
  currentVersion: string;
  version: string;
  date?: string;
  body?: string;
  downloadAndInstall(onEvent?: (event: UpdateDownloadEvent) => void): Promise<void>;
  close?(): Promise<void>;
}

export interface AppUpdaterDriver {
  isSupported(): boolean;
  getCurrentVersion(): Promise<string>;
  check(): Promise<UpdateHandle | null>;
  relaunch(): Promise<void>;
}

export type AppUpdaterState =
  | { kind: "idle" }
  | { kind: "checking"; silent: boolean }
  | {
      kind: "available";
      currentVersion: string;
      version: string;
      date: string | null;
      body: string | null;
    }
  | {
      kind: "downloading";
      version: string;
      downloadedBytes: number;
      totalBytes: number | null;
    }
  | { kind: "ready"; version: string }
  | { kind: "up_to_date"; currentVersion: string }
  | { kind: "unsupported"; reason: string }
  | { kind: "error"; message: string; silent: boolean };

export interface AppUpdaterController {
  getState(): AppUpdaterState;
  subscribe(listener: () => void): () => void;
  check(opts?: { silent?: boolean }): Promise<AppUpdaterState>;
  downloadAndInstall(): Promise<void>;
  restart(opts?: { busy?: boolean }): Promise<boolean>;
  /** Pending version available or downloaded (used for Gear badge & menu pill). */
  pendingVersion(): string | null;
}

export const STUDIO_RELEASES_URL = "https://github.com/maxritter/diy-thermocam/releases";

export function formatBytesMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function friendlyUpdaterError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : String(err);
  const lower = raw.toLowerCase();
  if (
    lower.includes("network") ||
    lower.includes("dns") ||
    lower.includes("timed out") ||
    lower.includes("connection") ||
    lower.includes("fetch") ||
    lower.includes("send request")
  ) {
    return "Could not reach GitHub Releases. Check your internet connection or download the latest installer manually.";
  }
  if (lower.includes("signature") || lower.includes("pubkey") || lower.includes("verify")) {
    return "The downloaded update failed signature verification and was discarded.";
  }
  if (lower.includes("404") || lower.includes("not found")) {
    return "No signed update manifest is published yet. Try again later or open GitHub Releases.";
  }
  return raw.trim() || "Could not check for updates.";
}

export function createTauriUpdaterDriver(): AppUpdaterDriver {
  return {
    isSupported: () => isTauriRuntime(),
    async getCurrentVersion() {
      const { getVersion } = await import("@tauri-apps/api/app");
      return getVersion();
    },
    async check() {
      const { check } = await import("@tauri-apps/plugin-updater");
      const update = await check();
      if (!update) return null;
      return {
        currentVersion: update.currentVersion,
        version: update.version,
        date: update.date,
        body: update.body,
        downloadAndInstall: (onEvent) => update.downloadAndInstall(onEvent),
        close: () => update.close(),
      };
    },
    async relaunch() {
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    },
  };
}

export function createAppUpdater(
  driver: AppUpdaterDriver = createTauriUpdaterDriver(),
): AppUpdaterController {
  let state: AppUpdaterState = { kind: "idle" };
  let activeHandle: UpdateHandle | null = null;
  let inFlightCheck: Promise<AppUpdaterState> | null = null;
  const listeners = new Set<() => void>();

  const setState = (next: AppUpdaterState) => {
    state = next;
    for (const cb of listeners) cb();
  };

  const releaseHandle = async () => {
    const prev = activeHandle;
    activeHandle = null;
    if (prev?.close) {
      try {
        await prev.close();
      } catch {
        // Ignore cleanup failures on stale update handles.
      }
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    pendingVersion() {
      if (state.kind === "available" || state.kind === "downloading" || state.kind === "ready") {
        return state.version;
      }
      return null;
    },
    async check(opts = {}) {
      const silent = opts.silent ?? false;
      if (state.kind === "downloading" || state.kind === "ready") {
        return state;
      }
      if (!driver.isSupported()) {
        if (!silent) {
          setState({
            kind: "unsupported",
            reason: "Automatic updates are only available in the desktop app.",
          });
        }
        return state;
      }
      if (inFlightCheck) return inFlightCheck;

      setState({ kind: "checking", silent });
      inFlightCheck = (async () => {
        try {
          const update = await driver.check();
          if (!update) {
            await releaseHandle();
            const currentVersion = await driver.getCurrentVersion().catch(() => "1.0.0");
            if (silent) {
              setState({ kind: "idle" });
            } else {
              setState({ kind: "up_to_date", currentVersion });
            }
            return state;
          }
          await releaseHandle();
          activeHandle = update;
          setState({
            kind: "available",
            currentVersion: update.currentVersion,
            version: update.version,
            date: update.date ?? null,
            body: update.body ?? null,
          });
          return state;
        } catch (err) {
          if (silent) {
            setState({ kind: "idle" });
          } else {
            setState({ kind: "error", message: friendlyUpdaterError(err), silent: false });
          }
          return state;
        } finally {
          inFlightCheck = null;
        }
      })();
      return inFlightCheck;
    },
    async downloadAndInstall() {
      if (!activeHandle || state.kind !== "available") return;
      const version = activeHandle.version;
      let downloadedBytes = 0;
      let totalBytes: number | null = null;
      setState({ kind: "downloading", version, downloadedBytes: 0, totalBytes: null });

      try {
        await activeHandle.downloadAndInstall((ev) => {
          if (ev.event === "Started") {
            totalBytes =
              typeof ev.data.contentLength === "number" && ev.data.contentLength > 0
                ? ev.data.contentLength
                : null;
            setState({ kind: "downloading", version, downloadedBytes, totalBytes });
          } else if (ev.event === "Progress") {
            downloadedBytes += ev.data.chunkLength;
            setState({ kind: "downloading", version, downloadedBytes, totalBytes });
          }
        });
        await releaseHandle();
        setState({ kind: "ready", version });
      } catch (err) {
        setState({ kind: "error", message: friendlyUpdaterError(err), silent: false });
      }
    },
    async restart(opts = {}) {
      if (state.kind !== "ready" || opts.busy) return false;
      await driver.relaunch();
      return true;
    },
  };
}

export const appUpdater = createAppUpdater();
