/**
 * How the image is turned on screen: mirrored (left ↔ right), then turned clockwise in
 * quarter turns. Readings, regions and `.DAT` files stay in the sensor's own orientation; the
 * viewer maps between sensor and view coordinates. Twin of Rust's `orientation.rs`.
 */

export type QuarterTurns = 0 | 1 | 2 | 3;

export interface Orientation {
  turns: QuarterTurns;
  mirror: boolean;
}

export interface Size {
  width: number;
  height: number;
}

export const UPRIGHT: Orientation = { turns: 0, mirror: false };

export function isUpright(o: Orientation): boolean {
  return o.turns === 0 && !o.mirror;
}

export function sameOrientation(a: Orientation, b: Orientation): boolean {
  return a.turns === b.turns && a.mirror === b.mirror;
}

/** The image's size on screen. */
export function viewSize(size: Size, o: Orientation): Size {
  return o.turns % 2 === 1 ? { width: size.height, height: size.width } : size;
}

/** A continuous sensor point (pixel edges at whole numbers) on screen. */
export function toView(p: [number, number], size: Size, o: Orientation): [number, number] {
  let [u, v] = p;
  let w = size.width;
  let h = size.height;
  if (o.mirror) u = w - u;
  for (let i = 0; i < o.turns; i++) {
    [u, v] = [h - v, u];
    [w, h] = [h, w];
  }
  return [u, v];
}

/** The inverse of `toView`: a point on screen back in sensor coordinates. */
export function toSensor(p: [number, number], size: Size, o: Orientation): [number, number] {
  let [u, v] = p;
  // Undo the turns one at a time, starting from the turned size.
  let { width: w, height: h } = viewSize(size, o);
  for (let i = 0; i < o.turns; i++) {
    // Inverse of (u, v) → (h − v, u) where h was the height before the turn (now the width).
    [u, v] = [v, w - u];
    [w, h] = [h, w];
  }
  if (o.mirror) u = size.width - u;
  return [u, v];
}

/** Where sensor pixel (x, y) lands on screen (pixel indices). */
export function pixelToView(x: number, y: number, size: Size, o: Orientation): [number, number] {
  const [u, v] = toView([x + 0.5, y + 0.5], size, o);
  return [Math.floor(u), Math.floor(v)];
}

/** Which sensor pixel sits at screen pixel (x, y). */
export function pixelToSensor(x: number, y: number, size: Size, o: Orientation): [number, number] {
  const [u, v] = toSensor([x + 0.5, y + 0.5], size, o);
  return [Math.floor(u), Math.floor(v)];
}

/**
 * The 3 × 3 matrix (a, b, c, d, e, f as in SVG `matrix()`) that maps sensor coordinates to
 * screen coordinates, so whole shapes can be drawn once and turned.
 */
export function viewMatrix(
  size: Size,
  o: Orientation,
): [number, number, number, number, number, number] {
  // Start with the identity and compose mirror, then each quarter turn.
  let m: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const mul = (
    p: [number, number, number, number, number, number],
    q: [number, number, number, number, number, number],
  ): [number, number, number, number, number, number] => [
    // p ∘ q (apply q first, then p)
    p[0] * q[0] + p[2] * q[1],
    p[1] * q[0] + p[3] * q[1],
    p[0] * q[2] + p[2] * q[3],
    p[1] * q[2] + p[3] * q[3],
    p[0] * q[4] + p[2] * q[5] + p[4],
    p[1] * q[4] + p[3] * q[5] + p[5],
  ];
  let w = size.width;
  let h = size.height;
  if (o.mirror) m = mul([-1, 0, 0, 1, w, 0], m);
  for (let i = 0; i < o.turns; i++) {
    // (u, v) → (h − v, u)
    m = mul([0, 1, -1, 0, h, 0], m);
    [w, h] = [h, w];
  }
  return m;
}

/** "rotate", "mirror" and the rest of a Rust pipeline for this orientation. */
export function pipelineOrientation(o: Orientation): {
  quarter_turns: number;
  flip_horizontal: boolean;
  rotate_180: false;
} {
  return { quarter_turns: o.turns, flip_horizontal: o.mirror, rotate_180: false };
}

/** The orientation a pipeline shows: `rotate_180` (older pipelines) adds two turns. */
export function orientationOf(p: {
  quarter_turns?: number;
  rotate_180?: boolean;
  flip_horizontal?: boolean;
}): Orientation {
  const turns = ((((p.quarter_turns ?? 0) + (p.rotate_180 ? 2 : 0)) % 4) + 4) % 4;
  return { turns: turns as QuarterTurns, mirror: !!p.flip_horizontal };
}

/** Rust's `RenderSpec.orientation` for what Live shows (snapshots, Copy image, batch export). */
export function renderOrientation(p: {
  quarter_turns?: number;
  rotate_180?: boolean;
  flip_horizontal?: boolean;
}): { quarter_turns: number; mirror: boolean } {
  const o = orientationOf(p);
  return { quarter_turns: o.turns, mirror: o.mirror };
}

/** A quarter turn further clockwise (+1) or counter-clockwise (−1). */
export function turned(turns: QuarterTurns, step: 1 | -1): QuarterTurns {
  return ((((turns + step) % 4) + 4) % 4) as QuarterTurns;
}

type Geometry =
  | { kind: "spot"; x: number; y: number; kernel: number; show_raw: boolean }
  | { kind: "box"; x: number; y: number; w: number; h: number }
  | { kind: "circle"; cx: number; cy: number; radius: number }
  | { kind: "polygon"; points: [number, number][] }
  | { kind: "line"; x0: number; y0: number; x1: number; y1: number }
  | { kind: "delta"; x0: number; y0: number; x1: number; y1: number };

/**
 * A region's shape on screen, in view coordinates, so it is drawn (and labelled) upright on the
 * turned image. Spots, circle centres, polygon corners and line ends are pixel indices (drawn at
 * their centres); a box spans whole pixels.
 */
export function geometryToView<G extends Geometry>(g: G, size: Size, o: Orientation): G {
  if (isUpright(o)) return g;
  const at = (x: number, y: number): [number, number] => {
    const [u, v] = toView([x + 0.5, y + 0.5], size, o);
    return [u - 0.5, v - 0.5];
  };
  switch (g.kind) {
    case "spot": {
      const [x, y] = at(g.x, g.y);
      return { ...g, x, y };
    }
    case "box": {
      const [ax, ay] = toView([g.x, g.y], size, o);
      const [bx, by] = toView([g.x + g.w, g.y + g.h], size, o);
      return {
        ...g,
        x: Math.min(ax, bx),
        y: Math.min(ay, by),
        w: Math.abs(bx - ax),
        h: Math.abs(by - ay),
      };
    }
    case "circle": {
      const [cx, cy] = at(g.cx, g.cy);
      return { ...g, cx, cy };
    }
    case "polygon":
      return { ...g, points: g.points.map(([x, y]) => at(x, y)) };
    case "line":
    case "delta": {
      const [x0, y0] = at(g.x0, g.y0);
      const [x1, y1] = at(g.x1, g.y1);
      return { ...g, x0, y0, x1, y1 };
    }
  }
  return g;
}

/** A direction in sensor coordinates as it points on screen (for resize cursors). */
export function directionToView(dx: number, dy: number, o: Orientation): [number, number] {
  let [x, y] = [o.mirror ? -dx : dx, dy];
  for (let i = 0; i < o.turns; i++) [x, y] = [-y, x];
  return [x, y];
}
