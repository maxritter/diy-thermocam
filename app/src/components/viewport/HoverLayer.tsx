import type { FrameStore } from "@/lib/frameStore";
import {
  geometryToView,
  type Orientation,
  pixelToView,
  toView,
  UPRIGHT,
  viewSize,
} from "@/lib/orientation";
import type { FrameSize, Pt } from "@/lib/regions";
import type { RoiGeometry } from "@/lib/types";
import { useHover } from "@/lib/useFrame";

interface HoverLayerProps {
  store: FrameStore;
  /** The sensor's size; shapes come in sensor coordinates. */
  size: FrameSize;
  /** How the image is turned; everything is drawn on the turned image. */
  orientation?: Orientation;
  /** The shape being dragged out, before it becomes a region. */
  preview: RoiGeometry | null;
  /** Corners of a polygon being drawn. */
  polygonDraft: Pt[];
}

/**
 * What follows the pointer: the shape being drawn and the polygon's open edge to the cursor.
 * Only this layer re-renders on a mouse move.
 */
export function HoverLayer({
  store,
  size,
  orientation = UPRIGHT,
  preview,
  polygonDraft,
}: HoverLayerProps): React.JSX.Element {
  const hover = useHover(store);
  const { width: W, height: H } = viewSize(size, orientation);
  /** A pixel index's centre on the turned image. */
  const at = (x: number, y: number): Pt => {
    const [u, v] = toView([x + 0.5, y + 0.5], size, orientation);
    return [u, v];
  };

  let shape: React.JSX.Element | null = null;
  if (preview) {
    const g = geometryToView(preview, size, orientation);
    if (g.kind === "box") {
      shape = (
        <g>
          <rect className="o" x={g.x} y={g.y} width={g.w} height={g.h} />
          <rect className="a dash" x={g.x} y={g.y} width={g.w} height={g.h} />
        </g>
      );
    } else if (g.kind === "circle") {
      shape = (
        <g>
          <circle className="o" cx={g.cx + 0.5} cy={g.cy + 0.5} r={g.radius} />
          <circle className="a dash" cx={g.cx + 0.5} cy={g.cy + 0.5} r={g.radius} />
        </g>
      );
    } else if (g.kind === "line" || g.kind === "delta") {
      const p = { x1: g.x0 + 0.5, y1: g.y0 + 0.5, x2: g.x1 + 0.5, y2: g.y1 + 0.5 };
      shape = (
        <g>
          <line className="o" {...p} />
          <line className="a dash" {...p} />
        </g>
      );
    }
  }

  let draft: React.JSX.Element | null = null;
  if (polygonDraft.length > 0) {
    const corners = polygonDraft.map(([x, y]) => at(x, y));
    const pts = corners.map(([x, y]) => `${x},${y}`);
    if (hover) {
      const [hx, hy] = pixelToView(hover.x, hover.y, size, orientation);
      pts.push(`${hx + 0.5},${hy + 0.5}`);
    }
    draft = (
      <g data-polygon-draft="">
        <polyline className="o" points={pts.join(" ")} />
        <polyline className="a dash" points={pts.join(" ")} />
        {corners.map(([x, y]) => (
          <circle key={`${x}_${y}`} className="dot" cx={x} cy={y} r={1.3} />
        ))}
      </g>
    );
  }

  return (
    <svg className="st-ov" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {shape}
      {draft}
    </svg>
  );
}
