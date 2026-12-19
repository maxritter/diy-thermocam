export type TempUnit = "celsius" | "fahrenheit" | "kelvin";
export type SpatialFilter = "none" | "box3x3" | "gaussian3x3" | "median3x3";
export type UpscaleMethod = "nearest" | "bicubic" | "lanczos3" | "edge_preserve";
export type IsothermMode = "off" | "above" | "below" | "interval";

export type RoiTool = "select" | "spot" | "spot3" | "box" | "circle" | "polygon" | "line" | "delta";

export interface Palette {
  id: string;
  label: string;
  category: "Firmware" | "Perceptual" | "Custom";
  firmware_id: number | null;
  rgb: [number, number, number][];
}

export interface MaterialPreset {
  id: string;
  name: string;
  category: string;
  emissivity: number;
}

/** A surface's emissivity and the reflected (usually room) temperature in front of it. */
export interface Material {
  emissivity: number;
  reflected_c: number;
}

export interface RadiometryParams {
  cal_offset: number;
  cal_slope: number;
  /** The wanted material: Live's, or a region's own. */
  emissivity: number;
  reflected_temp_c: number;
  /** What the camera's sensor holds; null or emissivity 1 is factory (no correction). */
  sensor_material?: Material | null;
}

export interface IsothermConfig {
  mode: IsothermMode;
  low_c: number;
  high_c: number;
  color: [number, number, number];
}

export interface DisplayPipeline {
  filter: SpatialFilter;
  upscaler: UpscaleMethod;
  sharpen_amount: number;
  /** Older pipelines only; Studio writes `quarter_turns` and keeps this false. */
  rotate_180: boolean;
  /** Mirror (left ↔ right), before the turns. */
  flip_horizontal: boolean;
  histogram_eq: boolean;
  /** Highlight band 1; it wins where both bands match. */
  isotherm: IsothermConfig;
  /** Highlight band 2. */
  isotherm2: IsothermConfig;
  /** Clockwise quarter turns of the image (0–3), after the mirror. */
  quarter_turns: 0 | 1 | 2 | 3;
}

export type RoiGeometry =
  | { kind: "spot"; x: number; y: number; kernel: number; show_raw: boolean }
  | { kind: "box"; x: number; y: number; w: number; h: number }
  | { kind: "circle"; cx: number; cy: number; radius: number }
  | { kind: "polygon"; points: [number, number][] }
  | { kind: "line"; x0: number; y0: number; x1: number; y1: number }
  | { kind: "delta"; x0: number; y0: number; x1: number; y1: number };

export interface Roi {
  id: string;
  label: string;
  geometry: RoiGeometry;
  emissivity_override: number | null;
  reflected_temp_override_c: number | null;
  /** The region's own material from the list; null with an override means Custom. */
  material_id?: string | null;
  /** Index into the region colors, fixed when the region is drawn. */
  color?: number;
  visible: boolean;
}

export interface RoiStats {
  id: string;
  label: string;
  pixel_count: number;
  min_raw: number;
  max_raw: number;
  mean_raw: number;
  min_c: number;
  max_c: number;
  mean_c: number;
  std_dev_c: number;
  delta_c: number | null;
  min_xy: [number, number];
  max_xy: [number, number];
  effective_emissivity: number;
}

export interface LineSample {
  dist_px: number;
  x: number;
  y: number;
  raw: number;
  temp_c: number;
}

export interface ThermalFrame {
  frame_seq: number;
  timestamp_us: number;
  rtc_epoch: number;
  dropped_frames: number;
  width: number;
  height: number;
  min_raw: number;
  max_raw: number;
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
  spot_temp_c: number;
  cal_offset: number;
  cal_slope: number;
  fpa_temp_c: number;
  bat_pct: number;
  usb_power: boolean;
  pixels: Uint16Array;
}

export interface SerialPortInfo {
  port_name: string;
  vid: number | null;
  pid: number | null;
  manufacturer: string | null;
  product: string | null;
  is_teensy: boolean;
}

export interface HelloResp {
  proto_major: number;
  proto_minor: number;
  fw_version: number;
  fw_build_str: string;
  hw_version: number;
  lepton_type: number;
  sensor_w: number;
  sensor_h: number;
  display_w: number;
  display_h: number;
  diagnostic_mask: number;
  teensy_uid: number;
  capabilities: number;
  max_chunk_size: number;
  heartbeat_timeout_ms: number;
}

export interface DeviceConfig {
  config_ver: number;
  color_scheme: number;
  text_color: number;
  temp_format: number;
  filter_type: number;
  min_max_points: number;
  rotation_vert: number;
  rotation_horiz: number;
  limits_mode: number;
  shutter_mode: number;
  lepton_gain_mode: number;
  hot_cold_mode: number;
  hot_cold_color: number;
  screen_off_time: number;
  /** Bitmask: bit 0 spot, bit 1 colorbar, bit 2 battery, bit 3 time, bit 4 date, bit 5 storage, bit 6 convert_bmp */
  overlay_flags: number;
  manual_min_raw: number;
  manual_max_raw: number;
  hot_cold_level_c10: number;
  min_max_preset: number;
}

export interface Diagnostics {
  diagnostic_mask: number;
  bat_pct: number;
  usb_power: boolean;
  sd_fs_type: number;
  bat_mv: number;
  cpu_mhz: number;
  mcu_temp_c: number;
  sd_total_kb: number;
  sd_free_kb: number;
  uptime_us: number;
  free_dtcm_bytes: number;
  free_ocram_bytes: number;
  lepton_fpa_temp_c: number;
  lepton_part_num: string;
}

export interface PerfTelemetry {
  acquire_us: number;
  stats_us: number;
  filter_us: number;
  scale_us: number;
  colorize_us: number;
  overlay_us: number;
  display_us: number;
  sd_write_us: number;
  usb_tx_us: number;
  loop_total_us: number;
  frame_count: number;
  frames_dropped: number;
  vospi_resyncs: number;
  vospi_crc_errors: number;
  usb_rx_errors: number;
  usb_crc_errors: number;
  live_fps_x100: number;
  video_fps_x100: number;
  stream_fps_x100: number;
  perf_mode: number;
  flags: number;
  display_spi_mhz: number;
  lepton_spi_mhz: number;
  cpu_mhz: number;
  mcu_temp_c: number;
  frame_period_us: number;
}

export interface RadParams {
  scene_emissivity: number;
  t_bkg_ck: number;
  tau_window: number;
  t_window_ck: number;
  tau_atm: number;
  t_atm_ck: number;
  refl_window: number;
  t_refl_ck: number;
  flags: number;
}

export interface FsEntry {
  name: string;
  size: number;
  mtime_epoch: number;
  is_dir: boolean;
}

export interface FsInfoResp {
  card_present: boolean;
  fs_type: number;
  total_kb: number;
  free_kb: number;
  root_entry_count: number;
}

export interface SdListing {
  info: FsInfoResp;
  entries: FsEntry[];
}

export type TeensyBoard = "teensy32" | "teensy36" | "teensy41";

export interface FirmwareImageInfo {
  board?: TeensyBoard;
  board_label?: string;
  sha256_hex: string;
  total_bytes: number;
  block_count: number;
  min_addr: number;
  max_addr: number;
}

export type ExportResolution =
  | "sensor1x"
  | "native"
  | "thermal_hd"
  | "thermal2k"
  | "thermal4k"
  | "hd720p"
  | "full_hd1080p"
  | "qhd1440p"
  | "uhd4k"
  | { custom: { width: number; height: number } };

export type ExportTheme = "dark" | "light";
export type RoiLabelDetail = "compact" | "full";

// ---------- Inspection reports (`cmd_export_report`) ----------

/** What a report says about the job; every field may be empty. */
export interface ReportHeader {
  title: string;
  site: string;
  inspector: string;
  /** Formatted for people ("5 Dec 2026"). */
  date: string;
  camera: string;
  notes: string;
}

/** One capture in a report: its pixels and how it is drawn and measured. */
export interface ReportCapture {
  name: string;
  taken: string;
  notes: string;
  pixels: number[];
  width: number;
  height: number;
  min_raw: number;
  max_raw: number;
  palette_id: string;
  rad: RadiometryParams;
  pipeline: DisplayPipeline;
  rois: Roi[];
}

export interface ReportRequest {
  output_path: string | null;
  header: ReportHeader;
  captures: ReportCapture[];
  resolution: ExportResolution;
  show_colorbar: boolean;
  show_histogram?: boolean;
  show_hud: boolean;
  show_regions?: boolean;
  roi_detail?: RoiLabelDetail;
  show_hot_cold?: boolean;
  show_center?: boolean;
  show_grid?: boolean;
  theme?: ExportTheme;
  unit: TempUnit;
  /** One web page (default), or Markdown with its pictures in a folder beside it. */
  format?: "html" | "md";
}

// ---------- Captures from Live (agents/rust-commands.md) ----------

/** `cmd_snapshot` → the saved `.DAT`, and its PNG when PNG-on-snapshot is on. */
export interface SnapshotInfo {
  path: string;
  png_path: string | null;
}

/** A region as Rust draws it (`roi.rs` geometry, `{id, name, geometry, material, visible}`). */
export interface RenderRegion {
  id: string;
  name: string;
  geometry: RoiGeometry;
  material: Material | null;
  visible: boolean;
}

/** How Rust draws a picture (`RenderSpec`): Copy image, Save PNG…, PNG on snapshot. */
export interface RenderSpec {
  palette_id: string;
  range?: { mode: "auto" | "manual"; min_c: number | null; max_c: number | null };
  material?: Material;
  sensor_material?: Material | null;
  overlays?: {
    regions?: RenderRegion[];
    colorbar?: boolean;
    histogram?: boolean;
    hud?: boolean;
    hot_cold?: boolean;
    center?: boolean;
    grid?: boolean;
    roi_colors?: (number | null)[];
    roi_detail?: RoiLabelDetail;
    theme?: ExportTheme;
    title?: string | null;
    unit?: TempUnit;
  };
  /** Integer upscale of the sensor image, 1–8. */
  scale?: number;
  /** Explicit high-res preset (e.g. `thermal2k`, `thermal4k`); overrides `scale` when set. */
  resolution?: ExportResolution;
  /** Active display pipeline (upscaler, sharpening, denoise, contrast boost, isotherms). */
  pipeline?: DisplayPipeline;
  /** How the picture turns (Live's Rotate and Mirror); regions stay in sensor coordinates. */
  orientation?: RenderOrientation;
  /** Live's temperature correction, for pictures Rust renders from the camera's raw frame. */
  correction?: { offset_c: number; gain: number } | null;
}

/** Rust's `Orientation`: mirrored first, then turned clockwise. */
export interface RenderOrientation {
  quarter_turns: number;
  mirror: boolean;
}

export type RenderSource =
  | "latest"
  | { kind: "local"; path: string }
  | { kind: "camera"; serial: string; sd_path: string }
  | { kind: "recording"; path: string; index: number };

export type RecordingStopReason = "user" | "disconnected" | "write_error" | "low_disk";

/** `cmd_record_stop` and the `recording-stopped` event. */
export interface RecordingInfo {
  path: string;
  frames: number;
  duration_ms: number;
  stopped: RecordingStopReason;
  detail: string | null;
}

/** `cmd_record_status`: the running recording or time-lapse. */
export interface RecordingStatus {
  path: string;
  frames: number;
  elapsed_ms: number;
  source: "studio" | "timelapse";
}

/** `camera-event`, serde externally tagged. Button `action`: 0 short, 1 long, 2 down, 3 up. */
export type CameraEvent =
  | { Button: { action: number | string; duration_ms: number } }
  | Record<string, unknown>;
