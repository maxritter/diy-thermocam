//! High-resolution Studio-grade anti-aliased vector + Geist typography compositor for exports.
//! Renders colorbar with 48-bin histogram & round ticks, ROI overlays with dark-halo strokes and
//! translucent rounded pills, Hot/Cold/Center markers, temperature grid, and metadata info bar
//! directly at target export resolution (up to 4K+).

use std::sync::OnceLock;

use ab_glyph::{Font, FontRef, PxScale, ScaleFont};
use serde::{Deserialize, Serialize};

use crate::imaging::DisplayPipeline;
use crate::palettes::Palette;
use crate::radiometry::{raw_to_object_c, RadiometryParams, TempUnit};
use crate::roi::{IsothermConfig, IsothermMode, Roi, RoiGeometry, RoiStats};

static GEIST_SANS_BYTES: &[u8] = include_bytes!("../../assets/fonts/Geist-SemiBold.ttf");
static GEIST_MONO_BYTES: &[u8] = include_bytes!("../../assets/fonts/GeistMono-Medium.ttf");

fn sans_font() -> &'static FontRef<'static> {
    static FONT: OnceLock<FontRef<'static>> = OnceLock::new();
    FONT.get_or_init(|| FontRef::try_from_slice(GEIST_SANS_BYTES).expect("embedded Geist sans"))
}

fn mono_font() -> &'static FontRef<'static> {
    static FONT: OnceLock<FontRef<'static>> = OnceLock::new();
    FONT.get_or_init(|| FontRef::try_from_slice(GEIST_MONO_BYTES).expect("embedded Geist mono"))
}

/// Studio's four region accent dot colors (`--s-1` .. `--s-4` in dark stage palette).
const ROI_DOT_COLORS: [[u8; 3]; 4] = [
    [93, 163, 229],  // #5da3e5
    [247, 178, 59],  // #f7b23b
    [196, 161, 255], // #c4a1ff
    [111, 211, 159], // #6fd39f
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ExportTheme {
    #[default]
    Dark,
    Light,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum RoiLabelDetail {
    #[default]
    Compact,
    Full,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct ThemePalette {
    pub bg: [u8; 3],
    pub fg: [u8; 3],
    pub muted: [u8; 3],
    pub line: [u8; 3],
    pub hist: [u8; 3],
    pub hist_alpha: f32,
    pub tick: [u8; 3],
    pub border: [u8; 3],
    pub border_alpha: f32,
}

impl ExportTheme {
    #[must_use]
    pub(crate) fn palette(self) -> ThemePalette {
        match self {
            Self::Dark => ThemePalette {
                bg: [11, 12, 14],
                fg: [243, 244, 246],
                muted: [166, 171, 180],
                line: [42, 45, 52],
                hist: [255, 255, 255],
                hist_alpha: 0.40,
                tick: [115, 120, 130],
                border: [255, 255, 255],
                border_alpha: 0.18,
            },
            Self::Light => ThemePalette {
                bg: [255, 255, 255],
                fg: [23, 23, 23],
                muted: [82, 82, 82],
                line: [226, 228, 232],
                hist: [23, 23, 23],
                hist_alpha: 0.26,
                tick: [115, 115, 115],
                border: [0, 0, 0],
                border_alpha: 0.16,
            },
        }
    }
}

/// Everything the HUD compositor needs to draw onto an exported RGB canvas.
pub struct HudParams<'a> {
    pub pixels: &'a [u16],
    pub sensor_w: u16,
    pub sensor_h: u16,
    pub min_raw: u16,
    pub max_raw: u16,
    pub min_c: f32,
    pub max_c: f32,
    pub rad: RadiometryParams,
    pub unit: TempUnit,
    pub palette: &'a Palette,
    pub pipeline: &'a DisplayPipeline,
    pub rois: &'a [Roi],
    pub roi_stats: &'a [RoiStats],
    pub roi_colors: &'a [Option<u8>],
    pub roi_detail: RoiLabelDetail,
    pub show_regions: bool,
    pub show_hot_cold: bool,
    pub show_center: bool,
    pub show_grid: bool,
    pub grid_cols: u8,
    pub grid_rows: u8,
    pub show_colorbar: bool,
    pub show_histogram: bool,
    pub show_info_bar: bool,
    pub theme: ExportTheme,
    pub title: Option<&'a str>,
    pub subtitle: Option<&'a str>,
}

pub struct RgbCanvas<'a> {
    pub buf: &'a mut [u8],
    pub w: usize,
    pub h: usize,
}

impl<'a> RgbCanvas<'a> {
    #[inline]
    pub fn blend_px(&mut self, x: isize, y: isize, color: [u8; 3], alpha: f32) {
        if alpha <= 0.001 || x < 0 || y < 0 || x >= self.w as isize || y >= self.h as isize {
            return;
        }
        let a = alpha.clamp(0.0, 1.0);
        let idx = (y as usize * self.w + x as usize) * 3;
        let inv = 1.0 - a;
        self.buf[idx] = (f32::from(self.buf[idx]) * inv + f32::from(color[0]) * a + 0.5) as u8;
        self.buf[idx + 1] =
            (f32::from(self.buf[idx + 1]) * inv + f32::from(color[1]) * a + 0.5) as u8;
        self.buf[idx + 2] =
            (f32::from(self.buf[idx + 2]) * inv + f32::from(color[2]) * a + 0.5) as u8;
    }

    pub fn fill_rect(
        &mut self,
        x: isize,
        y: isize,
        rw: isize,
        rh: isize,
        color: [u8; 3],
        alpha: f32,
    ) {
        if rw <= 0 || rh <= 0 || alpha <= 0.001 {
            return;
        }
        let x0 = x.max(0);
        let y0 = y.max(0);
        let x1 = (x + rw).min(self.w as isize);
        let y1 = (y + rh).min(self.h as isize);
        for py in y0..y1 {
            for px in x0..x1 {
                self.blend_px(px, py, color, alpha);
            }
        }
    }

    /// Anti-aliased rounded rectangle fill using signed distance to rounded box.
    #[allow(clippy::too_many_arguments)]
    pub fn fill_round_rect(
        &mut self,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        radius: f32,
        color: [u8; 3],
        alpha: f32,
    ) {
        if w <= 0.0 || h <= 0.0 || alpha <= 0.001 {
            return;
        }
        let r = radius.min(w * 0.5).min(h * 0.5).max(0.0);
        let cx = x + w * 0.5;
        let cy = y + h * 0.5;
        let bx = w * 0.5 - r;
        let by = h * 0.5 - r;
        let x0 = (x.floor() as isize - 1).max(0);
        let y0 = (y.floor() as isize - 1).max(0);
        let x1 = ((x + w).ceil() as isize + 1).min(self.w as isize);
        let y1 = ((y + h).ceil() as isize + 1).min(self.h as isize);
        for py in y0..y1 {
            let dy = (py as f32 + 0.5 - cy).abs() - by;
            let qy = dy.max(0.0);
            for px in x0..x1 {
                let dx = (px as f32 + 0.5 - cx).abs() - bx;
                let qx = dx.max(0.0);
                let dist = qx.hypot(qy) + dx.max(dy).min(0.0) - r;
                let cov = (0.5 - dist).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_px(px, py, color, alpha * cov);
                }
            }
        }
    }

    /// Anti-aliased rounded rectangle border stroke.
    #[allow(clippy::too_many_arguments)]
    pub fn stroke_round_rect(
        &mut self,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        radius: f32,
        thickness: f32,
        color: [u8; 3],
        alpha: f32,
    ) {
        if w <= 0.0 || h <= 0.0 || thickness <= 0.0 || alpha <= 0.001 {
            return;
        }
        let r = radius.min(w * 0.5).min(h * 0.5).max(0.0);
        let cx = x + w * 0.5;
        let cy = y + h * 0.5;
        let bx = w * 0.5 - r;
        let by = h * 0.5 - r;
        let half_t = thickness * 0.5;
        let margin = half_t.ceil() as isize + 1;
        let x0 = (x.floor() as isize - margin).max(0);
        let y0 = (y.floor() as isize - margin).max(0);
        let x1 = ((x + w).ceil() as isize + margin).min(self.w as isize);
        let y1 = ((y + h).ceil() as isize + margin).min(self.h as isize);
        for py in y0..y1 {
            let dy = (py as f32 + 0.5 - cy).abs() - by;
            let qy = dy.max(0.0);
            for px in x0..x1 {
                let dx = (px as f32 + 0.5 - cx).abs() - bx;
                let qx = dx.max(0.0);
                let dist = (qx.hypot(qy) + dx.max(dy).min(0.0) - r).abs() - half_t;
                let cov = (0.5 - dist).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_px(px, py, color, alpha * cov);
                }
            }
        }
    }

    pub fn fill_circle(&mut self, cx: f32, cy: f32, r: f32, color: [u8; 3], alpha: f32) {
        let x0 = ((cx - r - 1.0).floor() as isize).max(0);
        let y0 = ((cy - r - 1.0).floor() as isize).max(0);
        let x1 = ((cx + r + 1.0).ceil() as isize).min(self.w as isize);
        let y1 = ((cy + r + 1.0).ceil() as isize).min(self.h as isize);
        for py in y0..y1 {
            let dy = py as f32 + 0.5 - cy;
            for px in x0..x1 {
                let dx = px as f32 + 0.5 - cx;
                let dist = dx.hypot(dy) - r;
                let cov = (0.5 - dist).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_px(px, py, color, alpha * cov);
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn stroke_ellipse(
        &mut self,
        cx: f32,
        cy: f32,
        rx: f32,
        ry: f32,
        thickness: f32,
        color: [u8; 3],
        alpha: f32,
    ) {
        let rx = rx.max(1.0);
        let ry = ry.max(1.0);
        let half_t = thickness * 0.5;
        let pad = half_t + 1.5;
        let x0 = ((cx - rx - pad).floor() as isize).max(0);
        let y0 = ((cy - ry - pad).floor() as isize).max(0);
        let x1 = ((cx + rx + pad).ceil() as isize).min(self.w as isize);
        let y1 = ((cy + ry + pad).ceil() as isize).min(self.h as isize);
        let mean_r = (rx + ry) * 0.5;
        for py in y0..y1 {
            let dy = py as f32 + 0.5 - cy;
            let ny = dy / ry;
            for px in x0..x1 {
                let dx = px as f32 + 0.5 - cx;
                let nx = dx / rx;
                let k0 = nx.hypot(ny);
                if k0 < 1e-4 {
                    continue;
                }
                let k1 = (nx / rx).hypot(ny / ry);
                let approx_dist = if k1 > 1e-6 {
                    (k0 - 1.0) * k0 / k1
                } else {
                    (k0 - 1.0) * mean_r
                };
                let d = approx_dist.abs() - half_t;
                let cov = (0.5 - d).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_px(px, py, color, alpha * cov);
                }
            }
        }
    }

    /// Anti-aliased line segment with rounded caps.
    #[allow(clippy::too_many_arguments)]
    pub fn draw_aa_line(
        &mut self,
        x0: f32,
        y0: f32,
        x1: f32,
        y1: f32,
        thickness: f32,
        color: [u8; 3],
        alpha: f32,
    ) {
        let half_t = thickness * 0.5;
        let pad = half_t + 1.5;
        let min_x = (x0.min(x1) - pad).floor().max(0.0) as isize;
        let max_x = (x0.max(x1) + pad).ceil().min(self.w as f32) as isize;
        let min_y = (y0.min(y1) - pad).floor().max(0.0) as isize;
        let max_y = (y0.max(y1) + pad).ceil().min(self.h as f32) as isize;
        let vx = x1 - x0;
        let vy = y1 - y0;
        let len2 = vx * vx + vy * vy;
        for py in min_y..max_y {
            let fy = py as f32 + 0.5 - y0;
            for px in min_x..max_x {
                let fx = px as f32 + 0.5 - x0;
                let t = if len2 > 1e-6 {
                    ((fx * vx + fy * vy) / len2).clamp(0.0, 1.0)
                } else {
                    0.0
                };
                let dx = fx - vx * t;
                let dy = fy - vy * t;
                let dist = dx.hypot(dy) - half_t;
                let cov = (0.5 - dist).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_px(px, py, color, alpha * cov);
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn draw_dashed_line(
        &mut self,
        x0: f32,
        y0: f32,
        x1: f32,
        y1: f32,
        thickness: f32,
        dash: f32,
        gap: f32,
        color: [u8; 3],
        alpha: f32,
    ) {
        let total = (x1 - x0).hypot(y1 - y0);
        if total < 1e-3 {
            return;
        }
        let ux = (x1 - x0) / total;
        let uy = (y1 - y0) / total;
        let mut pos = 0.0;
        let step = (dash + gap).max(2.0);
        while pos < total {
            let end = (pos + dash).min(total);
            self.draw_aa_line(
                x0 + ux * pos,
                y0 + uy * pos,
                x0 + ux * end,
                y0 + uy * end,
                thickness,
                color,
                alpha,
            );
            pos += step;
        }
    }

    pub fn draw_halo_line(
        &mut self,
        x0: f32,
        y0: f32,
        x1: f32,
        y1: f32,
        stroke: f32,
        color: [u8; 3],
    ) {
        self.draw_aa_line(x0, y0, x1, y1, stroke * 2.25, [0, 0, 0], 0.55);
        self.draw_aa_line(x0, y0, x1, y1, stroke, color, 1.0);
    }

    pub fn draw_halo_rect(&mut self, x: f32, y: f32, w: f32, h: f32, stroke: f32, color: [u8; 3]) {
        self.stroke_round_rect(x, y, w, h, 0.0, stroke * 2.25, [0, 0, 0], 0.55);
        self.stroke_round_rect(x, y, w, h, 0.0, stroke, color, 1.0);
    }

    pub fn draw_halo_ellipse(
        &mut self,
        cx: f32,
        cy: f32,
        rx: f32,
        ry: f32,
        stroke: f32,
        color: [u8; 3],
    ) {
        self.stroke_ellipse(cx, cy, rx, ry, stroke * 2.25, [0, 0, 0], 0.55);
        self.stroke_ellipse(cx, cy, rx, ry, stroke, color, 1.0);
    }

    /// Crisp filled equilateral-ish indicator triangle (`up = true` for hot ▲, `false` for cold ▼).
    pub fn fill_triangle(&mut self, cx: f32, cy: f32, w: f32, h: f32, up: bool, color: [u8; 3]) {
        let x0 = ((cx - w * 0.5 - 1.0).floor() as isize).max(0);
        let x1 = ((cx + w * 0.5 + 1.0).ceil() as isize).min(self.w as isize);
        let y0 = ((cy - h * 0.5 - 1.0).floor() as isize).max(0);
        let y1 = ((cy + h * 0.5 + 1.0).ceil() as isize).min(self.h as isize);
        let top = cy - h * 0.5;
        let bot = cy + h * 0.5;
        for py in y0..y1 {
            let fy = py as f32 + 0.5;
            if fy < top - 0.5 || fy > bot + 0.5 {
                continue;
            }
            let frac = ((fy - top) / h.max(1.0)).clamp(0.0, 1.0);
            let half_w = if up { frac } else { 1.0 - frac } * (w * 0.5);
            let y_cov = ((fy - top + 0.5).min(bot + 0.5 - fy)).clamp(0.0, 1.0);
            for px in x0..x1 {
                let fx = (px as f32 + 0.5 - cx).abs();
                let x_cov = (half_w + 0.5 - fx).clamp(0.0, 1.0);
                let cov = x_cov * y_cov;
                if cov > 0.0 {
                    self.blend_px(px, py, color, cov);
                }
            }
        }
    }

    fn measure_text(font: &FontRef<'_>, size: f32, text: &str) -> f32 {
        let scaled = font.as_scaled(PxScale::from(size));
        let mut x = 0.0f32;
        let mut prev = None;
        for ch in text.chars() {
            let id = scaled.glyph_id(ch);
            if let Some(p) = prev {
                x += scaled.kern(p, id);
            }
            x += scaled.h_advance(id);
            prev = Some(id);
        }
        x
    }

    /// Draw anti-aliased text with top-left `(x, top_y)` using `ab_glyph`.
    pub fn draw_text(
        &mut self,
        font: &FontRef<'_>,
        size: f32,
        x: f32,
        top_y: f32,
        text: &str,
        color: [u8; 3],
    ) -> f32 {
        let scaled = font.as_scaled(PxScale::from(size));
        let baseline = top_y + scaled.ascent();
        let mut pen_x = x;
        let mut prev = None;
        for ch in text.chars() {
            let id = scaled.glyph_id(ch);
            if let Some(p) = prev {
                pen_x += scaled.kern(p, id);
            }
            let glyph =
                id.with_scale_and_position(PxScale::from(size), ab_glyph::point(pen_x, baseline));
            if let Some(outlined) = font.outline_glyph(glyph) {
                let bb = outlined.px_bounds();
                outlined.draw(|gx, gy, cov| {
                    if cov > 0.005 {
                        let px = bb.min.x as isize + gx as isize;
                        let py = bb.min.y as isize + gy as isize;
                        self.blend_px(px, py, color, cov);
                    }
                });
            }
            pen_x += scaled.h_advance(id);
            prev = Some(id);
        }
        pen_x - x
    }
}

enum PillLead {
    None,
    Dot([u8; 3]),
    HotTri,
    ColdTri,
}

#[derive(Clone, Copy)]
enum PillAnchor {
    Above,
    Below,
    Right,
    Point {
        edge_l: bool,
        edge_r: bool,
        edge_t: bool,
    },
}

#[allow(clippy::too_many_arguments)]
fn draw_studio_pill(
    cv: &mut RgbCanvas<'_>,
    ax: f32,
    ay: f32,
    anchor: PillAnchor,
    bounds: (f32, f32, f32, f32),
    font_px: f32,
    lead: PillLead,
    sans_part: Option<&str>,
    mono_part: &str,
) {
    let sans = sans_font();
    let mono = mono_font();
    let pad_x = (font_px * 0.56).max(5.0);
    let pad_y = (font_px * 0.28).max(2.5);
    let gap = (font_px * 0.44).max(4.0);
    let dot_r = (font_px * 0.28).max(2.5);
    let tri_w = (font_px * 0.62).max(5.0);
    let tri_h = (font_px * 0.48).max(4.0);

    let lead_w = match lead {
        PillLead::None => 0.0,
        PillLead::Dot(_) => dot_r * 2.0 + gap,
        PillLead::HotTri | PillLead::ColdTri => tri_w + gap,
    };
    let sans_w = sans_part.map_or(0.0, |s| RgbCanvas::measure_text(sans, font_px, s));
    let mid_gap = if sans_part.is_some() && !mono_part.is_empty() {
        gap
    } else {
        0.0
    };
    let mono_w = if mono_part.is_empty() {
        0.0
    } else {
        RgbCanvas::measure_text(mono, font_px, mono_part)
    };
    let content_w = lead_w + sans_w + mid_gap + mono_w;
    let pw = content_w + pad_x * 2.0;
    let ph = font_px * 1.15 + pad_y * 2.0;
    let offset = (font_px * 0.62).max(6.0);

    let (mut px, mut py) = match anchor {
        PillAnchor::Above => (ax - pw * 0.5, ay - ph - offset),
        PillAnchor::Below => (ax - pw * 0.5, ay + offset),
        PillAnchor::Right => (ax + offset, ay - ph * 0.5),
        PillAnchor::Point {
            edge_l,
            edge_r,
            edge_t,
        } => {
            let x = if edge_l {
                ax - (font_px * 0.7)
            } else if edge_r {
                ax - pw + (font_px * 0.7)
            } else {
                ax - pw * 0.5
            };
            let pt_off = (font_px * 1.05).max(10.0);
            let y = if edge_t {
                ay + pt_off
            } else {
                ay - ph - pt_off
            };
            (x, y)
        }
    };

    // Clamp cleanly inside thermal image bounds so no pill is ever cut off.
    let (bx, by, bw, bh) = bounds;
    let margin = (font_px * 0.35).max(4.0);
    px = px.clamp(bx + margin, (bx + bw - pw - margin).max(bx + margin));
    py = py.clamp(by + margin, (by + bh - ph - margin).max(by + margin));

    let radius = (font_px * 0.48).max(4.0);
    cv.fill_round_rect(px, py, pw, ph, radius, [10, 11, 13], 0.84);
    cv.stroke_round_rect(
        px,
        py,
        pw,
        ph,
        radius,
        (font_px * 0.08).max(1.0),
        [255, 255, 255],
        0.16,
    );

    let mut cur_x = px + pad_x;
    let mid_y = py + ph * 0.5;
    let text_y = py + (ph - font_px * 1.12) * 0.5;

    match lead {
        PillLead::None => {}
        PillLead::Dot(col) => {
            cv.fill_circle(cur_x + dot_r, mid_y, dot_r, col, 1.0);
            cur_x += dot_r * 2.0 + gap;
        }
        PillLead::HotTri => {
            cv.fill_triangle(
                cur_x + tri_w * 0.5,
                mid_y,
                tri_w,
                tri_h,
                true,
                [255, 138, 76],
            );
            cur_x += tri_w + gap;
        }
        PillLead::ColdTri => {
            cv.fill_triangle(
                cur_x + tri_w * 0.5,
                mid_y,
                tri_w,
                tri_h,
                false,
                [124, 192, 255],
            );
            cur_x += tri_w + gap;
        }
    }
    if let Some(name) = sans_part {
        cv.draw_text(sans, font_px, cur_x, text_y, name, [255, 255, 255]);
        cur_x += sans_w + mid_gap;
    }
    if !mono_part.is_empty() {
        cv.draw_text(mono, font_px, cur_x, text_y, mono_part, [243, 244, 246]);
    }
}

fn format_difference(delta_c: f32, unit: TempUnit) -> String {
    let scaled = match unit {
        TempUnit::Fahrenheit => delta_c * 9.0 / 5.0,
        _ => delta_c,
    };
    let sign = if scaled < -0.05 { "-" } else { "+" };
    format!("dT {sign}{:.1} {}", scaled.abs(), unit.symbol())
}

fn format_roi_reading(
    roi: &Roi,
    stat: &RoiStats,
    unit: TempUnit,
    detail: RoiLabelDetail,
) -> String {
    if stat.pixel_count == 0 {
        return String::new();
    }
    match roi.geometry {
        RoiGeometry::Spot { .. } => unit.format(stat.mean_c, 1),
        RoiGeometry::Delta { .. } => stat
            .delta_c
            .map_or_else(String::new, |d| format_difference(d, unit)),
        _ => match detail {
            RoiLabelDetail::Compact => format!("max {}", unit.format(stat.max_c, 1)),
            RoiLabelDetail::Full => format!(
                "{:.1} / {:.1} / {}",
                unit.from_celsius(stat.min_c),
                unit.from_celsius(stat.mean_c),
                unit.format(stat.max_c, 1)
            ),
        },
    }
}

/// Round intermediate ticks between `lo` and `hi` (direct port of Studio's `scaleTicks`).
fn compute_scale_ticks(lo: f32, hi: f32) -> Vec<(f32, String)> {
    let span = hi - lo;
    if !span.is_finite() || span <= 0.0 {
        return Vec::new();
    }
    let raw_step = span / 4.0;
    let mag = 10.0f32.powf(raw_step.log10().floor());
    let norm = raw_step / mag;
    let step = if norm <= 1.5 {
        mag
    } else if norm <= 3.0 {
        2.0 * mag
    } else if norm <= 7.0 {
        5.0 * mag
    } else {
        10.0 * mag
    };
    let decimals = if step < 1.0 { 1 } else { 0 };
    let first = (lo / step).ceil() * step;
    let mut ticks = Vec::new();
    let mut v = first;
    let mut guard = 0;
    while v < hi && guard < 16 {
        let frac_from_top = (hi - v) / span;
        if frac_from_top > 0.11 && frac_from_top < 0.89 {
            let clean = if v.abs() < 1e-4 { 0.0 } else { v };
            let label = if decimals == 1 {
                format!("{clean:.1}")
            } else {
                format!("{:.0}", clean.round())
            };
            ticks.push((frac_from_top, label));
        }
        v += step;
        guard += 1;
    }
    ticks
}

#[allow(clippy::too_many_arguments)]
fn draw_isotherm_band_mark(
    cv: &mut RgbCanvas<'_>,
    band: &IsothermConfig,
    bar_x: f32,
    bar_y: f32,
    bar_w: f32,
    bar_h: f32,
    min_c: f32,
    max_c: f32,
    stroke: f32,
) {
    if band.mode == IsothermMode::Off || !min_c.is_finite() || !max_c.is_finite() || max_c <= min_c
    {
        return;
    }
    let frac = |c: f32| ((max_c - c) / (max_c - min_c)).clamp(0.0, 1.0);
    let (top, bot) = match band.mode {
        IsothermMode::Above => (0.0, frac(band.high_c)),
        IsothermMode::Below => (frac(band.low_c), 1.0),
        IsothermMode::Interval => (frac(band.high_c), frac(band.low_c)),
        IsothermMode::Off => return,
    };
    if bot <= top {
        return;
    }
    let pad = (stroke * 1.6).max(2.0);
    cv.stroke_round_rect(
        bar_x - pad,
        bar_y + top * bar_h,
        bar_w + pad * 2.0,
        ((bot - top) * bar_h).max(stroke * 2.0),
        2.0,
        stroke,
        band.color,
        0.95,
    );
}

fn upscaler_label(pipeline: &DisplayPipeline) -> &'static str {
    match pipeline.upscaler {
        crate::imaging::UpscaleMethod::Nearest => "Nearest",
        crate::imaging::UpscaleMethod::Bicubic => "Bicubic",
        crate::imaging::UpscaleMethod::Lanczos3 => "Lanczos-3",
        crate::imaging::UpscaleMethod::EdgePreserve => "Edge + USM",
    }
}

/// Composite crisp anti-aliased Studio overlays, colorbar + histogram, and info bar onto `canvas_rgb`.
pub fn composite_export_hud(
    canvas_rgb: &mut [u8],
    out_w: usize,
    out_h: usize,
    img_rect: (usize, usize, usize, usize),
    bar_rect: Option<(usize, usize, usize, usize)>,
    info_rect: Option<(usize, usize, usize, usize)>,
    params: &HudParams<'_>,
) {
    let mut cv = RgbCanvas {
        buf: canvas_rgb,
        w: out_w,
        h: out_h,
    };
    let (ix, iy, iw, ih) = img_rect;
    let img_bounds = (ix as f32, iy as f32, iw as f32, ih as f32);
    let sx = iw as f32 / f32::from(params.sensor_w.max(1));
    let sy = ih as f32 / f32::from(params.sensor_h.max(1));

    // Proportional typography & stroke sizing matched to Studio's 560px stage height
    let ref_h = ih as f32;
    let font_px = (ref_h * 0.0235).clamp(10.0, 72.0);
    let stroke = (ref_h * 0.0028).clamp(1.2, 8.0);
    let white = [255, 255, 255];

    // 1. Hot / Cold / Center markers
    let sw = usize::from(params.sensor_w.max(1));
    let sh = usize::from(params.sensor_h.max(1));
    if (params.show_hot_cold || params.show_center) && params.pixels.len() >= sw * sh {
        if params.show_hot_cold {
            let mut min_v = u16::MAX;
            let mut max_v = 0u16;
            let mut min_i = 0usize;
            let mut max_i = 0usize;
            for (i, &p) in params.pixels.iter().take(sw * sh).enumerate() {
                if p < min_v {
                    min_v = p;
                    min_i = i;
                }
                if p > max_v {
                    max_v = p;
                    max_i = i;
                }
            }
            let ring_r = (2.6 * sx.min(sy)).clamp(4.0, 28.0);
            for (idx, raw, is_hot) in [(max_i, max_v, true), (min_i, min_v, false)] {
                let px_s = (idx % sw) as f32 + 0.5;
                let py_s = (idx / sw) as f32 + 0.5;
                let cx = ix as f32 + px_s * sx;
                let cy = iy as f32 + py_s * sy;
                cv.draw_halo_ellipse(cx, cy, ring_r, ring_r, stroke, white);
                let anchor = PillAnchor::Point {
                    edge_l: px_s < sw as f32 * 0.14,
                    edge_r: px_s > sw as f32 * 0.86,
                    edge_t: py_s < sh as f32 * 0.16,
                };
                let temp = params.unit.format(raw_to_object_c(raw, params.rad), 1);
                draw_studio_pill(
                    &mut cv,
                    cx,
                    cy,
                    anchor,
                    img_bounds,
                    font_px,
                    if is_hot {
                        PillLead::HotTri
                    } else {
                        PillLead::ColdTri
                    },
                    None,
                    &temp,
                );
            }
        }

        if params.show_center {
            let cx_s = sw / 2;
            let cy_s = sh / 2;
            let raw = params.pixels[cy_s * sw + cx_s];
            let cx = ix as f32 + (cx_s as f32 + 0.5) * sx;
            let cy = iy as f32 + (cy_s as f32 + 0.5) * sy;
            let arm = (3.5 * sx.min(sy)).clamp(6.0, 34.0);
            cv.draw_halo_line(cx, cy - arm, cx, cy + arm, stroke, white);
            cv.draw_halo_line(cx - arm, cy, cx + arm, cy, stroke, white);
            let temp = params.unit.format(raw_to_object_c(raw, params.rad), 1);
            draw_studio_pill(
                &mut cv,
                cx + arm,
                cy,
                PillAnchor::Right,
                img_bounds,
                font_px,
                PillLead::None,
                None,
                &temp,
            );
        }
    }

    // 2. Temperature grid overlay
    if params.show_grid && params.pixels.len() >= sw * sh {
        let cols = usize::from(params.grid_cols.clamp(2, 8));
        let rows = usize::from(params.grid_rows.clamp(2, 8));
        let grid_font = (font_px * 0.86).clamp(9.0, 56.0);
        let dot_r = (stroke * 1.4).clamp(2.0, 10.0);
        for r in 0..rows {
            let sy_i = (((r * 2 + 1) * sh) / (rows * 2)).min(sh - 1);
            for c in 0..cols {
                let sx_i = (((c * 2 + 1) * sw) / (cols * 2)).min(sw - 1);
                let cx = ix as f32 + (sx_i as f32 + 0.5) * sx;
                let cy = iy as f32 + (sy_i as f32 + 0.5) * sy;
                cv.fill_circle(cx, cy, dot_r + stroke * 0.6, [0, 0, 0], 0.55);
                cv.fill_circle(cx, cy, dot_r, white, 1.0);
                let val = params
                    .unit
                    .from_celsius(raw_to_object_c(params.pixels[sy_i * sw + sx_i], params.rad));
                let txt = format!("{val:.1}");
                draw_studio_pill(
                    &mut cv,
                    cx,
                    cy + dot_r + grid_font * 0.2,
                    PillAnchor::Below,
                    img_bounds,
                    grid_font,
                    PillLead::None,
                    None,
                    &txt,
                );
            }
        }
    }

    // 3. ROI shapes + Studio pills with per-region color dots
    if params.show_regions {
        // Draw all shapes first so pills always sit cleanly on top of outlines.
        for roi in params.rois.iter().filter(|r| r.visible) {
            match &roi.geometry {
                RoiGeometry::Spot { x, y, kernel, .. } => {
                    let cx = ix as f32 + (f32::from(*x) + 0.5) * sx;
                    let cy = iy as f32 + (f32::from(*y) + 0.5) * sy;
                    let r = (if *kernel >= 3 { 3.0 } else { 2.2 } * sx.min(sy)).clamp(4.0, 28.0);
                    let tick = (2.5 * sx.min(sy)).clamp(4.0, 24.0);
                    cv.draw_halo_ellipse(cx, cy, r, r, stroke, white);
                    cv.draw_halo_line(cx, cy - r - tick, cx, cy - r, stroke, white);
                    cv.draw_halo_line(cx, cy + r, cx, cy + r + tick, stroke, white);
                    cv.draw_halo_line(cx - r - tick, cy, cx - r, cy, stroke, white);
                    cv.draw_halo_line(cx + r, cy, cx + r + tick, cy, stroke, white);
                }
                RoiGeometry::Box { x, y, w, h } => {
                    let bx = ix as f32 + f32::from(*x) * sx;
                    let by = iy as f32 + f32::from(*y) * sy;
                    let bw = (f32::from(*w) * sx).max(2.0);
                    let bh = (f32::from(*h) * sy).max(2.0);
                    cv.draw_halo_rect(bx, by, bw, bh, stroke, white);
                }
                RoiGeometry::Circle { cx, cy, radius } => {
                    let px = ix as f32 + (*cx + 0.5) * sx;
                    let py = iy as f32 + (*cy + 0.5) * sy;
                    cv.draw_halo_ellipse(px, py, *radius * sx, *radius * sy, stroke, white);
                }
                RoiGeometry::Polygon { points } if points.len() >= 2 => {
                    for pair in points.windows(2) {
                        cv.draw_halo_line(
                            ix as f32 + (pair[0][0] + 0.5) * sx,
                            iy as f32 + (pair[0][1] + 0.5) * sy,
                            ix as f32 + (pair[1][0] + 0.5) * sx,
                            iy as f32 + (pair[1][1] + 0.5) * sy,
                            stroke,
                            white,
                        );
                    }
                    if points.len() >= 3 {
                        let first = points[0];
                        let last = points[points.len() - 1];
                        cv.draw_halo_line(
                            ix as f32 + (last[0] + 0.5) * sx,
                            iy as f32 + (last[1] + 0.5) * sy,
                            ix as f32 + (first[0] + 0.5) * sx,
                            iy as f32 + (first[1] + 0.5) * sy,
                            stroke,
                            white,
                        );
                    }
                }
                RoiGeometry::Line { x0, y0, x1, y1 } => {
                    let p0x = ix as f32 + (f32::from(*x0) + 0.5) * sx;
                    let p0y = iy as f32 + (f32::from(*y0) + 0.5) * sy;
                    let p1x = ix as f32 + (f32::from(*x1) + 0.5) * sx;
                    let p1y = iy as f32 + (f32::from(*y1) + 0.5) * sy;
                    cv.draw_halo_line(p0x, p0y, p1x, p1y, stroke, white);
                    let er = (stroke * 1.6).clamp(2.5, 12.0);
                    for (ex, ey) in [(p0x, p0y), (p1x, p1y)] {
                        cv.fill_circle(ex, ey, er + stroke * 0.6, [0, 0, 0], 0.55);
                        cv.fill_circle(ex, ey, er, white, 1.0);
                    }
                }
                RoiGeometry::Delta { x0, y0, x1, y1 } => {
                    let p0x = ix as f32 + (f32::from(*x0) + 0.5) * sx;
                    let p0y = iy as f32 + (f32::from(*y0) + 0.5) * sy;
                    let p1x = ix as f32 + (f32::from(*x1) + 0.5) * sx;
                    let p1y = iy as f32 + (f32::from(*y1) + 0.5) * sy;
                    let dash = (stroke * 4.5).max(6.0);
                    let gap = (stroke * 3.5).max(5.0);
                    cv.draw_dashed_line(
                        p0x,
                        p0y,
                        p1x,
                        p1y,
                        stroke * 2.2,
                        dash,
                        gap,
                        [0, 0, 0],
                        0.55,
                    );
                    cv.draw_dashed_line(p0x, p0y, p1x, p1y, stroke, dash, gap, white, 1.0);
                    let er = (stroke * 1.6).clamp(2.5, 12.0);
                    for (ex, ey) in [(p0x, p0y), (p1x, p1y)] {
                        cv.fill_circle(ex, ey, er + stroke * 0.6, [0, 0, 0], 0.55);
                        cv.fill_circle(ex, ey, er, white, 1.0);
                    }
                }
                _ => {}
            }
        }

        // Now draw all ROI pill labels cleanly above the shapes.
        let sw_f = f32::from(params.sensor_w.max(1));
        let sh_f = f32::from(params.sensor_h.max(1));
        for (idx, roi) in params.rois.iter().enumerate() {
            if !roi.visible {
                continue;
            }
            let stat = params.roi_stats.iter().find(|s| s.id == roi.id);
            let value = stat
                .map(|st| format_roi_reading(roi, st, params.unit, params.roi_detail))
                .unwrap_or_default();
            let color_idx = params
                .roi_colors
                .get(idx)
                .and_then(|c| *c)
                .map_or(idx, usize::from);
            let dot_color = ROI_DOT_COLORS[color_idx % ROI_DOT_COLORS.len()];
            let (ax, ay, anchor) = match &roi.geometry {
                RoiGeometry::Spot { x, y, .. } => {
                    let sy_p = f32::from(*y) + 0.5;
                    let a = if sy_p < sh_f * 0.14 {
                        PillAnchor::Below
                    } else {
                        PillAnchor::Above
                    };
                    (
                        ix as f32 + (f32::from(*x) + 0.5) * sx,
                        iy as f32 + sy_p * sy,
                        a,
                    )
                }
                RoiGeometry::Box { x, y, w, h } => {
                    let cx = ix as f32 + (f32::from(*x) + f32::from(*w) * 0.5) * sx;
                    let bottom = f32::from(*y) + f32::from(*h);
                    if bottom > sh_f * 0.86 {
                        (cx, iy as f32 + f32::from(*y) * sy, PillAnchor::Above)
                    } else {
                        (cx, iy as f32 + bottom * sy, PillAnchor::Below)
                    }
                }
                RoiGeometry::Circle { cx, cy, radius } => {
                    let top = *cy + 0.5 - *radius;
                    let px = ix as f32 + (*cx + 0.5) * sx;
                    if top < sh_f * 0.14 {
                        (
                            px,
                            iy as f32 + (*cy + 0.5 + *radius) * sy,
                            PillAnchor::Below,
                        )
                    } else {
                        (px, iy as f32 + top * sy, PillAnchor::Above)
                    }
                }
                RoiGeometry::Line { x0, y0, x1, y1 } | RoiGeometry::Delta { x0, y0, x1, y1 } => {
                    let mx = (f32::from(*x0) + f32::from(*x1)) * 0.5 + 0.5;
                    let my = (f32::from(*y0) + f32::from(*y1)) * 0.5 + 0.5;
                    let a = if matches!(roi.geometry, RoiGeometry::Delta { .. }) || my < sh_f * 0.14
                    {
                        PillAnchor::Below
                    } else {
                        PillAnchor::Above
                    };
                    (ix as f32 + mx * sx, iy as f32 + my * sy, a)
                }
                RoiGeometry::Polygon { points } if !points.is_empty() => {
                    let (mut min_x, mut max_x) = (f32::INFINITY, f32::NEG_INFINITY);
                    let (mut min_y, mut max_y) = (f32::INFINITY, f32::NEG_INFINITY);
                    for p in points {
                        min_x = min_x.min(p[0]);
                        max_x = max_x.max(p[0]);
                        min_y = min_y.min(p[1]);
                        max_y = max_y.max(p[1]);
                    }
                    let cx = ix as f32 + ((min_x + max_x) * 0.5 + 0.5).clamp(0.0, sw_f) * sx;
                    if min_y < sh_f * 0.14 {
                        (cx, iy as f32 + (max_y + 1.0) * sy, PillAnchor::Below)
                    } else {
                        (cx, iy as f32 + min_y * sy, PillAnchor::Above)
                    }
                }
                _ => continue,
            };
            draw_studio_pill(
                &mut cv,
                ax,
                ay,
                anchor,
                img_bounds,
                font_px,
                PillLead::Dot(dot_color),
                Some(&roi.label),
                &value,
            );
        }
    }

    let tp = params.theme.palette();

    // 4. Right-hand Studio colorbar + 48-bin histogram + round ticks
    if params.show_colorbar {
        let (bx, by, bw, bh) = bar_rect.unwrap_or_else(|| {
            let gutter_x = ix + iw;
            let gutter_w = out_w.saturating_sub(gutter_x);
            (gutter_x, iy, gutter_w, ih)
        });
        if bw >= 32 && bh >= 40 {
            let bar_font = (bh as f32 * 0.024).clamp(10.0, 68.0);
            let hist_w = if params.show_histogram {
                (bw as f32 * 0.24).clamp(12.0, 72.0)
            } else {
                0.0
            };
            let hist_gap = if params.show_histogram {
                (bw as f32 * 0.05).clamp(3.0, 14.0)
            } else {
                0.0
            };
            let grad_w = (bw as f32 * 0.13).clamp(8.0, 44.0);
            let left_pad = (bw as f32 * 0.06).clamp(4.0, 20.0);
            let grad_x = bx as f32 + left_pad + hist_w + hist_gap;
            let bar_y = by as f32;
            let bar_h = bh as f32;

            // 48-bin sqrt-scaled vertical histogram (cold at bottom, hot at top)
            if params.show_histogram && !params.pixels.is_empty() && params.max_raw > params.min_raw
            {
                const BINS: usize = 48;
                let mut counts = [0u32; BINS];
                let lo = f32::from(params.min_raw);
                let span = f32::from(params.max_raw - params.min_raw).max(1.0);
                for &px in params.pixels {
                    let b = (((f32::from(px) - lo) / span) * BINS as f32).floor() as isize;
                    if (0..BINS as isize).contains(&b) {
                        counts[b as usize] += 1;
                    }
                }
                let max_sqrt = counts
                    .iter()
                    .map(|&c| (c as f32).sqrt())
                    .fold(0.0f32, f32::max);
                if max_sqrt > 0.0 {
                    let hist_right = grad_x - hist_gap;
                    let bin_h = bar_h / BINS as f32;
                    for (j, &count) in counts.iter().enumerate() {
                        let w = ((count as f32).sqrt() / max_sqrt) * hist_w;
                        if w < 0.5 {
                            continue;
                        }
                        let y_top = bar_y + bar_h - (j + 1) as f32 * bin_h;
                        cv.fill_rect(
                            (hist_right - w).round() as isize,
                            y_top.floor() as isize,
                            w.ceil() as isize,
                            bin_h.ceil().max(1.0) as isize,
                            tp.hist,
                            tp.hist_alpha,
                        );
                    }
                }
            }

            // Gradient bar
            let gx_i = grad_x.round() as isize;
            let gw_i = grad_w.round().max(4.0) as isize;
            let by_i = bar_y.round() as isize;
            let bh_i = bar_h.round().max(2.0) as isize;
            for row in 0..bh_i {
                let t = 1.0 - (row as f32 / (bh_i - 1).max(1) as f32);
                let c = params.palette.sample(t);
                cv.fill_rect(gx_i, by_i + row, gw_i, 1, c, 1.0);
            }
            cv.stroke_round_rect(
                grad_x,
                bar_y,
                grad_w,
                bar_h,
                (grad_w * 0.18).clamp(1.0, 6.0),
                (bar_font * 0.08).max(1.0),
                tp.border,
                tp.border_alpha,
            );

            // Highlight/Isotherm band brackets on scale
            let iso_stroke = (bar_font * 0.12).clamp(1.5, 5.0);
            draw_isotherm_band_mark(
                &mut cv,
                &params.pipeline.isotherm,
                grad_x,
                bar_y,
                grad_w,
                bar_h,
                params.min_c,
                params.max_c,
                iso_stroke,
            );
            draw_isotherm_band_mark(
                &mut cv,
                &params.pipeline.isotherm2,
                grad_x,
                bar_y,
                grad_w,
                bar_h,
                params.min_c,
                params.max_c,
                iso_stroke,
            );

            // End labels (bold top/bottom) + round intermediate ticks
            let tick_x = grad_x + grad_w + (bar_font * 0.35).max(3.0);
            let tick_len = (bar_font * 0.35).clamp(3.0, 12.0);
            let label_x = tick_x + tick_len + (bar_font * 0.32).max(3.0);
            let mono = mono_font();
            let top_txt = params.unit.format(params.max_c, 1);
            let bot_txt = params.unit.format(params.min_c, 1);

            cv.draw_text(
                mono,
                bar_font,
                tick_x,
                bar_y - bar_font * 0.12,
                &top_txt,
                tp.fg,
            );
            cv.draw_text(
                mono,
                bar_font,
                tick_x,
                bar_y + bar_h - bar_font * 0.92,
                &bot_txt,
                tp.fg,
            );

            let lo_u = params.unit.from_celsius(params.min_c);
            let hi_u = params.unit.from_celsius(params.max_c);
            let tick_font = bar_font * 0.92;
            let tick_h = (bar_font * 0.09).clamp(1.0, 3.0);
            for (frac_top, label) in compute_scale_ticks(lo_u, hi_u) {
                let ty = bar_y + frac_top * bar_h;
                cv.fill_rect(
                    tick_x.round() as isize,
                    (ty - tick_h * 0.5).round() as isize,
                    tick_len.round() as isize,
                    tick_h.round().max(1.0) as isize,
                    tp.tick,
                    1.0,
                );
                cv.draw_text(
                    mono,
                    tick_font,
                    label_x,
                    ty - tick_font * 0.52,
                    &label,
                    tp.muted,
                );
            }
        }
    }

    // 5. Clean metadata info bar footer
    if params.show_info_bar {
        let (fx, fy, fw, fh) = info_rect.unwrap_or_else(|| {
            let h = (out_h / 18).clamp(24, 140);
            (ix, out_h.saturating_sub(h), out_w.saturating_sub(ix * 2), h)
        });
        if fw >= 80 && fh >= 16 {
            let line_h = (fh as f32 * 0.03).clamp(1.0, 3.0);
            cv.fill_rect(
                fx as isize,
                fy as isize,
                fw as isize,
                line_h.round().max(1.0) as isize,
                tp.line,
                1.0,
            );
            let info_font = (fh as f32 * 0.34).clamp(10.0, 48.0);
            let text_y = fy as f32 + (fh as f32 - info_font) * 0.52;
            let sans = sans_font();
            let mono = mono_font();

            // Left: title + palette + upscaler
            let mut lx = fx as f32;
            let title_str = params
                .title
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("DIY-Thermocam");
            lx += cv.draw_text(sans, info_font, lx, text_y, title_str, tp.fg);
            let sub = match params.subtitle.map(str::trim).filter(|s| !s.is_empty()) {
                Some(s) => format!(
                    "  ·  {s}  ·  {}  ·  {}",
                    params.palette.label,
                    upscaler_label(params.pipeline)
                ),
                None => format!(
                    "  ·  {}  ·  {}",
                    params.palette.label,
                    upscaler_label(params.pipeline)
                ),
            };
            cv.draw_text(
                sans,
                info_font * 0.94,
                lx,
                text_y + info_font * 0.03,
                &sub,
                tp.muted,
            );

            // Right: Min · Max · Emissivity · Refl in Geist Mono
            let right_txt = format!(
                "Min {}   Max {}   Emissivity {:.2}   Refl {}",
                params.unit.format(params.min_c, 1),
                params.unit.format(params.max_c, 1),
                params.rad.emissivity,
                params.unit.format(params.rad.reflected_temp_c, 1),
            );
            let rw = RgbCanvas::measure_text(mono, info_font * 0.94, &right_txt);
            let rx = (fx + fw) as f32 - rw;
            if rx > lx + info_font {
                cv.draw_text(
                    mono,
                    info_font * 0.94,
                    rx,
                    text_y + info_font * 0.03,
                    &right_txt,
                    tp.muted,
                );
            }
        }
    }
}
