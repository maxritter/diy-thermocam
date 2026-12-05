/**
 * A webcam's picture over the thermal image (`live.html#webcam`): blended, or its outlines in
 * white. Display only; snapshots and exports keep the thermal image.
 */

export type WebcamMode = "blend" | "edges";

/** How a webcam's picture lines up with the thermal image: a shift (fractions of the image's
 * width and height) and a size (1 fills the image). */
export interface WebcamAlign {
  dx: number;
  dy: number;
  scale: number;
}

export interface WebcamSettings {
  /** The webcam picked last (`MediaDeviceInfo.deviceId`), or null for the first one. */
  device_id: string | null;
  mode: WebcamMode;
  /** 0 to 1. */
  strength: number;
  /** Remembered per webcam. */
  align: Record<string, WebcamAlign>;
}

export const NO_SHIFT: WebcamAlign = { dx: 0, dy: 0, scale: 1 };

export const DEFAULT_WEBCAM: WebcamSettings = {
  device_id: null,
  mode: "blend",
  strength: 0.4,
  align: {},
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const num = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;

/** A line-up kept within reach: at most half the image away, a quarter to four times the size. */
export function clampAlign(a: WebcamAlign): WebcamAlign {
  return {
    dx: clamp(a.dx, -0.5, 0.5),
    dy: clamp(a.dy, -0.5, 0.5),
    scale: clamp(a.scale, 0.25, 4),
  };
}

/** Webcam settings from storage; anything unreadable falls back to the defaults. */
export function parseWebcam(value: unknown): WebcamSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_WEBCAM };
  const v = value as Record<string, unknown>;
  const align: Record<string, WebcamAlign> = {};
  if (v.align && typeof v.align === "object" && !Array.isArray(v.align)) {
    for (const [id, a] of Object.entries(v.align as Record<string, unknown>).slice(0, 16)) {
      if (!a || typeof a !== "object") continue;
      const r = a as Record<string, unknown>;
      align[id.slice(0, 256)] = clampAlign({
        dx: num(r.dx, 0),
        dy: num(r.dy, 0),
        scale: num(r.scale, 1),
      });
    }
  }
  return {
    device_id: typeof v.device_id === "string" && v.device_id ? v.device_id.slice(0, 256) : null,
    mode: v.mode === "edges" ? "edges" : "blend",
    strength: clamp(num(v.strength, DEFAULT_WEBCAM.strength), 0, 1),
    align,
  };
}

/** The line-up for a webcam, or none yet. */
export function alignFor(s: WebcamSettings, deviceId: string | null): WebcamAlign {
  return (deviceId && s.align[deviceId]) || NO_SHIFT;
}

/**
 * Outlines of a picture: Sobel gradient magnitude of its brightness, written as white pixels
 * whose opacity is the edge's strength times `strength`. `rgba` is read and written in place.
 */
export function sobelEdges(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  strength: number,
  gray: Float32Array = new Float32Array(width * height),
): void {
  const n = width * height;
  for (let i = 0; i < n; i++) {
    gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }
  const s = clamp(strength, 0, 1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      let a = 0;
      if (x > 0 && y > 0 && x < width - 1 && y < height - 1) {
        const tl = gray[i - width - 1];
        const t = gray[i - width];
        const tr = gray[i - width + 1];
        const l = gray[i - 1];
        const r = gray[i + 1];
        const bl = gray[i + width - 1];
        const b = gray[i + width];
        const br = gray[i + width + 1];
        const gx = tr + 2 * r + br - tl - 2 * l - bl;
        const gy = bl + 2 * b + br - tl - 2 * t - tr;
        // Weak gradients (sensor noise, soft shading) stay clear; strong ones go fully white.
        const m = Math.sqrt(gx * gx + gy * gy);
        a = clamp((m - 40) / 160, 0, 1);
      }
      rgba[i * 4] = 255;
      rgba[i * 4 + 1] = 255;
      rgba[i * 4 + 2] = 255;
      rgba[i * 4 + 3] = Math.round(a * s * 255);
    }
  }
}

/** macOS System Settings › Privacy & Security › Camera. */
export const CAMERA_PRIVACY_URL =
  "x-apple.systempreferences:com.apple.preference.security?Privacy_Camera";

/** The system setting that gives Studio the camera back, or null where there is none to open. */
export function cameraPrivacyUrl(platform: string): string | null {
  return platform === "mac" ? CAMERA_PRIVACY_URL : null;
}
