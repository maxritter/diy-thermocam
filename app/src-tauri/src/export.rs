//! `cmd_export_media`: images, reports, CSV, video and `.DAT` frames, from the live frame,
//! from pixels the frontend sends, or from a trimmed range of a recording on disk.

use std::fs::{self, File};
use std::io::BufWriter;
use std::path::PathBuf;
use std::sync::Arc;

use serde::Deserialize;
use tauri::{Emitter, State};

use thermocam_core::dat::{format_utc_now_iso8601, SequenceManifest, ThermalDat};
use thermocam_core::export::report::{
    file_safe_name, generate_inspection_markdown, generate_inspection_report, ReportEntry,
    ReportHeader,
};
use thermocam_core::export::{
    derive_sequence_fps, encode_gif_streaming, encode_h264_mp4_streaming,
    encode_jpeg_with_metadata, encode_png_with_metadata, encode_radiometric_tiff_16,
    encode_radiometric_tiff_32f, encode_regions_summary_csv, encode_temperature_csv,
    encode_temperature_npy, encode_visual_tiff_rgb, encode_webp_lossless, generate_html_report,
    generate_markdown_report, render_export_canvas, render_export_canvas_with_scratch,
    ExportOptions, ExportResolution, ExportTheme, RadiometricMeta, RoiLabelDetail,
};
use thermocam_core::imaging::{DisplayPipeline, RenderScratch};
use thermocam_core::protocol::codec::FrameRaw;
use thermocam_core::radiometry::{raw_to_object_c, RadiometryParams, TempCorrection, TempUnit};
use thermocam_core::recording::{
    fold_correction, frame_from_dat, read_recording_frame, write_trimmed_recording, RecordingIndex,
};
use thermocam_core::roi::Roi;
use thermocam_core::series::{series_csv, SeriesRegion};

use crate::error::{CmdError, CmdResult};
use crate::playback::{absolute, get_or_open, series_for};
use crate::state::{resolve_palette, AppState};

/// Inclusive frame range of a recording.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct FrameRange {
    pub from: usize,
    pub to: usize,
}

fn default_palette() -> String {
    "ironblack".into()
}

fn default_resolution() -> ExportResolution {
    ExportResolution::FullHd1080p
}

fn default_true() -> bool {
    true
}

fn default_jpeg_quality() -> u8 {
    95
}

fn default_grid_cols() -> u8 {
    4
}

fn default_grid_rows() -> u8 {
    3
}

#[derive(Deserialize)]
pub struct ExportRequest {
    /// `png`, `jpg`, `tiff_rgb`, `webp`, `tiff32`, `tiff`/`tiff16`, `csv`, `regions-csv`, `npy`,
    /// `html`, `md`, `mp4`, `gif`, `dat`, `seq` or `series-csv`.
    #[serde(alias = "kind")]
    pub format: String,
    pub output_path: Option<String>,
    #[serde(default = "default_palette")]
    pub palette_id: String,
    #[serde(default)]
    pub min_raw: u16,
    #[serde(default = "u16_max")]
    pub max_raw: u16,
    #[serde(default)]
    pub rad: RadiometryParams,
    #[serde(default)]
    pub pipeline: DisplayPipeline,
    #[serde(default)]
    pub rois: Vec<Roi>,
    #[serde(default = "default_resolution")]
    pub resolution: ExportResolution,
    #[serde(default)]
    pub show_colorbar: bool,
    #[serde(default = "default_true")]
    pub show_histogram: bool,
    #[serde(default)]
    pub show_hud: bool,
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
    #[serde(default = "default_jpeg_quality")]
    pub jpeg_quality: u8,
    #[serde(default)]
    pub unit: TempUnit,
    pub title: Option<String>,
    pub subtitle: Option<String>,
    pub notes: Option<String>,
    pub pixels: Option<Vec<u16>>,
    pub width: Option<u16>,
    pub height: Option<u16>,
    /// A recording folder on this computer to export from (video, `.DAT` frames, series CSV).
    #[serde(default)]
    pub recording: Option<String>,
    /// Inclusive frame range of `recording` (whole recording when absent).
    #[serde(default)]
    pub range: Option<FrameRange>,
    /// Regions for `series-csv` (`frame,t_ms,<region…>`).
    #[serde(default)]
    pub regions: Option<Vec<SeriesRegion>>,
    /// Live's temperature correction while it is on, for a `.DAT` of the live frame.
    #[serde(default)]
    pub correction: Option<TempCorrection>,
}

fn u16_max() -> u16 {
    u16::MAX
}

/// The frames a video or sequence export draws from.
enum ExportFrames {
    Memory(Vec<Arc<FrameRaw>>),
    Disk {
        rec: Arc<RecordingIndex>,
        from: usize,
        to: usize,
    },
}

impl ExportFrames {
    fn len(&self) -> usize {
        match self {
            Self::Memory(v) => v.len(),
            Self::Disk { from, to, .. } => to - from + 1,
        }
    }

    fn get(&self, i: usize) -> Result<Arc<FrameRaw>, String> {
        match self {
            Self::Memory(v) => v.get(i).cloned().ok_or_else(|| "frame out of range".into()),
            Self::Disk { rec, from, .. } => {
                let idx = from + i;
                let dat = read_recording_frame(rec, idx).map_err(|e| e.detail)?;
                let t = rec.t_ms.as_ref().and_then(|t| t.get(idx).copied());
                Ok(Arc::new(frame_from_dat(&dat, idx as u32, t)))
            }
        }
    }

    /// What frame `fr` is drawn with: a recording's frames read with their own calibration,
    /// which holds the correction they were recorded with; live frames with Live's `rad`.
    fn rad(&self, fr: &FrameRaw, rad: RadiometryParams) -> RadiometryParams {
        match self {
            Self::Memory(_) => rad,
            Self::Disk { .. } => RadiometryParams {
                cal_offset: fr.meta.cal_offset,
                cal_slope: fr.meta.cal_slope,
                ..rad
            },
        }
    }

    fn timestamps_us(&self) -> Vec<u64> {
        match self {
            Self::Memory(v) => v.iter().map(|f| f.meta.timestamp_us).collect(),
            Self::Disk { rec, from, to } => match &rec.t_ms {
                Some(t) => t[*from..=*to]
                    .iter()
                    .map(|&ms| u64::from(ms) * 1000)
                    .collect(),
                None => {
                    let step = 1_000_000.0 / f64::from(rec.fps_nominal.max(0.1));
                    (0..=(to - from))
                        .map(|i| (i as f64 * step) as u64)
                        .collect()
                }
            },
        }
    }
}

fn checked_range(rec: &RecordingIndex, range: Option<FrameRange>) -> CmdResult<(usize, usize)> {
    let (from, to) = range.map_or((0, rec.frames.saturating_sub(1)), |r| (r.from, r.to));
    if rec.frames == 0 || from > to || to >= rec.frames {
        return Err(CmdError::new(
            "bad_range",
            format!("frames {from}–{to} of a {}-frame recording", rec.frames),
        ));
    }
    Ok((from, to))
}

async fn pick_target(
    ext: &str,
    output_path: Option<String>,
    title: Option<&str>,
) -> CmdResult<PathBuf> {
    let cancelled = || CmdError::new("cancelled", "No file was chosen.");
    Ok(match output_path {
        Some(p) => PathBuf::from(p),
        None if ext == "seq" => rfd::AsyncFileDialog::new()
            .pick_folder()
            .await
            .ok_or_else(cancelled)?
            .path()
            .to_path_buf(),
        None => {
            let file_ext = match ext {
                "series-csv" | "regions-csv" => "csv",
                "tiff_rgb" | "tiff32" | "tiff16" | "tif" => "tiff",
                "jpeg" => "jpg",
                other => other,
            };
            let base = title
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(file_safe_name)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "thermocam_capture".into());
            let suffix = match ext {
                "regions-csv" => "_measurements",
                "tiff32" => "_32f",
                "tiff16" => "_16k",
                _ => "",
            };
            rfd::AsyncFileDialog::new()
                .set_file_name(format!("{base}{suffix}.{file_ext}"))
                .save_file()
                .await
                .ok_or_else(cancelled)?
                .path()
                .to_path_buf()
        }
    })
}

/// Exports and returns the written path. `export-progress {stage:"encoding", done, total}`
/// is sent per video frame.
#[tauri::command]
pub async fn cmd_export_media(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    req: ExportRequest,
) -> CmdResult<String> {
    let ext = req.format.to_lowercase();
    let palette =
        resolve_palette(&state, &req.palette_id).map_err(|e| CmdError::new("bad_palette", e))?;
    let opts = ExportOptions {
        resolution: req.resolution,
        show_colorbar: req.show_colorbar,
        show_histogram: req.show_histogram,
        show_hud: req.show_hud,
        show_regions: req.show_regions,
        roi_detail: req.roi_detail,
        roi_colors: req.roi_colors.clone(),
        show_hot_cold: req.show_hot_cold,
        show_center: req.show_center,
        show_grid: req.show_grid,
        grid_cols: req.grid_cols,
        grid_rows: req.grid_rows,
        theme: req.theme,
        title: req.title.clone(),
        subtitle: req.subtitle.clone(),
        unit: req.unit,
        jpeg_quality: req.jpeg_quality,
    };
    let is_sequence = matches!(ext.as_str(), "mp4" | "gif" | "seq");

    // The recording to read: the one named, or for old callers the last one recorded.
    let recording_path = match &req.recording {
        Some(p) => Some(absolute(p)?),
        None if is_sequence => state.last_recording.lock()?.clone(),
        None => None,
    };
    let recordings = Arc::clone(&state.recordings);
    let series_cache = Arc::clone(&state.series_cache);
    let latest = state.latest_frame.lock()?.clone();
    let target = pick_target(&ext, req.output_path.clone(), req.title.as_deref()).await?;

    tauri::async_runtime::spawn_blocking(move || {
        let rec = match &recording_path {
            Some(p) => Some(get_or_open(&recordings, p)?),
            None => None,
        };

        if ext == "series-csv" {
            let path = recording_path
                .as_ref()
                .ok_or_else(|| CmdError::new("no_recording", "series-csv needs a recording"))?;
            let regions = req.regions.clone().unwrap_or_default();
            let rec = rec
                .as_ref()
                .ok_or_else(|| CmdError::new("no_recording", ""))?;
            let (from, to) = checked_range(rec, req.range)?;
            let series = series_for(&recordings, &series_cache, path, &regions, |_, _| {})?;
            let ids: Vec<String> = regions.iter().map(|r| r.id.clone()).collect();
            fs::write(&target, series_csv(&series, &ids, from, to))?;
            return Ok(target.to_string_lossy().into_owned());
        }

        if ext == "dat" {
            if let (Some(rec), Some(_)) = (&rec, &req.recording) {
                // `.DAT` frames of a trimmed range: a recording folder of its own.
                let (from, to) = checked_range(rec, req.range)?;
                write_trimmed_recording(rec, from, to, &target)?;
                return Ok(target.to_string_lossy().into_owned());
            }
        }

        if is_sequence {
            let frames = match &rec {
                Some(rec) => {
                    let (from, to) = checked_range(rec, req.range)?;
                    ExportFrames::Disk {
                        rec: Arc::clone(rec),
                        from,
                        to,
                    }
                }
                None => ExportFrames::Memory(latest.clone().into_iter().collect()),
            };
            export_sequence(&app, &ext, &frames, &target, &req, &palette, &opts)?;
            return Ok(target.to_string_lossy().into_owned());
        }

        // Single-frame formats: the sent pixels, a recording frame, or the live frame.
        let (pixels, w, h, frame) = match (req.pixels.clone(), req.width, req.height) {
            (Some(px), Some(w), Some(h)) => {
                let expected = usize::from(w) * usize::from(h);
                if expected == 0 || px.len() != expected {
                    return Err(CmdError::new(
                        "bad_pixels",
                        format!("pixel buffer length {} does not match {w}x{h}", px.len()),
                    ));
                }
                (px, w, h, None)
            }
            _ => {
                let fr = match &rec {
                    Some(rec) => {
                        let idx = req.range.map_or(0, |r| r.from);
                        let dat = read_recording_frame(rec, idx)?;
                        let t = rec.t_ms.as_ref().and_then(|t| t.get(idx).copied());
                        Arc::new(frame_from_dat(&dat, idx as u32, t))
                    }
                    None => latest.clone().ok_or_else(|| {
                        CmdError::new("no_frame", "No image has arrived from the camera yet.")
                    })?,
                };
                (fr.pixels.clone(), fr.meta.width, fr.meta.height, Some(fr))
            }
        };
        // A batch export names files inside folders it has not made yet.
        if req.output_path.is_some() {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
        }
        let (min_raw, max_raw, rad, unit) = (req.min_raw, req.max_raw, req.rad, req.unit);
        let (pipeline, rois) = (&req.pipeline, &req.rois);
        let title = req
            .title
            .as_deref()
            .unwrap_or("DIY-Thermocam Inspection Report");
        let notes = req.notes.as_deref().unwrap_or("");
        let meta = RadiometricMeta {
            title,
            palette_label: &palette.label,
            sensor_w: w,
            sensor_h: h,
            rad,
            unit,
            min_c: raw_to_object_c(min_raw, rad),
            max_c: raw_to_object_c(max_raw, rad),
        };
        let err = |e: thermocam_core::export::ExportError| CmdError::other(e.to_string());
        match ext.as_str() {
            "png" | "jpg" | "jpeg" | "tiff_rgb" | "webp" => {
                let (ow, oh, rgb) = render_export_canvas(
                    &pixels, w, h, min_raw, max_raw, &palette, rad, pipeline, rois, &opts,
                );
                let bytes = match ext.as_str() {
                    "png" => encode_png_with_metadata(ow, oh, &rgb, Some(&meta)),
                    "tiff_rgb" => encode_visual_tiff_rgb(ow, oh, &rgb, Some(&meta)),
                    "webp" => encode_webp_lossless(ow, oh, &rgb),
                    _ => encode_jpeg_with_metadata(ow, oh, &rgb, opts.jpeg_quality, Some(&meta)),
                }
                .map_err(err)?;
                fs::write(&target, bytes)?;
            }
            "tiff" | "tif" | "tiff16" => {
                fs::write(
                    &target,
                    encode_radiometric_tiff_16(&pixels, w, h, rad).map_err(err)?,
                )?;
            }
            "tiff32" | "tiff-f32" => {
                fs::write(
                    &target,
                    encode_radiometric_tiff_32f(&pixels, w, h, rad, unit).map_err(err)?,
                )?;
            }
            "npy" => {
                fs::write(&target, encode_temperature_npy(&pixels, w, h, rad, unit))?;
            }
            "csv" => fs::write(&target, encode_temperature_csv(&pixels, w, h, rad, unit))?,
            "regions-csv" => {
                fs::write(
                    &target,
                    encode_regions_summary_csv(&pixels, w, h, rad, rois, unit),
                )?;
            }
            "html" => {
                let html = generate_html_report(
                    title, notes, &pixels, w, h, min_raw, max_raw, &palette, rad, pipeline, rois,
                    &opts,
                )
                .map_err(err)?;
                fs::write(&target, html)?;
            }
            "md" => {
                let md = generate_markdown_report(
                    title,
                    notes,
                    "capture.png",
                    &pixels,
                    w,
                    h,
                    &palette,
                    rad,
                    rois,
                    unit,
                );
                fs::write(&target, md)?;
            }
            "dat" => {
                let scheme = palette.firmware_id.unwrap_or(10);
                let dat = match frame {
                    Some(fr) if rec.is_none() => live_dat(&fr, scheme, req.correction),
                    Some(fr) => ThermalDat::from_frame(&fr, scheme, 0),
                    None => ThermalDat::from_pixels(pixels, w, h, rad, scheme, 0),
                };
                fs::write(&target, dat.to_bytes())?;
            }
            other => {
                return Err(CmdError::new(
                    "bad_format",
                    format!("unsupported export format: {other}"),
                ))
            }
        }
        Ok(target.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| CmdError::other(e.to_string()))?
}

/// A `.DAT` of the camera's live frame. Live's correction goes into its calibration, as a
/// Snapshot's does, so the file reads what Live showed.
fn live_dat(fr: &FrameRaw, scheme: u8, correction: Option<TempCorrection>) -> ThermalDat {
    let mut dat = ThermalDat::from_frame(fr, scheme, 0);
    fold_correction(&mut dat, correction);
    dat
}

fn export_sequence(
    app: &tauri::AppHandle,
    ext: &str,
    frames: &ExportFrames,
    target: &PathBuf,
    req: &ExportRequest,
    palette: &thermocam_core::palettes::Palette,
    opts: &ExportOptions,
) -> CmdResult<()> {
    let total = frames.len();
    if total == 0 {
        return Err(CmdError::new(
            "no_frame",
            "No frames are available to export.",
        ));
    }
    let fps = derive_sequence_fps(&frames.timestamps_us());
    if ext == "seq" {
        fs::create_dir_all(target)?;
        let scheme = palette.firmware_id.unwrap_or(10);
        let mut names = Vec::with_capacity(total);
        let (mut w, mut h) = (0, 0);
        for i in 0..total {
            let fr = frames.get(i).map_err(CmdError::other)?;
            (w, h) = (fr.meta.width, fr.meta.height);
            let name = format!("{i:06}.DAT");
            fs::write(
                target.join(&name),
                ThermalDat::from_frame(&fr, scheme, 0).to_bytes(),
            )?;
            names.push(name);
        }
        let manifest = SequenceManifest {
            schema_version: 1,
            created_utc: format_utc_now_iso8601(),
            sensor_w: w,
            sensor_h: h,
            fps: fps as f32,
            frame_count: names.len(),
            frames: names,
            palette_id: req.palette_id.clone(),
        };
        let json =
            serde_json::to_string_pretty(&manifest).map_err(|e| CmdError::other(e.to_string()))?;
        fs::write(target.join("manifest.json"), json)?;
        return Ok(());
    }

    let first = frames.get(0).map_err(CmdError::other)?;
    // A quarter-turned picture is taller than wide; size the video for the turned picture.
    let (turned_w, turned_h) = req
        .pipeline
        .orientation()
        .size(first.meta.width, first.meta.height);
    let (out_w, out_h) = opts.resolution.dimensions(turned_w, turned_h);
    let mut scratch = RenderScratch::new();
    let writer = BufWriter::new(File::create(target)?);
    let render = |idx: usize, scratch: &mut RenderScratch| -> Result<(), String> {
        let fr = frames.get(idx)?;
        render_export_canvas_with_scratch(
            &fr.pixels,
            fr.meta.width,
            fr.meta.height,
            req.min_raw,
            req.max_raw,
            palette,
            frames.rad(&fr, req.rad),
            &req.pipeline,
            &req.rois,
            opts,
            true,
            scratch,
        );
        let _ = app.emit(
            "export-progress",
            serde_json::json!({ "stage": "encoding", "done": idx + 1, "total": total }),
        );
        Ok(())
    };
    let to_export = |e: String| thermocam_core::export::ExportError::Video(e);
    let result = if ext == "mp4" {
        encode_h264_mp4_streaming(writer, out_w, out_h, total, fps, |idx, emit| {
            render(idx, &mut scratch).map_err(to_export)?;
            emit(&scratch.canvas)
        })
    } else {
        encode_gif_streaming(
            writer,
            out_w as u16,
            out_h as u16,
            total,
            fps,
            |idx, emit| {
                render(idx, &mut scratch).map_err(to_export)?;
                emit(&scratch.canvas)
            },
        )
    };
    result.map_err(|e| CmdError::other(e.to_string()))
}

/// One capture of an inspection report, as the frontend has it.
#[derive(Debug, Deserialize)]
pub struct ReportCapture {
    pub name: String,
    #[serde(default)]
    pub taken: String,
    #[serde(default)]
    pub notes: String,
    pub pixels: Vec<u16>,
    pub width: u16,
    pub height: u16,
    pub min_raw: u16,
    pub max_raw: u16,
    #[serde(default = "default_palette")]
    pub palette_id: String,
    #[serde(default)]
    pub rad: RadiometryParams,
    #[serde(default)]
    pub pipeline: DisplayPipeline,
    #[serde(default)]
    pub rois: Vec<Roi>,
}

#[derive(Debug, Deserialize)]
pub struct ReportRequest {
    /// Where to write; Rust asks with a Save dialog when absent.
    pub output_path: Option<String>,
    #[serde(default)]
    pub header: ReportHeader,
    pub captures: Vec<ReportCapture>,
    #[serde(default = "default_resolution")]
    pub resolution: ExportResolution,
    #[serde(default)]
    pub show_colorbar: bool,
    #[serde(default = "default_true")]
    pub show_histogram: bool,
    #[serde(default)]
    pub show_hud: bool,
    #[serde(default = "default_true")]
    pub show_regions: bool,
    #[serde(default)]
    pub roi_detail: RoiLabelDetail,
    #[serde(default)]
    pub show_hot_cold: bool,
    #[serde(default)]
    pub show_center: bool,
    #[serde(default)]
    pub show_grid: bool,
    #[serde(default)]
    pub theme: ExportTheme,
    #[serde(default)]
    pub unit: TempUnit,
    /// `html` (one self-contained page) or `md` (Markdown, pictures in a folder beside it).
    #[serde(default = "default_report_format")]
    pub format: String,
}

fn default_report_format() -> String {
    "html".into()
}

/// `cmd_export_report`: one inspection report (HTML or Markdown) for one or more captures.
/// Returns the written path.
#[tauri::command]
pub async fn cmd_export_report(
    state: State<'_, AppState>,
    req: ReportRequest,
) -> CmdResult<String> {
    if req.captures.is_empty() {
        return Err(CmdError::new("no_captures", "No capture to report on."));
    }
    let mut palettes = Vec::with_capacity(req.captures.len());
    for c in &req.captures {
        let expected = usize::from(c.width) * usize::from(c.height);
        if expected == 0 || c.pixels.len() != expected {
            return Err(CmdError::new(
                "bad_pixels",
                format!(
                    "{}: {} pixels for {}×{}",
                    c.name,
                    c.pixels.len(),
                    c.width,
                    c.height
                ),
            ));
        }
        palettes.push(
            resolve_palette(&state, &c.palette_id).map_err(|e| CmdError::new("bad_palette", e))?,
        );
    }
    let markdown = matches!(req.format.to_lowercase().as_str(), "md" | "markdown");
    let stem = if req.header.title.trim().is_empty() {
        "Thermal inspection".to_string()
    } else {
        file_safe_name(&req.header.title)
    };
    let target = match req.output_path.clone() {
        Some(p) => PathBuf::from(p),
        None => rfd::AsyncFileDialog::new()
            .set_file_name(format!("{stem}.{}", if markdown { "md" } else { "html" }))
            .save_file()
            .await
            .ok_or_else(|| CmdError::new("cancelled", "No file was chosen."))?
            .path()
            .to_path_buf(),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let opts = ExportOptions {
            resolution: req.resolution,
            show_colorbar: req.show_colorbar,
            show_histogram: req.show_histogram,
            show_hud: req.show_hud,
            show_regions: req.show_regions,
            roi_detail: req.roi_detail,
            show_hot_cold: req.show_hot_cold,
            show_center: req.show_center,
            show_grid: req.show_grid,
            theme: req.theme,
            unit: req.unit,
            jpeg_quality: 95,
            ..ExportOptions::default()
        };
        let entries: Vec<ReportEntry<'_>> = req
            .captures
            .iter()
            .zip(palettes.iter())
            .map(|(c, palette)| ReportEntry {
                name: &c.name,
                taken: &c.taken,
                notes: &c.notes,
                pixels: &c.pixels,
                width: c.width,
                height: c.height,
                min_raw: c.min_raw,
                max_raw: c.max_raw,
                palette,
                rad: c.rad,
                pipeline: &c.pipeline,
                rois: &c.rois,
            })
            .collect();
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        let err = |e: thermocam_core::export::ExportError| CmdError::other(e.to_string());
        if markdown {
            // Pictures go in "<report name> pictures/" beside the Markdown file.
            let file_stem = target
                .file_stem()
                .map_or_else(|| "Report".into(), |s| s.to_string_lossy().into_owned());
            let dir_name = format!("{file_stem} pictures");
            let (md, pictures) =
                generate_inspection_markdown(&req.header, &entries, &opts, &dir_name)
                    .map_err(err)?;
            let dir = target.with_file_name(&dir_name);
            fs::create_dir_all(&dir)?;
            for (name, bytes) in pictures {
                fs::write(dir.join(name), bytes)?;
            }
            fs::write(&target, md)?;
        } else {
            let html = generate_inspection_report(&req.header, &entries, &opts).map_err(err)?;
            fs::write(&target, html)?;
        }
        Ok(target.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| CmdError::other(e.to_string()))?
}

/// `cmd_open_report`: opens a report Studio wrote in the default app (a browser for HTML).
/// Only `.html` and `.md` files are opened.
#[tauri::command]
pub async fn cmd_open_report(path: String) -> CmdResult<()> {
    let p = PathBuf::from(&path);
    let ext = p
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "html" | "htm" | "md") || !p.is_file() {
        return Err(CmdError::new(
            "not_a_report",
            format!("{path} is not a report"),
        ));
    }
    tauri_plugin_opener::open_path(&p, None::<&str>).map_err(|e| CmdError::other(e.to_string()))
}

/// `cmd_save_file`: writes bytes the frontend made (a chart picture, a summary table) to
/// `output_path`, or where the person picks in a Save dialog named `default_name`. Returns the
/// written path, or `cancelled`.
#[tauri::command]
pub async fn cmd_save_file(
    default_name: String,
    data: Vec<u8>,
    output_path: Option<String>,
) -> CmdResult<String> {
    let target = match output_path {
        Some(p) => PathBuf::from(p),
        None => rfd::AsyncFileDialog::new()
            .set_file_name(default_name)
            .save_file()
            .await
            .ok_or_else(|| CmdError::new("cancelled", "No file was chosen."))?
            .path()
            .to_path_buf(),
    };
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&target, data)?;
        Ok(target.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| CmdError::other(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use thermocam_core::demo_scenes::demo_scene_frame;
    use thermocam_core::recording::RecordingSource;

    const LIVE_RAD: RadiometryParams = RadiometryParams {
        cal_offset: -270.0,
        cal_slope: 0.02,
        emissivity: 0.9,
        reflected_temp_c: 25.0,
    };

    fn disk() -> ExportFrames {
        ExportFrames::Disk {
            rec: Arc::new(RecordingIndex {
                frames: 1,
                t_ms: None,
                width: 160,
                height: 120,
                source: RecordingSource::Studio,
                fps_nominal: 9.0,
                sensor_material: None,
                correction: None,
                files: Vec::new(),
            }),
            from: 0,
            to: 0,
        }
    }

    #[test]
    fn a_recording_is_drawn_with_its_own_calibration_and_lives_material() {
        let mut fr = demo_scene_frame(0);
        (fr.meta.cal_offset, fr.meta.cal_slope) = (-268.0, 0.0105);
        let rad = disk().rad(&fr, LIVE_RAD);
        assert_eq!((rad.cal_offset, rad.cal_slope), (-268.0, 0.0105));
        assert_eq!((rad.emissivity, rad.reflected_temp_c), (0.9, 25.0));
        // The live frame has the camera's own calibration; Live's rad holds the correction.
        let live = ExportFrames::Memory(vec![Arc::new(fr.clone())]);
        assert_eq!(live.rad(&fr, LIVE_RAD), LIVE_RAD);
    }

    #[test]
    fn a_dat_of_the_live_frame_holds_lives_correction() {
        let fr = demo_scene_frame(0);
        let c = TempCorrection {
            offset_c: 3.0,
            gain: 1.04,
        };
        let dat = live_dat(&fr, 10, Some(c));
        let (offset, slope) = c.apply(fr.meta.cal_offset, fr.meta.cal_slope);
        assert_eq!((dat.cal_offset, dat.cal_slope), (offset, slope));
        assert_ne!(dat.cal_offset, fr.meta.cal_offset);
        assert_eq!(dat.temp_points.len(), fr.temp_points.len());
        let plain = live_dat(&fr, 10, None);
        assert_eq!(
            (plain.cal_offset, plain.cal_slope),
            (fr.meta.cal_offset, fr.meta.cal_slope)
        );
    }
}
