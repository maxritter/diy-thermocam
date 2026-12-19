//! Pro-grade high-resolution export pipeline: PNG, JPEG, lossless visual TIFF, lossless WebP,
//! zero-FFmpeg H.264 MP4 (`openh264` + `mp4`), animated GIF, 32-bit float & 16-bit Kelvin
//! radiometric TIFF, temperature matrix CSV, region measurements CSV, NumPy `.npy`, and
//! HTML/Markdown reports.

pub mod hud;
pub mod report;

use std::fmt::Write as _;
use std::io::{Cursor, Seek, Write};

use base64::Engine as _;
use image::codecs::jpeg::JpegEncoder;
use image::codecs::webp::WebPEncoder;
use image::{ExtendedColorType, ImageEncoder};
use openh264::formats::YUVBuffer;
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tiff::encoder::colortype;
use tiff::tags::Tag;

use crate::imaging::{render_thermal_rgb_with_scratch, DisplayPipeline, RenderScratch};
use crate::orientation::{orient_pixels, orient_rois};
use crate::palettes::Palette;
use crate::radiometry::{raw_to_object_c, RadiometryParams, TempUnit};
use crate::roi::{evaluate_roi, sample_line_profile, LineSample, Roi, RoiGeometry, RoiStats};

pub use hud::{ExportTheme, RoiLabelDetail};

#[derive(Debug, Error)]
pub enum ExportError {
    #[error("image encoding error: {0}")]
    Image(String),
    #[error("TIFF encoding error: {0}")]
    Tiff(String),
    #[error("GIF encoding error: {0}")]
    Gif(String),
    #[error("H.264/MP4 encoding error: {0}")]
    Video(String),
    #[error("no frames provided for video export")]
    EmptySequence,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExportResolution {
    /// Exact 1× sensor pixels (e.g. 160×120), aspect-matched.
    Sensor1x,
    /// Legacy ×4 (640×480), aspect-matched.
    Native,
    /// Aspect-matched HD thermal area (1280px long edge, e.g. 1280×960).
    ThermalHd,
    /// Aspect-matched 2K thermal area (2400px long edge, e.g. 2400×1800).
    Thermal2k,
    /// Aspect-matched 4K thermal area (3840px long edge, e.g. 3840×2880).
    Thermal4k,
    /// Fixed 16:9 1280×720 (primarily for video).
    Hd720p,
    /// Fixed 16:9 1920×1080 (primarily for video).
    FullHd1080p,
    /// Fixed 16:9 2560×1440 (primarily for video).
    Qhd1440p,
    /// Fixed 16:9 3840×2160 (primarily for video).
    Uhd4k,
    Custom {
        width: u32,
        height: u32,
    },
}

impl ExportResolution {
    /// True when the canvas should fit the thermal aspect ratio tightly with zero letterbox bars.
    #[must_use]
    pub fn is_aspect_matched(self) -> bool {
        matches!(
            self,
            Self::Sensor1x | Self::ThermalHd | Self::Thermal2k | Self::Thermal4k
        )
    }

    /// Target thermal image dimensions (for aspect-matched presets) or total canvas dimensions (for fixed presets).
    #[must_use]
    pub fn dimensions(self, sensor_w: u16, sensor_h: u16) -> (u32, u32) {
        let sw = u32::from(sensor_w.max(1));
        let sh = u32::from(sensor_h.max(1));
        let fit_long_edge = |long_edge: u32| -> (u32, u32) {
            if sw >= sh {
                let h =
                    ((f64::from(long_edge) * f64::from(sh) / f64::from(sw)).round() as u32).max(2);
                (long_edge & !1, h & !1)
            } else {
                let w =
                    ((f64::from(long_edge) * f64::from(sw) / f64::from(sh)).round() as u32).max(2);
                (w & !1, long_edge & !1)
            }
        };
        match self {
            Self::Sensor1x => (sw, sh),
            Self::Native => (sw * 4, sh * 4),
            Self::ThermalHd => fit_long_edge(1280),
            Self::Thermal2k => fit_long_edge(2400),
            Self::Thermal4k => fit_long_edge(3840),
            Self::Hd720p => (1280, 720),
            Self::FullHd1080p => (1920, 1080),
            Self::Qhd1440p => (2560, 1440),
            Self::Uhd4k => (3840, 2160),
            Self::Custom { width, height } => ((width.max(64) & !1), (height.max(64) & !1)),
        }
    }
}

fn default_true() -> bool {
    true
}

fn default_grid_cols() -> u8 {
    4
}

fn default_grid_rows() -> u8 {
    3
}

fn default_jpeg_quality() -> u8 {
    95
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportOptions {
    pub resolution: ExportResolution,
    pub show_colorbar: bool,
    /// Show the metadata info bar footer (also accepted as legacy `show_hud`).
    pub show_hud: bool,
    pub unit: TempUnit,
    #[serde(default = "default_jpeg_quality")]
    pub jpeg_quality: u8,
    #[serde(default = "default_true")]
    pub show_histogram: bool,
    #[serde(default = "default_true")]
    pub show_regions: bool,
    #[serde(default)]
    pub roi_detail: RoiLabelDetail,
    #[serde(default)]
    pub roi_colors: Vec<Option<u8>>,
    #[serde(default)]
    pub show_hot_cold: bool,
    #[serde(default)]
    pub show_center: bool,
    #[serde(default)]
    pub show_grid: bool,
    #[serde(default = "default_grid_cols")]
    pub grid_cols: u8,
    #[serde(default = "default_grid_rows")]
    pub grid_rows: u8,
    #[serde(default)]
    pub theme: ExportTheme,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub subtitle: Option<String>,
}

impl Default for ExportOptions {
    fn default() -> Self {
        Self {
            resolution: ExportResolution::FullHd1080p,
            show_colorbar: true,
            show_hud: true,
            unit: TempUnit::Celsius,
            jpeg_quality: 95,
            show_histogram: true,
            show_regions: true,
            roi_detail: RoiLabelDetail::Compact,
            roi_colors: Vec::new(),
            show_hot_cold: false,
            show_center: false,
            show_grid: false,
            grid_cols: 4,
            grid_rows: 3,
            theme: ExportTheme::Dark,
            title: None,
            subtitle: None,
        }
    }
}

/// Optional radiometric metadata embedded inside exported PNG/JPEG/TIFF files.
#[derive(Debug, Clone)]
pub struct RadiometricMeta<'a> {
    pub title: &'a str,
    pub palette_label: &'a str,
    pub sensor_w: u16,
    pub sensor_h: u16,
    pub rad: RadiometryParams,
    pub unit: TempUnit,
    pub min_c: f32,
    pub max_c: f32,
}

fn ascii_unit(unit: TempUnit) -> &'static str {
    match unit {
        TempUnit::Celsius => "C",
        TempUnit::Fahrenheit => "F",
        TempUnit::Kelvin => "K",
    }
}

impl<'a> RadiometricMeta<'a> {
    #[must_use]
    pub fn to_json(&self) -> String {
        let ascii_title: String = self
            .title
            .chars()
            .map(|c| if c.is_ascii() { c } else { '-' })
            .collect();
        serde_json::json!({
            "software": "DIY-Thermocam Studio",
            "title": ascii_title,
            "palette": self.palette_label,
            "sensor_w": self.sensor_w,
            "sensor_h": self.sensor_h,
            "unit": ascii_unit(self.unit),
            "emissivity": self.rad.emissivity,
            "reflected_temp_c": self.rad.reflected_temp_c,
            "cal_offset": self.rad.cal_offset,
            "cal_slope": self.rad.cal_slope,
            "min_c": self.min_c,
            "max_c": self.max_c,
        })
        .to_string()
    }
}

struct CanvasLayout {
    out_w: usize,
    out_h: usize,
    img_rect: (usize, usize, usize, usize),
    bar_rect: Option<(usize, usize, usize, usize)>,
    info_rect: Option<(usize, usize, usize, usize)>,
}

fn compute_canvas_layout(sensor_w: u16, sensor_h: u16, opts: &ExportOptions) -> CanvasLayout {
    if opts.resolution.is_aspect_matched() {
        let (tw_u32, th_u32) = opts.resolution.dimensions(sensor_w, sensor_h);
        let img_w = tw_u32 as usize;
        let img_h = th_u32 as usize;
        let framed = opts.show_colorbar || opts.show_hud;
        if !framed {
            return CanvasLayout {
                out_w: img_w,
                out_h: img_h,
                img_rect: (0, 0, img_w, img_h),
                bar_rect: None,
                info_rect: None,
            };
        }
        let pad = ((img_h as f32 * 0.025).round() as usize).clamp(8, 96);
        let bar_gap = if opts.show_colorbar {
            ((img_h as f32 * 0.022).round() as usize).clamp(8, 72)
        } else {
            0
        };
        let bar_w = if opts.show_colorbar {
            let frac = if opts.show_histogram { 0.145 } else { 0.115 };
            ((img_w.max(img_h) as f32 * frac).round() as usize).clamp(64, 520)
        } else {
            0
        };
        let info_gap = if opts.show_hud {
            ((img_h as f32 * 0.018).round() as usize).clamp(6, 56)
        } else {
            0
        };
        let info_h = if opts.show_hud {
            ((img_h as f32 * 0.052).round() as usize).clamp(24, 156)
        } else {
            0
        };
        // Keep even dimensions cleanly for maximum compatibility with image/video decoders.
        let mut out_w = pad * 2 + img_w + bar_gap + bar_w;
        let mut out_h = pad * 2 + img_h + info_gap + info_h;
        if out_w > 16 && out_w % 2 == 1 {
            out_w += 1;
        }
        if out_h > 16 && out_h % 2 == 1 {
            out_h += 1;
        }
        let img_rect = (pad, pad, img_w, img_h);
        let bar_rect = if opts.show_colorbar {
            Some((pad + img_w + bar_gap, pad, bar_w, img_h))
        } else {
            None
        };
        let info_rect = if opts.show_hud {
            Some((
                pad,
                pad + img_h + info_gap,
                out_w.saturating_sub(pad * 2),
                info_h,
            ))
        } else {
            None
        };
        return CanvasLayout {
            out_w,
            out_h,
            img_rect,
            bar_rect,
            info_rect,
        };
    }

    // Fixed canvas preset (720p / 1080p / 1440p / 4K video / Native / Custom)
    let (out_w_u32, out_h_u32) = opts.resolution.dimensions(sensor_w, sensor_h);
    let ow = out_w_u32 as usize;
    let oh = out_h_u32 as usize;
    let framed = opts.show_colorbar || opts.show_hud;
    let pad = if framed {
        ((oh as f32 * 0.025).round() as usize).clamp(6, 64)
    } else {
        0
    };
    let info_h = if opts.show_hud {
        ((oh as f32 * 0.055).round() as usize).clamp(24, 132)
    } else {
        0
    };
    let info_gap = if opts.show_hud { (pad / 2).max(4) } else { 0 };
    let bar_w = if opts.show_colorbar {
        let frac = if opts.show_histogram { 0.14 } else { 0.11 };
        ((ow as f32 * frac).round() as usize).clamp(72, 420)
    } else {
        0
    };
    let bar_gap = if opts.show_colorbar {
        (pad / 2).max(6)
    } else {
        0
    };
    let avail_w = ow.saturating_sub(pad * 2 + bar_gap + bar_w).max(16);
    let avail_h = oh.saturating_sub(pad * 2 + info_gap + info_h).max(16);
    let aspect = f64::from(sensor_w) / f64::from(sensor_h.max(1));
    let (img_w, img_h) = if (avail_w as f64 / avail_h as f64) > aspect {
        let h = avail_h;
        let w = ((h as f64 * aspect).round() as usize).min(avail_w);
        (w.max(2), h.max(2))
    } else {
        let w = avail_w;
        let h = ((w as f64 / aspect).round() as usize).min(avail_h);
        (w.max(2), h.max(2))
    };
    let total_content_w = img_w + bar_gap + bar_w;
    let ix = (ow.saturating_sub(total_content_w)) / 2;
    let iy = pad + (avail_h.saturating_sub(img_h)) / 2;
    let bar_rect = if opts.show_colorbar {
        Some((ix + img_w + bar_gap, iy, bar_w, img_h))
    } else {
        None
    };
    let info_rect = if opts.show_hud {
        Some((
            ix,
            oh.saturating_sub(pad + info_h),
            total_content_w.max(img_w),
            info_h,
        ))
    } else {
        None
    };
    CanvasLayout {
        out_w: ow,
        out_h: oh,
        img_rect: (ix, iy, img_w, img_h),
        bar_rect,
        info_rect,
    }
}

/// Compute exact output pixel dimensions `(width, height)` for the given sensor size & options.
#[must_use]
pub fn preview_export_dimensions(
    sensor_w: u16,
    sensor_h: u16,
    pipeline: &DisplayPipeline,
    opts: &ExportOptions,
) -> (u32, u32) {
    let (tw, th) = pipeline.orientation().size(sensor_w, sensor_h);
    let layout = compute_canvas_layout(tw, th, opts);
    (layout.out_w as u32, layout.out_h as u32)
}

/// Render a target-resolution RGB frame into `scratch.canvas` with zero per-frame heap churn.
#[allow(clippy::too_many_arguments)]
pub fn render_export_canvas_with_scratch(
    pixels: &[u16],
    sensor_w: u16,
    sensor_h: u16,
    min_raw: u16,
    max_raw: u16,
    palette: &Palette,
    rad: RadiometryParams,
    pipeline: &DisplayPipeline,
    rois: &[Roi],
    opts: &ExportOptions,
    use_temporal_heq: bool,
    scratch: &mut RenderScratch,
) -> (u32, u32) {
    let o = pipeline.orientation();
    if !o.is_identity() {
        let (turned, w, h) = orient_pixels(pixels, sensor_w, sensor_h, o);
        let turned_rois = orient_rois(rois, sensor_w, sensor_h, o);
        return render_upright_canvas(
            &turned,
            w,
            h,
            min_raw,
            max_raw,
            palette,
            rad,
            &pipeline.upright(),
            &turned_rois,
            opts,
            use_temporal_heq,
            scratch,
        );
    }
    render_upright_canvas(
        pixels,
        sensor_w,
        sensor_h,
        min_raw,
        max_raw,
        palette,
        rad,
        pipeline,
        rois,
        opts,
        use_temporal_heq,
        scratch,
    )
}

#[allow(clippy::too_many_arguments)]
fn render_upright_canvas(
    pixels: &[u16],
    sensor_w: u16,
    sensor_h: u16,
    min_raw: u16,
    max_raw: u16,
    palette: &Palette,
    rad: RadiometryParams,
    pipeline: &DisplayPipeline,
    rois: &[Roi],
    opts: &ExportOptions,
    use_temporal_heq: bool,
    scratch: &mut RenderScratch,
) -> (u32, u32) {
    let layout = compute_canvas_layout(sensor_w, sensor_h, opts);
    let ow = layout.out_w;
    let oh = layout.out_h;
    let (ix, iy, img_w, img_h) = layout.img_rect;

    render_thermal_rgb_with_scratch(
        pixels,
        usize::from(sensor_w),
        usize::from(sensor_h),
        img_w,
        img_h,
        min_raw,
        max_raw,
        palette,
        rad,
        pipeline,
        use_temporal_heq,
        scratch,
    );

    let bg = opts.theme.palette().bg;
    scratch.canvas.resize(ow * oh * 3, 0);
    for px in scratch.canvas.as_chunks_mut::<3>().0 {
        *px = bg;
    }
    for row in 0..img_h {
        let src_off = row * img_w * 3;
        let dst_off = ((iy + row) * ow + ix) * 3;
        scratch.canvas[dst_off..dst_off + img_w * 3]
            .copy_from_slice(&scratch.rgb[src_off..src_off + img_w * 3]);
    }

    let stats: Vec<RoiStats> = rois
        .iter()
        .map(|r| evaluate_roi(r, pixels, sensor_w, sensor_h, rad))
        .collect();
    let min_c = raw_to_object_c(min_raw, rad);
    let max_c = raw_to_object_c(max_raw, rad);

    let hud_params = hud::HudParams {
        pixels,
        sensor_w,
        sensor_h,
        min_raw,
        max_raw,
        min_c,
        max_c,
        rad,
        unit: opts.unit,
        palette,
        pipeline,
        rois,
        roi_stats: &stats,
        roi_colors: &opts.roi_colors,
        roi_detail: opts.roi_detail,
        show_regions: opts.show_regions,
        show_hot_cold: opts.show_hot_cold,
        show_center: opts.show_center,
        show_grid: opts.show_grid,
        grid_cols: opts.grid_cols,
        grid_rows: opts.grid_rows,
        show_colorbar: opts.show_colorbar,
        show_histogram: opts.show_histogram,
        show_info_bar: opts.show_hud,
        theme: opts.theme,
        title: opts.title.as_deref(),
        subtitle: opts.subtitle.as_deref(),
    };

    hud::composite_export_hud(
        &mut scratch.canvas,
        ow,
        oh,
        layout.img_rect,
        layout.bar_rect,
        layout.info_rect,
        &hud_params,
    );
    (ow as u32, oh as u32)
}

/// Render a full target-resolution RGB frame with crisp Studio overlays, colorbar + histogram, and info bar.
#[allow(clippy::too_many_arguments)]
#[must_use]
pub fn render_export_canvas(
    pixels: &[u16],
    sensor_w: u16,
    sensor_h: u16,
    min_raw: u16,
    max_raw: u16,
    palette: &Palette,
    rad: RadiometryParams,
    pipeline: &DisplayPipeline,
    rois: &[Roi],
    opts: &ExportOptions,
) -> (u32, u32, Vec<u8>) {
    let mut scratch = RenderScratch::new();
    let (out_w, out_h) = render_export_canvas_with_scratch(
        pixels,
        sensor_w,
        sensor_h,
        min_raw,
        max_raw,
        palette,
        rad,
        pipeline,
        rois,
        opts,
        false,
        &mut scratch,
    );
    (out_w, out_h, scratch.canvas)
}

pub fn encode_png(width: u32, height: u32, rgb: &[u8]) -> Result<Vec<u8>, ExportError> {
    encode_png_with_metadata(width, height, rgb, None)
}

/// Lossless RGB8 PNG encoder with optional standard PNG `tEXt` radiometric metadata chunks.
pub fn encode_png_with_metadata(
    width: u32,
    height: u32,
    rgb: &[u8],
    meta: Option<&RadiometricMeta<'_>>,
) -> Result<Vec<u8>, ExportError> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, width, height);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        enc.set_compression(png::Compression::Fast);
        enc.add_text_chunk("Software".into(), "DIY-Thermocam Studio".into())
            .map_err(|e| ExportError::Image(e.to_string()))?;
        if let Some(m) = meta {
            enc.add_text_chunk("Description".into(), m.to_json())
                .map_err(|e| ExportError::Image(e.to_string()))?;
            if !m.title.is_empty() {
                enc.add_text_chunk("Title".into(), m.title.to_string())
                    .map_err(|e| ExportError::Image(e.to_string()))?;
            }
        }
        let mut writer = enc
            .write_header()
            .map_err(|e| ExportError::Image(e.to_string()))?;
        writer
            .write_image_data(rgb)
            .map_err(|e| ExportError::Image(e.to_string()))?;
    }
    Ok(out)
}

pub fn encode_jpeg(
    width: u32,
    height: u32,
    rgb: &[u8],
    quality: u8,
) -> Result<Vec<u8>, ExportError> {
    encode_jpeg_with_metadata(width, height, rgb, quality, None)
}

/// High-quality JPEG encoder with optional standard JPEG `COM` radiometric metadata segment.
pub fn encode_jpeg_with_metadata(
    width: u32,
    height: u32,
    rgb: &[u8],
    quality: u8,
    meta: Option<&RadiometricMeta<'_>>,
) -> Result<Vec<u8>, ExportError> {
    let mut out = Vec::new();
    let mut enc = JpegEncoder::new_with_quality(&mut out, quality.clamp(50, 100));
    enc.encode(rgb, width, height, ExtendedColorType::Rgb8)
        .map_err(|e| ExportError::Image(e.to_string()))?;
    if let Some(m) = meta {
        let comment = m.to_json();
        let bytes = comment.as_bytes();
        if out.len() >= 2 && out[0] == 0xFF && out[1] == 0xD8 && bytes.len() <= 65_500 {
            let mut with_com = Vec::with_capacity(out.len() + bytes.len() + 4);
            with_com.extend_from_slice(&out[..2]);
            with_com.push(0xFF);
            with_com.push(0xFE); // COM marker
            let seg_len = (bytes.len() + 2) as u16;
            with_com.extend_from_slice(&seg_len.to_be_bytes());
            with_com.extend_from_slice(bytes);
            with_com.extend_from_slice(&out[2..]);
            return Ok(with_com);
        }
    }
    Ok(out)
}

/// Lossless visual RGB8 TIFF encoder for print/DTP/Photoshop workflows, with radiometry tags.
pub fn encode_visual_tiff_rgb(
    width: u32,
    height: u32,
    rgb: &[u8],
    meta: Option<&RadiometricMeta<'_>>,
) -> Result<Vec<u8>, ExportError> {
    let mut cursor = Cursor::new(Vec::new());
    let mut enc = tiff::encoder::TiffEncoder::new(&mut cursor)
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    let mut img = enc
        .new_image::<colortype::RGB8>(width, height)
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    if let Some(m) = meta {
        let desc = m.to_json();
        img.encoder()
            .write_tag(Tag::ImageDescription, desc.as_str())
            .map_err(|e| ExportError::Tiff(e.to_string()))?;
    }
    img.encoder()
        .write_tag(Tag::Software, "DIY-Thermocam Studio")
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    img.write_data(rgb)
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    Ok(cursor.into_inner())
}

/// Lossless WebP encoder (pure Rust, zero external binaries).
pub fn encode_webp_lossless(width: u32, height: u32, rgb: &[u8]) -> Result<Vec<u8>, ExportError> {
    let mut out = Vec::new();
    let enc = WebPEncoder::new_lossless(&mut out);
    enc.write_image(rgb, width, height, ExtendedColorType::Rgb8)
        .map_err(|e| ExportError::Image(e.to_string()))?;
    Ok(out)
}

/// Export 16-bit radiometric TIFF storing centi-Kelvin (`raw_k100 = round((T_obj_C + 273.15) * 100)`)
/// with standard `Software` and JSON `ImageDescription` radiometry tags.
pub fn encode_radiometric_tiff_16(
    pixels: &[u16],
    width: u16,
    height: u16,
    rad: RadiometryParams,
) -> Result<Vec<u8>, ExportError> {
    let mut min_c = f32::INFINITY;
    let mut max_c = f32::NEG_INFINITY;
    let ck: Vec<u16> = pixels
        .iter()
        .map(|&raw| {
            let t_c = raw_to_object_c(raw, rad);
            min_c = min_c.min(t_c);
            max_c = max_c.max(t_c);
            ((f64::from(t_c) + 273.15) * 100.0)
                .round()
                .clamp(0.0, 65_535.0) as u16
        })
        .collect();
    let desc = serde_json::json!({
        "software": "DIY-Thermocam Studio",
        "format": "radiometric_uint16_centikelvin",
        "scale_k": 0.01,
        "offset_k": 0.0,
        "formula": "temp_c = pixel * 0.01 - 273.15",
        "sensor_w": width,
        "sensor_h": height,
        "emissivity": rad.emissivity,
        "reflected_temp_c": rad.reflected_temp_c,
        "cal_offset": rad.cal_offset,
        "cal_slope": rad.cal_slope,
        "min_c": if min_c.is_finite() { min_c } else { 0.0 },
        "max_c": if max_c.is_finite() { max_c } else { 0.0 },
    })
    .to_string();
    let mut cursor = Cursor::new(Vec::new());
    let mut enc = tiff::encoder::TiffEncoder::new(&mut cursor)
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    let mut img = enc
        .new_image::<colortype::Gray16>(u32::from(width), u32::from(height))
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    img.encoder()
        .write_tag(Tag::ImageDescription, desc.as_str())
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    img.encoder()
        .write_tag(Tag::Software, "DIY-Thermocam Studio")
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    img.write_data(&ck)
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    Ok(cursor.into_inner())
}

/// Export 32-bit IEEE float radiometric TIFF storing direct object temperatures in `unit` (°C / °F / K),
/// with `Software` and JSON radiometry metadata in `ImageDescription`.
/// Open scientific standard supported directly by ImageJ, Fiji, Python (`tifffile`), MATLAB, and QGIS.
pub fn encode_radiometric_tiff_32f(
    pixels: &[u16],
    width: u16,
    height: u16,
    rad: RadiometryParams,
    unit: TempUnit,
) -> Result<Vec<u8>, ExportError> {
    let mut min_c = f32::INFINITY;
    let mut max_c = f32::NEG_INFINITY;
    let temps: Vec<f32> = pixels
        .iter()
        .map(|&raw| {
            let t_c = raw_to_object_c(raw, rad);
            min_c = min_c.min(t_c);
            max_c = max_c.max(t_c);
            unit.from_celsius(t_c)
        })
        .collect();
    let desc = serde_json::json!({
        "software": "DIY-Thermocam Studio",
        "format": "radiometric_float32",
        "unit": ascii_unit(unit),
        "sensor_w": width,
        "sensor_h": height,
        "emissivity": rad.emissivity,
        "reflected_temp_c": rad.reflected_temp_c,
        "cal_offset": rad.cal_offset,
        "cal_slope": rad.cal_slope,
        "min_c": if min_c.is_finite() { min_c } else { 0.0 },
        "max_c": if max_c.is_finite() { max_c } else { 0.0 },
    })
    .to_string();
    let mut cursor = Cursor::new(Vec::new());
    let mut enc = tiff::encoder::TiffEncoder::new(&mut cursor)
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    let mut img = enc
        .new_image::<colortype::Gray32Float>(u32::from(width), u32::from(height))
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    img.encoder()
        .write_tag(Tag::ImageDescription, desc.as_str())
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    img.encoder()
        .write_tag(Tag::Software, "DIY-Thermocam Studio")
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    img.write_data(&temps)
        .map_err(|e| ExportError::Tiff(e.to_string()))?;
    Ok(cursor.into_inner())
}

/// Export full temperature matrix as a NumPy v1.0 `.npy` file (`<f4`, C-contiguous shape `(height, width)`).
#[must_use]
pub fn encode_temperature_npy(
    pixels: &[u16],
    width: u16,
    height: u16,
    rad: RadiometryParams,
    unit: TempUnit,
) -> Vec<u8> {
    let mut header =
        format!("{{'descr': '<f4', 'fortran_order': False, 'shape': ({height}, {width}), }}");
    // NumPy v1.0 header: 6-byte magic + 2-byte version + 2-byte header_len + header + '\n' padded to 64-byte alignment
    let prefix_len = 10usize;
    let total_unpadded = prefix_len + header.len() + 1;
    let pad = (64 - (total_unpadded % 64)) % 64;
    for _ in 0..pad {
        header.push(' ');
    }
    header.push('\n');
    let header_len = header.len() as u16;

    let mut out = Vec::with_capacity(prefix_len + header.len() + pixels.len() * 4);
    out.extend_from_slice(b"\x93NUMPY");
    out.push(1); // major version
    out.push(0); // minor version
    out.extend_from_slice(&header_len.to_le_bytes());
    out.extend_from_slice(header.as_bytes());
    for &raw in pixels {
        let val = unit.from_celsius(raw_to_object_c(raw, rad));
        out.extend_from_slice(&val.to_le_bytes());
    }
    out
}

/// Export full temperature matrix as CSV in the requested `TempUnit`.
#[must_use]
pub fn encode_temperature_csv(
    pixels: &[u16],
    width: u16,
    height: u16,
    rad: RadiometryParams,
    unit: TempUnit,
) -> String {
    let w = usize::from(width);
    let h = usize::from(height);
    let mut out = String::with_capacity(w * h * 7);
    let _ = writeln!(
        out,
        "# DIY-Thermocam Temperature Matrix ({}) emissivity={:.3} reflected_c={:.2}",
        unit.symbol(),
        rad.emissivity,
        rad.reflected_temp_c
    );
    for y in 0..h {
        for x in 0..w {
            if x > 0 {
                out.push(',');
            }
            let val = unit.from_celsius(raw_to_object_c(pixels[y * w + x], rad));
            let _ = write!(out, "{val:.2}");
        }
        out.push('\n');
    }
    out
}

fn csv_escape(s: &str) -> String {
    if s.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

/// Export a clean summary CSV of whole-frame Hot/Cold/Center + every ROI (min, avg, max, std dev, delta, emissivity, pixels).
#[must_use]
pub fn encode_regions_summary_csv(
    pixels: &[u16],
    width: u16,
    height: u16,
    rad: RadiometryParams,
    rois: &[Roi],
    unit: TempUnit,
) -> String {
    let sym = unit.symbol();
    let mut out = format!(
        "Region,Kind,Min ({sym}),Avg ({sym}),Max ({sym}),StdDev ({sym}),Delta ({sym}),Emissivity,Pixels\n"
    );
    let w = usize::from(width);
    let h = usize::from(height);
    if w > 0 && h > 0 && pixels.len() >= w * h {
        let whole = Roi {
            id: "frame".into(),
            label: "Whole image".into(),
            geometry: RoiGeometry::Box {
                x: 0,
                y: 0,
                w: width,
                h: height,
            },
            emissivity_override: None,
            reflected_temp_override_c: None,
            visible: true,
        };
        let st = evaluate_roi(&whole, pixels, width, height, rad);
        let _ = writeln!(
            out,
            "Whole image,frame,{:.2},{:.2},{:.2},{:.2},,{:.2},{}",
            unit.from_celsius(st.min_c),
            unit.from_celsius(st.mean_c),
            unit.from_celsius(st.max_c),
            match unit {
                TempUnit::Fahrenheit => st.std_dev_c * 9.0 / 5.0,
                _ => st.std_dev_c,
            },
            st.effective_emissivity,
            st.pixel_count
        );
        let cx = w / 2;
        let cy = h / 2;
        let center_v = unit.from_celsius(raw_to_object_c(pixels[cy * w + cx], rad));
        let _ = writeln!(
            out,
            "Center,point,{center_v:.2},{center_v:.2},{center_v:.2},0.00,,{:.2},1",
            rad.emissivity
        );
    }
    for r in rois {
        let st = evaluate_roi(r, pixels, width, height, rad);
        let kind = match r.geometry {
            RoiGeometry::Spot { .. } => "spot",
            RoiGeometry::Box { .. } => "box",
            RoiGeometry::Circle { .. } => "circle",
            RoiGeometry::Polygon { .. } => "polygon",
            RoiGeometry::Line { .. } => "line",
            RoiGeometry::Delta { .. } => "delta",
        };
        let delta = st.delta_c.map_or_else(String::new, |d| {
            let scaled = match unit {
                TempUnit::Fahrenheit => d * 9.0 / 5.0,
                _ => d,
            };
            format!("{scaled:.2}")
        });
        let std_scaled = match unit {
            TempUnit::Fahrenheit => st.std_dev_c * 9.0 / 5.0,
            _ => st.std_dev_c,
        };
        let _ = writeln!(
            out,
            "{},{kind},{:.2},{:.2},{:.2},{std_scaled:.2},{delta},{:.2},{}",
            csv_escape(&r.label),
            unit.from_celsius(st.min_c),
            unit.from_celsius(st.mean_c),
            unit.from_celsius(st.max_c),
            st.effective_emissivity,
            st.pixel_count
        );
    }
    out
}

/// Derive true capture FPS from microsecond frame timestamps (falls back to 8.78 Hz Lepton rate).
#[must_use]
pub fn derive_sequence_fps(timestamps_us: &[u64]) -> f64 {
    if timestamps_us.len() < 2 {
        return 8.78;
    }
    let first = timestamps_us[0];
    let last = *timestamps_us.last().unwrap_or(&first);
    if last <= first {
        return 8.78;
    }
    let span_s = (last - first) as f64 / 1_000_000.0;
    if span_s <= 1e-4 {
        return 8.78;
    }
    let fps = (timestamps_us.len() - 1) as f64 / span_s;
    fps.clamp(0.5, 60.0)
}

/// Constant-RAM streaming animated GIF encoder: renders and writes one frame at a time with zero clone.
pub fn encode_gif_streaming<W, F>(
    writer: W,
    width: u16,
    height: u16,
    frame_count: usize,
    fps: f64,
    mut with_frame_rgb: F,
) -> Result<(), ExportError>
where
    W: Write,
    F: FnMut(usize, &mut dyn FnMut(&[u8]) -> Result<(), ExportError>) -> Result<(), ExportError>,
{
    if frame_count == 0 {
        return Err(ExportError::EmptySequence);
    }
    let delay_cs = ((100.0 / fps.clamp(0.5, 30.0)).round() as u16).max(2);
    let mut enc = gif::Encoder::new(writer, width, height, &[])
        .map_err(|e| ExportError::Gif(e.to_string()))?;
    enc.set_repeat(gif::Repeat::Infinite)
        .map_err(|e| ExportError::Gif(e.to_string()))?;
    for idx in 0..frame_count {
        with_frame_rgb(idx, &mut |rgb: &[u8]| {
            let mut frame = gif::Frame::from_rgb_speed(width, height, rgb, 15);
            frame.delay = delay_cs;
            enc.write_frame(&frame)
                .map_err(|e| ExportError::Gif(e.to_string()))
        })?;
    }
    Ok(())
}

/// Encode animated GIF from RGB8 frames.
pub fn encode_gif(
    width: u16,
    height: u16,
    frames_rgb: &[Vec<u8>],
    fps: f32,
) -> Result<Vec<u8>, ExportError> {
    let mut out = Vec::new();
    encode_gif_streaming(
        &mut out,
        width,
        height,
        frames_rgb.len(),
        f64::from(fps),
        |idx, emit| emit(&frames_rgb[idx]),
    )?;
    Ok(out)
}

/// Constant-RAM streaming H.264 MP4 encoder (`openh264` -> AVCC -> `mp4::Mp4Writer`).
pub fn encode_h264_mp4_streaming<W, F>(
    writer: W,
    width: u32,
    height: u32,
    frame_count: usize,
    fps: f64,
    mut with_frame_rgb: F,
) -> Result<(), ExportError>
where
    W: Write + Seek,
    F: FnMut(usize, &mut dyn FnMut(&[u8]) -> Result<(), ExportError>) -> Result<(), ExportError>,
{
    if frame_count == 0 {
        return Err(ExportError::EmptySequence);
    }
    let w = (width & !1) as usize;
    let h = (height & !1) as usize;
    let fps_clamped = fps.clamp(0.5, 60.0);
    let timescale: u32 = 100_000;
    let sample_dur: u32 = ((f64::from(timescale) / fps_clamped).round() as u32).max(1);

    let cfg = openh264::encoder::EncoderConfig::new()
        .bitrate(openh264::encoder::BitRate::from_bps(
            ((w * h) as u32 * 4).clamp(1_500_000, 12_000_000),
        ))
        .max_frame_rate(openh264::encoder::FrameRate::from_hz(fps_clamped as f32));
    let api = openh264::OpenH264API::from_source();
    let mut encoder = openh264::encoder::Encoder::with_api_config(api, cfg)
        .map_err(|e| ExportError::Video(e.to_string()))?;

    let mp4_cfg = mp4::Mp4Config {
        major_brand: str::parse("isom").expect("isom"),
        minor_version: 512,
        compatible_brands: vec![
            str::parse("isom").expect("isom"),
            str::parse("iso2").expect("iso2"),
            str::parse("avc1").expect("avc1"),
            str::parse("mp41").expect("mp41"),
        ],
        timescale: 1000,
    };
    let mut mp4_writer = mp4::Mp4Writer::write_start(writer, &mp4_cfg)
        .map_err(|e| ExportError::Video(e.to_string()))?;
    let mut track_added = false;
    let mut sps: Option<Vec<u8>> = None;
    let mut pps: Option<Vec<u8>> = None;
    let mut deferred_samples: Vec<(Vec<u8>, bool)> = Vec::new();
    let mut written_samples: u64 = 0;

    for idx in 0..frame_count {
        let mut avcc = Vec::new();
        let mut is_sync = false;
        with_frame_rgb(idx, &mut |rgb: &[u8]| {
            let rgb_src = openh264::formats::RgbSliceU8::new(rgb, (w, h));
            let yuv = YUVBuffer::from_rgb_source(rgb_src);
            let bitstream = encoder
                .encode(&yuv)
                .map_err(|e| ExportError::Video(e.to_string()))?;
            let annex_b = bitstream.to_vec();
            avcc.reserve(annex_b.len());
            for nalu in split_annex_b(&annex_b) {
                if nalu.is_empty() {
                    continue;
                }
                let nal_type = nalu[0] & 0x1F;
                match nal_type {
                    7 => sps = Some(nalu.to_vec()),
                    8 => pps = Some(nalu.to_vec()),
                    5 => {
                        is_sync = true;
                        avcc.extend_from_slice(&(nalu.len() as u32).to_be_bytes());
                        avcc.extend_from_slice(nalu);
                    }
                    _ => {
                        avcc.extend_from_slice(&(nalu.len() as u32).to_be_bytes());
                        avcc.extend_from_slice(nalu);
                    }
                }
            }
            Ok(())
        })?;

        if !track_added {
            if let (Some(seq_param_set), Some(pic_param_set)) = (sps.clone(), pps.clone()) {
                let track_cfg = mp4::TrackConfig {
                    track_type: mp4::TrackType::Video,
                    timescale,
                    language: String::from("und"),
                    media_conf: mp4::MediaConfig::AvcConfig(mp4::AvcConfig {
                        width: w as u16,
                        height: h as u16,
                        seq_param_set,
                        pic_param_set,
                    }),
                };
                mp4_writer
                    .add_track(&track_cfg)
                    .map_err(|e| ExportError::Video(e.to_string()))?;
                track_added = true;
                for (bytes, sync) in deferred_samples.drain(..) {
                    let sample = mp4::Mp4Sample {
                        start_time: written_samples * u64::from(sample_dur),
                        duration: sample_dur,
                        rendering_offset: 0,
                        is_sync: sync,
                        bytes: bytes.into(),
                    };
                    mp4_writer
                        .write_sample(1, &sample)
                        .map_err(|e| ExportError::Video(e.to_string()))?;
                    written_samples += 1;
                }
            }
        }

        if !avcc.is_empty() {
            if track_added {
                let sample = mp4::Mp4Sample {
                    start_time: written_samples * u64::from(sample_dur),
                    duration: sample_dur,
                    rendering_offset: 0,
                    is_sync,
                    bytes: avcc.into(),
                };
                mp4_writer
                    .write_sample(1, &sample)
                    .map_err(|e| ExportError::Video(e.to_string()))?;
                written_samples += 1;
            } else {
                deferred_samples.push((avcc, is_sync));
            }
        }
    }

    if !track_added {
        return Err(ExportError::Video("missing H.264 SPS/PPS".into()));
    }
    mp4_writer
        .write_end()
        .map_err(|e| ExportError::Video(e.to_string()))?;
    Ok(())
}

/// Zero-FFmpeg H.264 MP4 encoder (`openh264` Annex-B -> AVCC NALUs -> `mp4::Mp4Writer`).
pub fn encode_h264_mp4(
    width: u32,
    height: u32,
    frames_rgb: &[Vec<u8>],
    fps: u32,
) -> Result<Vec<u8>, ExportError> {
    let mut cursor = Cursor::new(Vec::new());
    encode_h264_mp4_streaming(
        &mut cursor,
        width,
        height,
        frames_rgb.len(),
        f64::from(fps.clamp(1, 60)),
        |idx, emit| emit(&frames_rgb[idx]),
    )?;
    Ok(cursor.into_inner())
}

fn split_annex_b(data: &[u8]) -> Vec<&[u8]> {
    let mut starts = Vec::new();
    let mut i = 0;
    while i + 3 <= data.len() {
        if data[i] == 0 && data[i + 1] == 0 {
            if i + 4 <= data.len() && data[i + 2] == 0 && data[i + 3] == 1 {
                starts.push((i, 4));
                i += 4;
                continue;
            }
            if data[i + 2] == 1 {
                starts.push((i, 3));
                i += 3;
                continue;
            }
        }
        i += 1;
    }
    let mut nalus = Vec::with_capacity(starts.len());
    for idx in 0..starts.len() {
        let (pos, sc_len) = starts[idx];
        let body_start = pos + sc_len;
        let body_end = starts.get(idx + 1).map_or(data.len(), |&(next, _)| next);
        if body_start < body_end {
            nalus.push(&data[body_start..body_end]);
        }
    }
    nalus
}

/// Generate a standalone one-click HTML inspection report.
#[allow(clippy::too_many_arguments)]
pub fn generate_html_report(
    title: &str,
    notes: &str,
    pixels: &[u16],
    sensor_w: u16,
    sensor_h: u16,
    min_raw: u16,
    max_raw: u16,
    palette: &Palette,
    rad: RadiometryParams,
    pipeline: &DisplayPipeline,
    rois: &[Roi],
    opts: &ExportOptions,
) -> Result<String, ExportError> {
    let (w, h, rgb) = render_export_canvas(
        pixels, sensor_w, sensor_h, min_raw, max_raw, palette, rad, pipeline, rois, opts,
    );
    let png = encode_png(w, h, &rgb)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&png);
    let stats: Vec<RoiStats> = rois
        .iter()
        .map(|r| evaluate_roi(r, pixels, sensor_w, sensor_h, rad))
        .collect();

    let line_svg = rois
        .iter()
        .find_map(|r| match r.geometry {
            RoiGeometry::Line { x0, y0, x1, y1 } => Some(sample_line_profile(
                pixels, sensor_w, sensor_h, x0, y0, x1, y1, rad,
            )),
            _ => None,
        })
        .map(|samples| render_line_profile_svg(&samples, opts.unit))
        .unwrap_or_default();

    let mut rows = String::new();
    for s in &stats {
        let _ = writeln!(
            rows,
            "<tr><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{:.2}</td><td>{:.2}</td></tr>",
            escape_html(&s.label),
            opts.unit.format(s.min_c, 2),
            opts.unit.format(s.mean_c, 2),
            opts.unit.format(s.max_c, 2),
            s.std_dev_c,
            s.effective_emissivity
        );
    }

    Ok(format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>{}</title>\
         <style>body{{font-family:system-ui,-apple-system,sans-serif;max-width:1040px;margin:2rem auto;padding:0 1.5rem;color:#171717}}\
         img{{width:100%;border-radius:8px;border:1px solid #e6e6e6}}\
         table{{width:100%;border-collapse:collapse;margin:1rem 0;font-variant-numeric:tabular-nums}}\
         th,td{{border-bottom:1px solid #e6e6e6;padding:.5rem .75rem;text-align:left}}\
         .meta{{display:grid;grid-template-columns:repeat(4,1fr);gap:.75rem;background:#fafafa;padding:1rem;border-radius:8px;border:1px solid #e6e6e6}}</style></head>\
         <body><h1>{}</h1>\
         <div class=\"meta\"><div><strong>Palette</strong><br>{}</div><div><strong>Emissivity</strong><br>ε = {:.2}</div>\
         <div><strong>Reflected T</strong><br>{}</div><div><strong>Resolution</strong><br>{}×{} (sensor {}×{})</div></div>\
         <p><img src=\"data:image/png;base64,{}\" alt=\"Thermal Inspection\"></p>\
         {}<h2>Measurements</h2><table><thead><tr><th>ROI</th><th>Min</th><th>Mean</th><th>Max</th><th>σ</th><th>ε</th></tr></thead><tbody>{}</tbody></table>\
         <h2>Notes</h2><p>{}</p></body></html>",
        escape_html(title),
        escape_html(title),
        escape_html(&palette.label),
        rad.emissivity,
        opts.unit.format(rad.reflected_temp_c, 1),
        w,
        h,
        sensor_w,
        sensor_h,
        b64,
        line_svg,
        rows,
        escape_html(notes)
    ))
}

/// Generate a Markdown inspection report with measurement table & radiometry parameters.
#[allow(clippy::too_many_arguments)]
#[must_use]
pub fn generate_markdown_report(
    title: &str,
    notes: &str,
    image_filename: &str,
    pixels: &[u16],
    sensor_w: u16,
    sensor_h: u16,
    palette: &Palette,
    rad: RadiometryParams,
    rois: &[Roi],
    unit: TempUnit,
) -> String {
    let mut md = format!(
        "# {title}\n\n![Thermal Image]({image_filename})\n\n\
         - **Palette:** {}\n- **Sensor:** {sensor_w}×{sensor_h}\n\
         - **Global Emissivity:** {:.2}\n- **Reflected Temp:** {}\n\n\
         ## Measurements\n\n| ROI | Min | Mean | Max | Std Dev | Emissivity |\n|---|---:|---:|---:|---:|---:|\n",
        palette.label,
        rad.emissivity,
        unit.format(rad.reflected_temp_c, 1),
    );
    for r in rois {
        let s = evaluate_roi(r, pixels, sensor_w, sensor_h, rad);
        let _ = writeln!(
            md,
            "| {} | {} | {} | {} | {:.2} | {:.2} |",
            s.label,
            unit.format(s.min_c, 2),
            unit.format(s.mean_c, 2),
            unit.format(s.max_c, 2),
            s.std_dev_c,
            s.effective_emissivity
        );
    }
    if !notes.trim().is_empty() {
        let _ = write!(md, "\n## Notes\n\n{notes}\n");
    }
    md
}

fn render_line_profile_svg(samples: &[LineSample], unit: TempUnit) -> String {
    if samples.len() < 2 {
        return String::new();
    }
    let vals: Vec<f32> = samples
        .iter()
        .map(|s| unit.from_celsius(s.temp_c))
        .collect();
    let lo = vals.iter().copied().fold(f32::INFINITY, f32::min);
    let hi = vals.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let span = (hi - lo).max(0.1);
    let mut pts = String::new();
    for (i, &v) in vals.iter().enumerate() {
        let x = 40.0 + (i as f32 / (vals.len() - 1) as f32) * 560.0;
        let y = 130.0 - ((v - lo) / span) * 100.0;
        let _ = write!(pts, "{x:.1},{y:.1} ");
    }
    format!(
        "<h2>Line Profile</h2><svg viewBox=\"0 0 640 160\" width=\"100%\" style=\"background:#fafafa;border:1px solid #e6e6e6;border-radius:8px\">\
         <polyline fill=\"none\" stroke=\"#2076c5\" stroke-width=\"2.2\" points=\"{pts}\"/>\
         <text x=\"8\" y=\"32\" font-size=\"11\" fill=\"#4d4d4d\">{hi:.1}{}</text>\
         <text x=\"8\" y=\"134\" font-size=\"11\" fill=\"#4d4d4d\">{lo:.1}{}</text></svg>",
        unit.symbol(),
        unit.symbol()
    )
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
