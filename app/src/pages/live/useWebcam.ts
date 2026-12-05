import { useCallback, useEffect, useRef, useState } from "react";

/** Where the webcam stands: off, asking, showing, refused by the system, or none found. */
export type WebcamStatus = "off" | "starting" | "on" | "denied" | "missing";

export interface WebcamDevice {
  id: string;
  label: string;
}

export interface WebcamState {
  /** The person turned it on (the switch). */
  on: boolean;
  status: WebcamStatus;
  stream: MediaStream | null;
  devices: WebcamDevice[];
  /** The webcam showing now. */
  activeId: string | null;
  setOn: (on: boolean) => void;
}

function hasMedia(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

async function listCameras(): Promise<WebcamDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === "videoinput")
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }));
}

function stop(stream: MediaStream | null): void {
  for (const t of stream?.getTracks() ?? []) t.stop();
}

/**
 * Live's webcam: opened while the switch is on, on the chosen webcam (or the first one), and
 * closed when it goes off or Live goes away. A refusal turns the switch off and says so.
 */
export function useWebcam(deviceId: string | null): WebcamState {
  const [on, setOnState] = useState(false);
  const [status, setStatus] = useState<WebcamStatus>("off");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [devices, setDevices] = useState<WebcamDevice[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const setOn = useCallback((next: boolean) => {
    setOnState(next);
    if (!next) setStatus("off");
  }, []);

  useEffect(() => {
    if (!on) return;
    if (!hasMedia()) {
      setStatus("missing");
      setOnState(false);
      return;
    }
    let cancelled = false;
    setStatus("starting");
    const open = async (id: string | null): Promise<MediaStream> =>
      navigator.mediaDevices.getUserMedia({
        audio: false,
        video: id ? { deviceId: { exact: id } } : true,
      });
    (async () => {
      let s: MediaStream;
      try {
        try {
          s = await open(deviceId);
        } catch (err) {
          // The webcam picked last is gone: take the first one there is.
          const name = (err as { name?: string })?.name;
          if (deviceId && (name === "OverconstrainedError" || name === "NotFoundError")) {
            s = await open(null);
          } else {
            throw err;
          }
        }
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name;
        setStatus(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "missing");
        setOnState(false);
        return;
      }
      if (cancelled) {
        stop(s);
        return;
      }
      // Unplugged or taken by another app: drop the frozen picture and say none is found.
      s.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (cancelled) return;
        setStatus("missing");
        setOnState(false);
      });
      streamRef.current = s;
      setStream(s);
      setActiveId(s.getVideoTracks()[0]?.getSettings().deviceId ?? deviceId);
      setStatus("on");
      try {
        setDevices(await listCameras());
      } catch {
        // The list only names the webcams; the picture shows without it.
      }
    })();
    return () => {
      cancelled = true;
      stop(streamRef.current);
      streamRef.current = null;
      setStream(null);
    };
  }, [on, deviceId]);

  // A webcam plugged in or out while on.
  useEffect(() => {
    if (!on || !navigator.mediaDevices?.addEventListener) return;
    const onChange = () => {
      listCameras()
        .then(setDevices)
        .catch(() => {});
    };
    navigator.mediaDevices.addEventListener("devicechange", onChange);
    return () => navigator.mediaDevices.removeEventListener("devicechange", onChange);
  }, [on]);

  return { on, status, stream, devices, activeId, setOn };
}
