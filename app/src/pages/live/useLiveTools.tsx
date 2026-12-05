import { GitCompareArrows, Thermometer } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { currentPlatform } from "@/app/Toasts";
import type { ChangeView } from "@/components/ThermalViewport";
import { LineUpSurface, WebcamLayer } from "@/components/viewport/WebcamLayer";
import { cameraApi } from "@/lib/api/camera";
import { activeBands } from "@/lib/bands";
import { ChangesStore, type Reference, shownSpan } from "@/lib/changes";
import type { FrameStore } from "@/lib/frameStore";
import { type Orientation, orientationOf, viewSize } from "@/lib/orientation";
import type { DisplayPipeline, IsothermConfig, RadiometryParams } from "@/lib/types";
import {
  alignFor,
  cameraPrivacyUrl,
  clampAlign,
  NO_SHIFT,
  type WebcamAlign,
  type WebcamSettings,
} from "@/lib/webcam";
import { type ChangesControls, clockTime } from "./ChangesGroup";
import { useWebcam } from "./useWebcam";
import type { WebcamControls } from "./WebcamGroup";

const SM = { size: 14, strokeWidth: 1.75, "aria-hidden": true } as const;

export interface LiveToolsInput {
  store: FrameStore;
  rad: RadiometryParams;
  pipeline: DisplayPipeline;
  /** No image on the stage (no camera, an error) or the camera went away. */
  away: boolean;
  webcam: WebcamSettings;
  onWebcamChange: (w: WebcamSettings) => void;
}

export interface LiveTools {
  orientation: Orientation;
  /** The viewer's change map, banner and webcam layers. */
  viewport: { changes: ChangeView | null; underlay: ReactNode; overlay: ReactNode };
  /** The color scale's band marks, or the change scale. */
  scale: { bands: IsothermConfig[]; changeSpanC: number | null };
  /** The reference while changes are shown (labels, cursor, Measure rows). */
  changeRef: Reference | null;
  imageTab: { changes: ChangesControls; webcam: WebcamControls };
}

/**
 * Live's view tools beside the viewer: changes since a reference and the webcam picture. Kept
 * here so the page only wires them through.
 */
export function useLiveTools(input: LiveToolsInput): LiveTools {
  const { store, rad, pipeline, away } = input;
  const [changes] = useState(() => new ChangesStore());
  const state = useSyncExternalStore(changes.subscribe, changes.get, changes.get);
  const radRef = useRef(rad);
  radRef.current = rad;

  // Every sampled frame keeps the automatic scale current and drops a reference that no
  // longer fits; the camera going away drops it too.
  useEffect(
    () => store.subscribeSampled(() => changes.update(store.getFrame(), radRef.current)),
    [store, changes],
  );
  useEffect(() => {
    if (away) changes.unpin();
  }, [away, changes]);

  const showRef = state.show ? state.ref : null;
  const span = shownSpan(state);
  const temps = showRef ? changes.temps(rad) : null;
  const changeView = useMemo<ChangeView | null>(
    () => (showRef && temps ? { ref: showRef, temps, spanC: span } : null),
    [showRef, temps, span],
  );

  const o = orientationOf(pipeline);
  // biome-ignore lint/correctness/useExhaustiveDependencies: one object per orientation.
  const orientation = useMemo(() => o, [o.turns, o.mirror]);

  // ---------- Webcam ----------
  const w = input.webcam;
  const onWebcamChange = input.onWebcamChange;
  const wRef = useRef(w);
  wRef.current = w;
  const cam = useWebcam(w.device_id);
  const privacyUrl = cameraPrivacyUrl(currentPlatform());
  const [lining, setLining] = useState(false);
  const [draft, setDraft] = useState<WebcamAlign | null>(null);
  const saved = alignFor(w, cam.activeId);
  const align = draft ?? saved;
  const patchWebcam = useCallback(
    (patch: Partial<WebcamSettings>) => onWebcamChange({ ...wRef.current, ...patch }),
    [onWebcamChange],
  );
  const commitAlign = useCallback(
    (a: WebcamAlign) => {
      const id = cam.activeId;
      if (!id) return;
      patchWebcam({ align: { ...wRef.current.align, [id]: clampAlign(a) } });
    },
    [cam.activeId, patchWebcam],
  );
  useEffect(() => {
    if (!cam.stream) {
      setLining(false);
      setDraft(null);
    }
  }, [cam.stream]);

  const frame = store.getFrame();
  const view = viewSize(
    frame ? { width: frame.width, height: frame.height } : { width: 160, height: 120 },
    orientation,
  );

  const banner =
    changeView && !lining ? (
      <span className="lv-img-banner" data-changes-banner="">
        <GitCompareArrows {...SM} />
        Since {clockTime(changeView.ref.at)}
        <button
          type="button"
          title="Show temperatures"
          aria-label="Show temperatures"
          onClick={() => changes.setShow(false)}
        >
          <Thermometer {...SM} />
        </button>
      </span>
    ) : null;

  const overlay = (
    <>
      {banner}
      {lining && cam.stream ? (
        <LineUpSurface
          align={align}
          onAlign={setDraft}
          onCommit={commitAlign}
          onDone={() => {
            if (draft) commitAlign(draft);
            setDraft(null);
            setLining(false);
          }}
        />
      ) : null}
    </>
  );

  const underlay = cam.stream ? (
    <WebcamLayer
      stream={cam.stream}
      mode={w.mode}
      strength={w.strength}
      align={align}
      aspect={view.width / view.height}
    />
  ) : null;

  return {
    orientation,
    viewport: { changes: changeView, underlay, overlay },
    scale: {
      bands: changeView ? [] : activeBands(pipeline).map((b) => b.band),
      changeSpanC: changeView ? span : null,
    },
    changeRef: changeView ? changeView.ref : null,
    imageTab: {
      changes: {
        state,
        canPin: !away,
        onPin: () => {
          // Keep the reference on the line the readings use (with a correction applied), so
          // both sides of every change read alike.
          const fr = store.getFrame();
          const { cal_offset, cal_slope } = radRef.current;
          if (fr) changes.pin({ ...fr, cal_offset, cal_slope });
        },
        onUnpin: () => changes.unpin(),
        onShow: (show) => changes.setShow(show),
        onSpan: (c) => changes.setSpan(c),
      },
      webcam: {
        on: cam.on,
        status: cam.status,
        devices: cam.devices,
        activeId: cam.activeId,
        settings: w,
        lining,
        onToggle: cam.setOn,
        onSettings: patchWebcam,
        onLineUp: () => {
          setDraft(null);
          setLining((v) => !v);
        },
        onResetLineUp: () => {
          setDraft(null);
          commitAlign(NO_SHIFT);
        },
        onOpenPrivacy: privacyUrl
          ? () => void cameraApi.openUrl(privacyUrl).catch(() => {})
          : undefined,
      },
    },
  };
}
