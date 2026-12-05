//! The Captures folder: default location, writability check, collision-free names and the
//! snapshot `.DAT` writer.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::dat::ThermalDat;
use crate::protocol::codec::FrameRaw;
use crate::radiometry::TempCorrection;
use crate::recording::fold_correction;

/// Firmware colour scheme written into snapshot `.DAT` files (Ironblack).
pub const SNAPSHOT_COLOR_SCHEME: u8 = 10;

/// A wall-clock time in the computer's time zone, used for capture names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LocalStamp {
    pub year: u16,
    pub month: u8,
    pub day: u8,
    pub hour: u8,
    pub minute: u8,
    pub second: u8,
}

impl LocalStamp {
    /// `YYYYMMDDHHMMSS`, the camera's own naming scheme.
    #[must_use]
    pub fn to_name(self) -> String {
        format!(
            "{:04}{:02}{:02}{:02}{:02}{:02}",
            self.year, self.month, self.day, self.hour, self.minute, self.second
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CaptureErrorKind {
    ReadOnly,
    NoSpace,
    NoFrame,
    Other,
}

impl CaptureErrorKind {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ReadOnly => "read_only",
            Self::NoSpace => "no_space",
            Self::NoFrame => "no_frame",
            Self::Other => "other",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CaptureError {
    pub kind: CaptureErrorKind,
    pub detail: String,
}

impl std::fmt::Display for CaptureError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.kind.as_str(), self.detail)
    }
}

impl std::error::Error for CaptureError {}

impl From<io::Error> for CaptureError {
    fn from(e: io::Error) -> Self {
        Self {
            kind: classify_io(&e),
            detail: e.to_string(),
        }
    }
}

/// ENOSPC on Linux/macOS, `ERROR_DISK_FULL` / `ERROR_HANDLE_DISK_FULL` on Windows.
const NO_SPACE_OS_CODES: &[i32] = &[28, 112, 39];
/// EROFS on Linux (30) and macOS (30), `ERROR_WRITE_PROTECT` on Windows (19).
const READ_ONLY_OS_CODES: &[i32] = &[30, 19];

/// Map an I/O error to the kinds the frontend explains.
#[must_use]
pub fn classify_io(e: &io::Error) -> CaptureErrorKind {
    match e.kind() {
        io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => {
            CaptureErrorKind::ReadOnly
        }
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => CaptureErrorKind::NoSpace,
        _ => match e.raw_os_error() {
            Some(code) if NO_SPACE_OS_CODES.contains(&code) => CaptureErrorKind::NoSpace,
            Some(code) if READ_ONLY_OS_CODES.contains(&code) => CaptureErrorKind::ReadOnly,
            _ => CaptureErrorKind::Other,
        },
    }
}

/// `picture_dir/Thermocam`, or `home/Pictures/Thermocam` when the system has no picture folder.
#[must_use]
pub fn default_captures_dir(
    picture_dir: Option<&Path>,
    home_dir: Option<&Path>,
) -> Option<PathBuf> {
    picture_dir
        .map(Path::to_path_buf)
        .or_else(|| home_dir.map(|h| h.join("Pictures")))
        .map(|p| p.join("Thermocam"))
}

/// Create `dir` if needed and prove a file can be created in it (the probe is removed again).
pub fn check_writable(dir: &Path) -> Result<(), CaptureError> {
    fs::create_dir_all(dir)?;
    let probe = dir.join(".thermocam-write-test");
    let mut f = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(&probe)?;
    let wrote = f.write_all(b"ok");
    drop(f);
    let _ = fs::remove_file(&probe);
    wrote?;
    Ok(())
}

/// First free path among `stem.ext`, `stem-2.ext`, `stem-3.ext`, … (`ext` `None` for folders).
#[must_use]
pub fn unique_path(dir: &Path, stem: &str, ext: Option<&str>) -> PathBuf {
    let name = |n: u32| -> String {
        let base = if n <= 1 {
            stem.to_string()
        } else {
            format!("{stem}-{n}")
        };
        match ext {
            Some(e) => format!("{base}.{e}"),
            None => base,
        }
    };
    let mut n = 1;
    loop {
        let candidate = dir.join(name(n));
        if fs::symlink_metadata(&candidate).is_err() {
            return candidate;
        }
        n += 1;
    }
}

/// Write `bytes` to a new file named after `stem` in `dir`, never overwriting an existing file.
pub fn write_new_file(
    dir: &Path,
    stem: &str,
    ext: &str,
    bytes: &[u8],
) -> Result<PathBuf, CaptureError> {
    fs::create_dir_all(dir)?;
    for _ in 0..10_000 {
        let path = unique_path(dir, stem, Some(ext));
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut f) => {
                if let Err(e) = f.write_all(bytes).and_then(|()| f.sync_all()) {
                    drop(f);
                    let _ = fs::remove_file(&path);
                    return Err(e.into());
                }
                return Ok(path);
            }
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e.into()),
        }
    }
    Err(CaptureError {
        kind: CaptureErrorKind::Other,
        detail: "no free file name".into(),
    })
}

/// Check each path the frontend wants moved to the Trash: it must lie inside `captures_root`.
#[must_use]
pub fn trash_targets(
    captures_root: &Path,
    paths: &[String],
) -> Vec<Result<PathBuf, crate::paths::PathError>> {
    paths
        .iter()
        .map(|p| crate::paths::ensure_within(captures_root, Path::new(p)))
        .collect()
}

/// What an entry of the Captures folder is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LocalCaptureKind {
    /// A single `.DAT` file.
    Snapshot,
    /// A folder of `.DAT` frames (Studio's recordings and time-lapses, copied camera videos).
    Recording,
    /// Anything else, listed under "Other files".
    Other,
}

impl LocalCaptureKind {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Snapshot => "snapshot",
            Self::Recording => "recording",
            Self::Other => "other",
        }
    }
}

/// One entry of the Captures folder for the library's "On this computer" tab.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LocalCapture {
    pub name: String,
    pub path: String,
    pub kind: LocalCaptureKind,
    /// Bytes of the file, or of a recording's frames.
    pub size: u64,
    /// Frames in a recording folder.
    pub frames: Option<u32>,
    pub mtime_ms: u64,
}

/// Compares bytes, so a name with non-ASCII characters never splits inside one.
fn has_ext(name: &str, ext: &str) -> bool {
    let (n, e) = (name.as_bytes(), ext.as_bytes());
    n.len() > e.len() && n[n.len() - e.len()..].eq_ignore_ascii_case(e)
}

fn mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// The entries of `dir` (one level). Edits (`.thermo.json`, `.thermo.json.bad`), a snapshot's
/// PNG beside its `.DAT`, and hidden files belong to their capture and are left out.
pub fn list_captures(dir: &Path) -> io::Result<Vec<LocalCapture>> {
    let mut names = std::collections::HashSet::new();
    let mut entries = Vec::new();
    for entry in fs::read_dir(dir)?.flatten() {
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        names.insert(name.to_ascii_lowercase());
        entries.push((name, entry));
    }
    let mut out = Vec::new();
    for (name, entry) in entries {
        if name.starts_with('.')
            || has_ext(&name, ".thermo.json")
            || has_ext(&name, ".thermo.json.bad")
        {
            continue;
        }
        if has_ext(&name, ".png") {
            let stem = &name[..name.len() - 4];
            if names.contains(&format!("{stem}.dat").to_ascii_lowercase()) {
                continue;
            }
        }
        let Ok(meta) = entry.metadata() else { continue };
        let path = entry.path().to_string_lossy().into_owned();
        if meta.is_dir() {
            let mut frames = 0u32;
            let mut size = 0u64;
            // A folder Studio may not read (another app's library) is listed as another file,
            // never failing the whole list.
            let inner = fs::read_dir(entry.path()).into_iter().flatten().flatten();
            for f in inner {
                let is_frame = f.file_name().to_str().is_some_and(|n| has_ext(n, ".dat"));
                if let (true, Ok(m)) = (is_frame, f.metadata()) {
                    if m.is_file() {
                        frames += 1;
                        size += m.len();
                    }
                }
            }
            let kind = if frames > 0 {
                LocalCaptureKind::Recording
            } else {
                LocalCaptureKind::Other
            };
            out.push(LocalCapture {
                name,
                path,
                kind,
                size,
                frames: (frames > 0).then_some(frames),
                mtime_ms: mtime_ms(&meta),
            });
        } else if meta.is_file() {
            let kind = if has_ext(&name, ".dat") {
                LocalCaptureKind::Snapshot
            } else {
                LocalCaptureKind::Other
            };
            out.push(LocalCapture {
                name,
                path,
                kind,
                size: meta.len(),
                frames: None,
                mtime_ms: mtime_ms(&meta),
            });
        }
    }
    Ok(out)
}

/// The longest capture name kept, in characters (before the number).
pub const MAX_NAME_CHARS: usize = 60;

/// A capture name the person typed, made safe for a file name on every system: path separators,
/// reserved characters and control characters become spaces, runs of spaces collapse, and
/// leading or trailing dots and spaces go. Empty when nothing usable is left.
#[must_use]
pub fn clean_capture_name(name: &str) -> String {
    let mapped: String = name
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                ' '
            } else {
                c
            }
        })
        .collect();
    let collapsed = mapped.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches(['.', ' ']);
    let short: String = trimmed.chars().take(MAX_NAME_CHARS).collect();
    let short = short.trim_end_matches(['.', ' ']).to_string();
    // Windows refuses these names whatever the extension.
    let upper = short.to_ascii_uppercase();
    let reserved = matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ((upper.starts_with("COM") || upper.starts_with("LPT"))
            && upper.len() == 4
            && upper.as_bytes()[3].is_ascii_digit());
    if reserved {
        format!("{short} capture")
    } else {
        short
    }
}

/// Every name in `dir` (one level) that a capture number continues after: unlike
/// [`list_captures`] this keeps edits (`.thermo.json`) whose capture is gone, so a new capture
/// never takes the number of a stale edit. The UI shows the next name from this list.
#[must_use]
pub fn capture_folder_names(dir: &Path) -> Vec<String> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().to_str().map(str::to_string))
        .collect()
}

/// `"<name> 001"`, the number after the highest one already in `dir` for that name (files,
/// recording folders and edits alike, any extension, any letter case). Numbers have at least
/// three digits.
#[must_use]
pub fn next_numbered_stem(dir: &Path, name: &str) -> String {
    let prefix = format!("{name} ").to_lowercase();
    let mut highest = 0u32;
    for file in capture_folder_names(dir) {
        let file = file.to_lowercase();
        let Some(rest) = file.strip_prefix(&prefix) else {
            continue;
        };
        let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
        let after = &rest[digits.len()..];
        // "Kitchen 004.dat", "Kitchen 004" (a recording) or "Kitchen 004-2.dat".
        let ends_well = after.is_empty() || after.starts_with('.') || after.starts_with('-');
        if !digits.is_empty() && ends_well {
            if let Ok(n) = digits.parse::<u32>() {
                highest = highest.max(n);
            }
        }
    }
    format!("{name} {:03}", highest.saturating_add(1))
}

/// The stem for the next capture: the cleaned name with its next number, or the time when no
/// name is set (`YYYYMMDDHHMMSS`, the camera's own scheme).
#[must_use]
pub fn capture_stem(dir: &Path, name: Option<&str>, now: LocalStamp) -> String {
    match name.map(clean_capture_name) {
        Some(n) if !n.is_empty() => next_numbered_stem(dir, &n),
        _ => now.to_name(),
    }
}

/// Save `frame` as `YYYYMMDDHHMMSS.DAT` (V4 layout, 38,805 bytes for 160 × 120) in `dir`.
pub fn write_snapshot(
    dir: &Path,
    frame: &FrameRaw,
    now: LocalStamp,
) -> Result<PathBuf, CaptureError> {
    write_snapshot_named(dir, frame, &now.to_name(), None)
}

/// Save `frame` as `<stem>.DAT` in `dir`, never overwriting (`<stem>-2.DAT` when taken). A
/// temperature correction is folded into the file's calibration, so the snapshot keeps the
/// corrected readings wherever it is opened.
pub fn write_snapshot_named(
    dir: &Path,
    frame: &FrameRaw,
    stem: &str,
    correction: Option<TempCorrection>,
) -> Result<PathBuf, CaptureError> {
    let mut dat = ThermalDat::from_frame(frame, SNAPSHOT_COLOR_SCHEME, 0);
    fold_correction(&mut dat, correction);
    write_new_file(dir, stem, "DAT", &dat.to_bytes())
}

#[cfg(test)]
mod name_tests {
    use super::*;

    #[test]
    fn names_are_cleaned_for_every_system() {
        assert_eq!(clean_capture_name("  Kitchen  "), "Kitchen");
        assert_eq!(clean_capture_name("Panel 3/4: east"), "Panel 3 4 east");
        assert_eq!(clean_capture_name("a\\b*c?d\"e<f>g|h"), "a b c d e f g h");
        assert_eq!(clean_capture_name("..hidden.."), "hidden");
        assert_eq!(clean_capture_name("tab\there"), "tab here");
        assert_eq!(clean_capture_name("   "), "");
        assert_eq!(clean_capture_name("CON"), "CON capture");
        assert_eq!(clean_capture_name("com1"), "com1 capture");
        assert_eq!(clean_capture_name("Küche Süd"), "Küche Süd");
        assert_eq!(
            clean_capture_name(&"x".repeat(80)).chars().count(),
            MAX_NAME_CHARS
        );
    }

    #[test]
    fn numbers_continue_after_the_highest_in_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(next_numbered_stem(dir.path(), "Kitchen"), "Kitchen 001");
        for f in [
            "Kitchen 001.DAT",
            "kitchen 007.dat",
            "Kitchen 003-2.DAT",
            "Kitchen 1000x.DAT",
        ] {
            fs::write(dir.path().join(f), b"x").unwrap();
        }
        fs::create_dir(dir.path().join("Kitchen 009")).unwrap();
        fs::write(dir.path().join("Kitchenette 050.DAT"), b"x").unwrap();
        fs::write(dir.path().join("Hall 099.DAT"), b"x").unwrap();
        assert_eq!(next_numbered_stem(dir.path(), "Kitchen"), "Kitchen 010");
        assert_eq!(next_numbered_stem(dir.path(), "Hall"), "Hall 100");
    }

    #[test]
    fn no_name_uses_the_time() {
        let dir = tempfile::tempdir().unwrap();
        let now = LocalStamp {
            year: 2026,
            month: 12,
            day: 5,
            hour: 14,
            minute: 3,
            second: 12,
        };
        assert_eq!(capture_stem(dir.path(), None, now), "20261205140312");
        assert_eq!(capture_stem(dir.path(), Some("  "), now), "20261205140312");
        assert_eq!(capture_stem(dir.path(), Some("Roof"), now), "Roof 001");
    }
}
