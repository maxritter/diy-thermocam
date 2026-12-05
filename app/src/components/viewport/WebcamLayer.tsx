import { Move } from "lucide-react";
import { useEffect, useRef } from "react";
import { clampAlign, sobelEdges, type WebcamAlign, type WebcamMode } from "@/lib/webcam";

const SM = { size: 14, strokeWidth: 1.75, "aria-hidden": true } as const;

/** The webcam picture is drawn this wide; outlines are found at this size too. */
const DRAW_W = 400;

interface WebcamLayerProps {
  stream: MediaStream;
  mode: WebcamMode;
  /** 0 to 1. */
  strength: number;
  align: WebcamAlign;
  /** The image's width over its height on screen. */
  aspect: number;
}

/**
 * The webcam's picture over the thermal image, filling it, shifted and sized by the line-up:
 * blended at the chosen strength, or its outlines in white. It never touches the readings.
 */
export function WebcamLayer({
  stream,
  mode,
  strength,
  align,
  aspect,
}: WebcamLayerProps): React.JSX.Element {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawRef = useRef({ mode, strength });
  drawRef.current = { mode, strength };

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    void video.play().catch(() => {});
    return () => {
      video.srcObject = null;
    };
  }, [stream]);

  useEffect(() => {
    const video = videoRef.current;
    const cv = canvasRef.current;
    if (!video || !cv) return;
    const w = DRAW_W;
    const h = Math.max(1, Math.round(DRAW_W / Math.max(0.1, aspect)));
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const gray = new Float32Array(w * h);
    // The webcam sends at most this many pictures a second; drawing more often repeats one.
    const fps = stream.getVideoTracks()[0]?.getSettings().frameRate || 30;
    const gapMs = 1000 / Math.max(1, fps);
    // The next draw is due one webcam picture after the last one was due, not after it was
    // drawn, so a 50, 75 or 144 Hz display still keeps up with the webcam. After a stall
    // (a hidden window) it starts again from now instead of catching up in a burst.
    let due = Number.NEGATIVE_INFINITY;
    let last = { mode: "", strength: -1 };
    let raf = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const { mode, strength } = drawRef.current;
      const changed = mode !== last.mode || strength !== last.strength;
      // 1 ms of slack: refresh times jitter around the moment a picture is due.
      const pictureDue = now + 1 >= due;
      if (!pictureDue && !changed) return;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh || video.readyState < 2) return;
      last = { mode, strength };
      // A redraw for a new mode or strength (a dragged slider) keeps the webcam's schedule.
      if (pictureDue) due = now - due > gapMs ? now + gapMs : due + gapMs;
      // Fill the image: crop the webcam picture to the image's shape, centred.
      const scale = Math.max(w / vw, h / vh);
      const sw = w / scale;
      const sh = h / scale;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, w, h);
      if (mode === "edges") {
        const img = ctx.getImageData(0, 0, w, h);
        sobelEdges(img.data, w, h, strength, gray);
        ctx.putImageData(img, 0, 0);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [aspect, stream]);

  const a = clampAlign(align);
  return (
    <>
      <video ref={videoRef} className="lv-webcam-src" muted playsInline />
      <canvas
        ref={canvasRef}
        className="lv-webcam"
        data-webcam={mode}
        style={{
          opacity: mode === "blend" ? strength : 1,
          transform: `translate(${a.dx * 100}%, ${a.dy * 100}%) scale(${a.scale})`,
        }}
      />
    </>
  );
}

interface LineUpProps {
  align: WebcamAlign;
  /** While dragging or scrolling. */
  onAlign: (align: WebcamAlign) => void;
  /** A drag ended or a scroll settled: the line-up to keep. */
  onCommit: (align: WebcamAlign) => void;
  onDone: () => void;
}

/** Drag to shift the webcam picture, scroll to size it; Done ends it. */
export function LineUpSurface({ align, onAlign, onCommit, onDone }: LineUpProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const live = useRef({ align, onAlign, onCommit });
  live.current = { align, onAlign, onCommit };
  const drag = useRef<{ x: number; y: number; start: WebcamAlign } | null>(null);
  const wheelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A wheel listener that may prevent scrolling the page (React's onWheel is passive).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const cur = live.current.align;
      const next = clampAlign({ ...cur, scale: cur.scale * Math.exp(-e.deltaY * 0.0015) });
      live.current.onAlign(next);
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
      wheelTimer.current = setTimeout(() => live.current.onCommit(live.current.align), 400);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
    };
  }, []);

  return (
    <div
      ref={ref}
      className="lv-lineup"
      data-lineup=""
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as Element).closest("button")) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, start: live.current.align };
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        const d = drag.current;
        const el = ref.current;
        if (!d || !el) return;
        const r = el.getBoundingClientRect();
        live.current.onAlign(
          clampAlign({
            ...d.start,
            dx: d.start.dx + (e.clientX - d.x) / Math.max(1, r.width),
            dy: d.start.dy + (e.clientY - d.y) / Math.max(1, r.height),
          }),
        );
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        if (drag.current) live.current.onCommit(live.current.align);
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <span className="lv-img-banner">
        <Move {...SM} />
        Drag to line up · scroll to resize
        <button type="button" onClick={onDone}>
          Done
        </button>
      </span>
    </div>
  );
}
