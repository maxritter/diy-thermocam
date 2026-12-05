//! How a picture is turned for viewing and export: mirrored (left ↔ right), then turned
//! clockwise in quarter turns. Readings, regions and `.DAT` files stay in the sensor's own
//! orientation; only rendered pictures turn, and region shapes turn with them.
//! Twin of `app/src/lib/orientation.ts`.

use serde::{Deserialize, Serialize};

use crate::roi::{Roi, RoiGeometry};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Orientation {
    /// Clockwise quarter turns, 0 to 3.
    #[serde(default)]
    pub quarter_turns: u8,
    /// Left and right swapped, before turning.
    #[serde(default)]
    pub mirror: bool,
}

impl Orientation {
    #[must_use]
    pub fn new(quarter_turns: u8, mirror: bool) -> Self {
        Self {
            quarter_turns: quarter_turns % 4,
            mirror,
        }
    }

    #[must_use]
    pub fn is_identity(self) -> bool {
        self.quarter_turns.is_multiple_of(4) && !self.mirror
    }

    /// The picture's size once turned.
    #[must_use]
    pub fn size(self, width: u16, height: u16) -> (u16, u16) {
        if self.quarter_turns % 2 == 1 {
            (height, width)
        } else {
            (width, height)
        }
    }

    /// Where sensor pixel `(x, y)` lands (pixel indices).
    #[must_use]
    pub fn pixel(self, x: u16, y: u16, width: u16, height: u16) -> (u16, u16) {
        let (mut x, mut y) = (x.min(width - 1), y.min(height - 1));
        let (mut w, mut h) = (width, height);
        if self.mirror {
            x = w - 1 - x;
        }
        for _ in 0..self.quarter_turns % 4 {
            // A clockwise quarter turn: (x, y) → (h − 1 − y, x), and the size swaps.
            (x, y) = (h - 1 - y, x);
            (w, h) = (h, w);
        }
        (x, y)
    }

    /// Where the continuous point `(u, v)` lands (pixel edges at whole numbers).
    #[must_use]
    pub fn point(self, u: f32, v: f32, width: u16, height: u16) -> (f32, f32) {
        let (mut u, mut v) = (u, v);
        let (mut w, mut h) = (f32::from(width), f32::from(height));
        if self.mirror {
            u = w - u;
        }
        for _ in 0..self.quarter_turns % 4 {
            (u, v) = (h - v, u);
            (w, h) = (h, w);
        }
        (u, v)
    }
}

/// The pixels turned and mirrored, with the new width and height.
#[must_use]
pub fn orient_pixels(
    pixels: &[u16],
    width: u16,
    height: u16,
    o: Orientation,
) -> (Vec<u16>, u16, u16) {
    if o.is_identity() || width == 0 || height == 0 {
        return (pixels.to_vec(), width, height);
    }
    let (ow, oh) = o.size(width, height);
    let mut out = vec![0u16; usize::from(ow) * usize::from(oh)];
    for y in 0..height {
        for x in 0..width {
            let (nx, ny) = o.pixel(x, y, width, height);
            out[usize::from(ny) * usize::from(ow) + usize::from(nx)] =
                pixels[usize::from(y) * usize::from(width) + usize::from(x)];
        }
    }
    (out, ow, oh)
}

/// A region's shape on the turned picture. Spots, boxes, lines, differences and circle centres
/// are pixel indices; polygon corners are continuous coordinates.
#[must_use]
pub fn orient_geometry(g: &RoiGeometry, width: u16, height: u16, o: Orientation) -> RoiGeometry {
    if o.is_identity() || width == 0 || height == 0 {
        return g.clone();
    }
    let px = |x: u16, y: u16| o.pixel(x, y, width, height);
    match g {
        RoiGeometry::Spot {
            x,
            y,
            kernel,
            show_raw,
        } => {
            let (x, y) = px(*x, *y);
            RoiGeometry::Spot {
                x,
                y,
                kernel: *kernel,
                show_raw: *show_raw,
            }
        }
        RoiGeometry::Box { x, y, w, h } => {
            let x1 = x.saturating_add(w.saturating_sub(1)).min(width - 1);
            let y1 = y.saturating_add(h.saturating_sub(1)).min(height - 1);
            let (ax, ay) = px(*x, *y);
            let (bx, by) = px(x1, y1);
            RoiGeometry::Box {
                x: ax.min(bx),
                y: ay.min(by),
                w: ax.abs_diff(bx) + 1,
                h: ay.abs_diff(by) + 1,
            }
        }
        RoiGeometry::Circle { cx, cy, radius } => {
            // The centre is a pixel index: turn it like one.
            let (u, v) = o.point(cx + 0.5, cy + 0.5, width, height);
            RoiGeometry::Circle {
                cx: u - 0.5,
                cy: v - 0.5,
                radius: *radius,
            }
        }
        RoiGeometry::Polygon { points } => RoiGeometry::Polygon {
            points: points
                .iter()
                .map(|p| {
                    let (u, v) = o.point(p[0], p[1], width, height);
                    [u, v]
                })
                .collect(),
        },
        RoiGeometry::Line { x0, y0, x1, y1 } => {
            let (a, b) = px(*x0, *y0);
            let (c, d) = px(*x1, *y1);
            RoiGeometry::Line {
                x0: a,
                y0: b,
                x1: c,
                y1: d,
            }
        }
        RoiGeometry::Delta { x0, y0, x1, y1 } => {
            let (a, b) = px(*x0, *y0);
            let (c, d) = px(*x1, *y1);
            RoiGeometry::Delta {
                x0: a,
                y0: b,
                x1: c,
                y1: d,
            }
        }
    }
}

/// Regions turned with the picture.
#[must_use]
pub fn orient_rois(rois: &[Roi], width: u16, height: u16, o: Orientation) -> Vec<Roi> {
    rois.iter()
        .map(|r| Roi {
            geometry: orient_geometry(&r.geometry, width, height, o),
            ..r.clone()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::radiometry::RadiometryParams;
    use crate::roi::evaluate_roi;

    fn ramp(w: u16, h: u16) -> Vec<u16> {
        (0..u32::from(w) * u32::from(h))
            .map(|i| 3000 + i as u16)
            .collect()
    }

    #[test]
    fn quarter_turn_moves_pixels_clockwise() {
        // 3 × 2: a b c / d e f  →  turned clockwise (2 × 3): d a / e b / f c
        let px = vec![1, 2, 3, 4, 5, 6];
        let (out, w, h) = orient_pixels(&px, 3, 2, Orientation::new(1, false));
        assert_eq!((w, h), (2, 3));
        assert_eq!(out, vec![4, 1, 5, 2, 6, 3]);
    }

    #[test]
    fn four_quarter_turns_and_two_mirrors_change_nothing() {
        let px = ramp(160, 120);
        let mut cur = (px.clone(), 160u16, 120u16);
        for _ in 0..4 {
            cur = orient_pixels(&cur.0, cur.1, cur.2, Orientation::new(1, false));
        }
        assert_eq!(cur.0, px);
        let m = orient_pixels(&px, 160, 120, Orientation::new(0, true));
        let back = orient_pixels(&m.0, 160, 120, Orientation::new(0, true));
        assert_eq!(back.0, px);
    }

    #[test]
    fn half_turn_matches_the_old_rotate_180() {
        let px = vec![1, 2, 3, 4, 5, 6];
        let (out, w, h) = orient_pixels(&px, 3, 2, Orientation::new(2, false));
        assert_eq!((w, h), (3, 2));
        assert_eq!(out, vec![6, 5, 4, 3, 2, 1]);
    }

    #[test]
    fn regions_read_the_same_pixels_after_turning() {
        let px = ramp(160, 120);
        let rad = RadiometryParams::default();
        let shapes = [
            RoiGeometry::Spot {
                x: 12,
                y: 30,
                kernel: 3,
                show_raw: false,
            },
            RoiGeometry::Box {
                x: 37,
                y: 40,
                w: 24,
                h: 20,
            },
            RoiGeometry::Circle {
                cx: 80.0,
                cy: 60.0,
                radius: 9.5,
            },
            RoiGeometry::Polygon {
                points: vec![[20.0, 20.0], [60.5, 25.0], [40.0, 70.25]],
            },
            RoiGeometry::Line {
                x0: 5,
                y0: 100,
                x1: 150,
                y1: 10,
            },
        ];
        for turns in 0..4 {
            for mirror in [false, true] {
                let o = Orientation::new(turns, mirror);
                let (opx, ow, oh) = orient_pixels(&px, 160, 120, o);
                for g in &shapes {
                    let roi = Roi {
                        id: "r".into(),
                        label: "r".into(),
                        geometry: g.clone(),
                        emissivity_override: None,
                        reflected_temp_override_c: None,
                        visible: true,
                    };
                    let a = evaluate_roi(&roi, &px, 160, 120, rad);
                    let turned = orient_rois(std::slice::from_ref(&roi), 160, 120, o);
                    let b = evaluate_roi(&turned[0], &opx, ow, oh, rad);
                    assert_eq!(a.min_raw, b.min_raw, "{g:?} turns {turns} mirror {mirror}");
                    assert_eq!(a.max_raw, b.max_raw, "{g:?} turns {turns} mirror {mirror}");
                    if !matches!(g, RoiGeometry::Line { .. }) {
                        assert_eq!(a.pixel_count, b.pixel_count, "{g:?} turns {turns}");
                    }
                }
            }
        }
    }
}
