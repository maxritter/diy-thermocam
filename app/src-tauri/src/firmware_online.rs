//! Online camera firmware release check and SHA-256-verified download from GitHub Releases.
//!
//! Hardware version routing:
//! - V1 (`hw_version == 1`): latest `2.x.y` release → `Firmware_V1.hex` (`Teensy32`)
//! - V2 (`hw_version == 2`): latest `2.x.y` release → `Firmware_V2.hex` (`Teensy36`)
//! - V3 / V4 (`hw_version == 3 | 4`): latest `v4.x.y` release → `firmware.hex` (`Teensy41`)
//!
//! Downloads are restricted to `https://github.com/maxritter/diy-thermocam/releases/download/`,
//! verified against the release's `SHA256SUMS.txt` (when published), and validated with
//! `thermocam_core::flasher::parse_teensy_hex` before caching on disk for HalfKay flashing.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::Manager;
use thermocam_core::atomic_file::write_atomic;
use thermocam_core::flasher::{parse_teensy_hex, TeensyBoard};

use crate::error::{CmdError, CmdResult};

const RELEASES_API_URL: &str =
    "https://api.github.com/repos/maxritter/diy-thermocam/releases?per_page=25";
const ALLOWED_DOWNLOAD_PREFIX: &str =
    "https://github.com/maxritter/diy-thermocam/releases/download/";
const MAX_HEX_BYTES: usize = 4 * 1024 * 1024;
const MAX_CHECKSUMS_BYTES: usize = 64 * 1024;
const USER_AGENT: &str = concat!("diy-thermocam-studio/", env!("CARGO_PKG_VERSION"));

#[derive(Debug, Clone, Deserialize)]
pub struct GhAsset {
    pub name: String,
    pub browser_download_url: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GhRelease {
    pub tag_name: String,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub prerelease: bool,
    #[serde(default)]
    pub html_url: String,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub assets: Vec<GhAsset>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct FirmwareCheckResult {
    pub hw_version: u8,
    pub board_label: String,
    pub current_fw_version: u16,
    pub current_version: String,
    pub latest_fw_version: u16,
    pub latest_version: String,
    pub update_available: bool,
    pub tag: String,
    pub release_url: String,
    pub published_at: Option<String>,
    pub notes: String,
    pub asset_name: String,
    pub download_url: String,
    pub checksums_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DownloadedFirmware {
    pub path: String,
    pub name: String,
    pub sha256_hex: String,
    pub checksum_verified: bool,
    pub total_bytes: usize,
    pub block_count: usize,
    pub board: TeensyBoard,
    pub board_label: String,
}

pub fn expected_target_for_hw(
    hw_version: u8,
) -> Result<(TeensyBoard, u16, &'static str, &'static str), CmdError> {
    match hw_version {
        1 => Ok((
            TeensyBoard::Teensy32,
            2,
            "Firmware_V1.hex",
            "DIY-Thermocam V1 (Teensy 3.1/3.2)",
        )),
        2 => Ok((
            TeensyBoard::Teensy36,
            2,
            "Firmware_V2.hex",
            "DIY-Thermocam V2 (Teensy 3.6)",
        )),
        3 | 4 => Ok((
            TeensyBoard::Teensy41,
            4,
            "firmware.hex",
            "DIY-Thermocam V3/V4 (Teensy 4.1)",
        )),
        other => Err(CmdError::new(
            "unsupported_hardware",
            format!("unsupported camera hardware version {other}"),
        )),
    }
}

pub fn parse_fw_semver(tag: &str) -> Option<(u16, u16, u16)> {
    let trimmed = tag.trim();
    let rest = trimmed.strip_prefix('v').unwrap_or(trimmed);
    let mut parts = rest.split('.');
    let maj: u16 = parts.next()?.parse().ok()?;
    let min: u16 = parts.next()?.parse().ok()?;
    let pat: u16 = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((maj, min, pat))
}

pub fn semver_to_fw_num(maj: u16, min: u16, pat: u16) -> u16 {
    maj.saturating_mul(100)
        .saturating_add(min.saturating_mul(10))
        .saturating_add(pat)
}

pub fn fw_num_to_string(num: u16) -> String {
    format!("{}.{}.{}", num / 100, (num / 10) % 10, num % 10)
}

pub fn parse_sha256sums(text: &str, filename: &str) -> Option<String> {
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let hash = parts.next()?;
        let name = parts.next()?;
        let clean_name = name.trim_start_matches('*').trim_start_matches("./");
        if clean_name == filename && hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

pub fn validate_download_url(url: &str) -> Result<(), CmdError> {
    if !url.starts_with(ALLOWED_DOWNLOAD_PREFIX) {
        return Err(CmdError::new(
            "disallowed_url",
            "firmware downloads must come from maxritter/diy-thermocam GitHub Releases",
        ));
    }
    if url.contains("..") {
        return Err(CmdError::new("disallowed_url", "invalid download URL path"));
    }
    Ok(())
}

pub fn select_firmware_release(
    releases: &[GhRelease],
    hw_version: u8,
    current_fw_version: u16,
) -> Result<FirmwareCheckResult, CmdError> {
    let (_board, target_major, wanted_asset, board_label) = expected_target_for_hw(hw_version)?;

    let mut best: Option<((u16, u16, u16), &GhRelease, &GhAsset)> = None;
    for rel in releases {
        if rel.draft || rel.prerelease {
            continue;
        }
        let Some(ver) = parse_fw_semver(&rel.tag_name) else {
            continue;
        };
        let major_matches = if target_major >= 4 {
            ver.0 >= 4
        } else {
            ver.0 == target_major
        };
        if !major_matches {
            continue;
        }
        let Some(asset) = rel.assets.iter().find(|a| a.name == wanted_asset) else {
            continue;
        };
        if best.as_ref().is_none_or(|(bver, _, _)| ver > *bver) {
            best = Some((ver, rel, asset));
        }
    }

    let Some((ver, rel, asset)) = best else {
        return Err(CmdError::new(
            "no_release",
            format!("no published firmware release found for {board_label}"),
        ));
    };

    validate_download_url(&asset.browser_download_url)?;
    let checksums_url = rel
        .assets
        .iter()
        .find(|a| a.name == "SHA256SUMS.txt")
        .map(|a| a.browser_download_url.clone())
        .filter(|u| validate_download_url(u).is_ok());

    let latest_fw_version = semver_to_fw_num(ver.0, ver.1, ver.2);
    let latest_version = format!("{}.{}.{}", ver.0, ver.1, ver.2);
    let release_url = if rel.html_url.is_empty() {
        format!(
            "https://github.com/maxritter/diy-thermocam/releases/tag/{}",
            rel.tag_name
        )
    } else {
        rel.html_url.clone()
    };

    Ok(FirmwareCheckResult {
        hw_version,
        board_label: board_label.to_string(),
        current_fw_version,
        current_version: fw_num_to_string(current_fw_version),
        latest_fw_version,
        latest_version,
        update_available: latest_fw_version > current_fw_version,
        tag: rel.tag_name.clone(),
        release_url,
        published_at: rel.published_at.clone(),
        notes: rel.body.clone().unwrap_or_default().trim().to_string(),
        asset_name: asset.name.clone(),
        download_url: asset.browser_download_url.clone(),
        checksums_url,
    })
}

fn http_client() -> CmdResult<reqwest::Client> {
    static INIT_TLS: std::sync::Once = std::sync::Once::new();
    INIT_TLS.call_once(|| {
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    });
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| CmdError::new("network", format!("HTTP client setup failed: {e}")))
}

async fn fetch_bounded_text(
    client: &reqwest::Client,
    url: &str,
    max_bytes: usize,
) -> CmdResult<String> {
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| CmdError::new("network", format!("network error: {e}")))?;
    if !resp.status().is_success() {
        return Err(CmdError::new(
            "http_error",
            format!("GitHub returned HTTP {}", resp.status().as_u16()),
        ));
    }
    if let Some(len) = resp.content_length() {
        if len as usize > max_bytes {
            return Err(CmdError::new(
                "file_too_large",
                "downloaded file exceeds the safety size limit",
            ));
        }
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| CmdError::new("network", format!("download interrupted: {e}")))?;
    if bytes.len() > max_bytes {
        return Err(CmdError::new(
            "file_too_large",
            "downloaded file exceeds the safety size limit",
        ));
    }
    String::from_utf8(bytes.to_vec())
        .map_err(|_| CmdError::new("invalid_hex", "downloaded file is not valid UTF-8 text"))
}

/// Check GitHub Releases for the latest camera firmware matching `hw_version`.
#[tauri::command]
pub async fn cmd_check_camera_firmware(
    hw_version: u8,
    current_fw_version: u16,
) -> CmdResult<FirmwareCheckResult> {
    let _ = expected_target_for_hw(hw_version)?;
    let client = http_client()?;
    let resp = client
        .get(RELEASES_API_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| CmdError::new("network", format!("could not reach GitHub: {e}")))?;
    if !resp.status().is_success() {
        return Err(CmdError::new(
            "http_error",
            format!("GitHub Releases returned HTTP {}", resp.status().as_u16()),
        ));
    }
    let body = resp
        .bytes()
        .await
        .map_err(|e| CmdError::new("network", format!("failed reading GitHub response: {e}")))?;
    let releases: Vec<GhRelease> = serde_json::from_slice(&body)
        .map_err(|e| CmdError::new("parse_error", format!("invalid GitHub Releases JSON: {e}")))?;
    select_firmware_release(&releases, hw_version, current_fw_version)
}

/// Download a camera firmware `.hex` from GitHub Releases, verify SHA-256 and Teensy board match,
/// and store it in Studio's cache directory ready for HalfKay flashing.
#[tauri::command]
pub async fn cmd_download_camera_firmware(
    app: tauri::AppHandle,
    download_url: String,
    checksums_url: Option<String>,
    asset_name: String,
    expected_hw_version: u8,
) -> CmdResult<DownloadedFirmware> {
    let (expected_board, _, canonical_asset, _) = expected_target_for_hw(expected_hw_version)?;
    if asset_name != canonical_asset {
        return Err(CmdError::new(
            "wrong_board",
            format!("expected asset {canonical_asset} for hardware V{expected_hw_version}"),
        ));
    }
    validate_download_url(&download_url)?;
    if let Some(ref c_url) = checksums_url {
        validate_download_url(c_url)?;
    }

    let client = http_client()?;
    let hex_text = fetch_bounded_text(&client, &download_url, MAX_HEX_BYTES).await?;

    let expected_sha = if let Some(ref c_url) = checksums_url {
        let sums = fetch_bounded_text(&client, c_url, MAX_CHECKSUMS_BYTES).await?;
        let found = parse_sha256sums(&sums, &asset_name).ok_or_else(|| {
            CmdError::new(
                "checksum_missing",
                format!("SHA256SUMS.txt does not contain an entry for {asset_name}"),
            )
        })?;
        Some(found)
    } else {
        None
    };

    let img = parse_teensy_hex(&hex_text, expected_sha.as_deref())
        .map_err(|e| CmdError::new("verify_failed", e.to_string()))?;

    if img.board != expected_board {
        return Err(CmdError::new(
            "wrong_board",
            format!(
                "downloaded firmware targets {} instead of {}",
                img.board.label(),
                expected_board.label()
            ),
        ));
    }

    let cache_dir = app.path().app_cache_dir()?.join("firmware");
    let dest = cache_dir.join(&asset_name);
    write_atomic(&dest, hex_text.as_bytes())?;

    Ok(DownloadedFirmware {
        path: dest.to_string_lossy().into_owned(),
        name: asset_name,
        sha256_hex: img.sha256_hex,
        checksum_verified: expected_sha.is_some(),
        total_bytes: img.total_bytes,
        block_count: img.blocks.len(),
        board: img.board,
        board_label: img.board.label().to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_releases() -> Vec<GhRelease> {
        vec![
            GhRelease {
                tag_name: "studio-v1.0.0".into(),
                draft: false,
                prerelease: false,
                html_url: "https://github.com/maxritter/diy-thermocam/releases/tag/studio-v1.0.0"
                    .into(),
                published_at: Some("2026-12-03T21:30:00Z".into()),
                body: Some("Studio release".into()),
                assets: vec![GhAsset {
                    name: "DIY-Thermocam-Studio-macOS.dmg".into(),
                    browser_download_url: "https://github.com/maxritter/diy-thermocam/releases/download/studio-v1.0.0/DIY-Thermocam-Studio-macOS.dmg".into(),
                }],
            },
            GhRelease {
                tag_name: "v4.0.2".into(),
                draft: false,
                prerelease: false,
                html_url: "https://github.com/maxritter/diy-thermocam/releases/tag/v4.0.2".into(),
                published_at: Some("2026-11-30T21:00:00Z".into()),
                body: Some("On-device emissivity and HalfKay menu.".into()),
                assets: vec![
                    GhAsset {
                        name: "firmware.hex".into(),
                        browser_download_url: "https://github.com/maxritter/diy-thermocam/releases/download/v4.0.2/firmware.hex".into(),
                    },
                    GhAsset {
                        name: "SHA256SUMS.txt".into(),
                        browser_download_url: "https://github.com/maxritter/diy-thermocam/releases/download/v4.0.2/SHA256SUMS.txt".into(),
                    },
                ],
            },
            GhRelease {
                tag_name: "2.5.2".into(),
                draft: false,
                prerelease: false,
                html_url: "https://github.com/maxritter/diy-thermocam/releases/tag/2.5.2".into(),
                published_at: Some("2026-11-30T20:55:00Z".into()),
                body: Some("V1/V2 emissivity and HalfKay menu.".into()),
                assets: vec![
                    GhAsset {
                        name: "Firmware_V1.hex".into(),
                        browser_download_url: "https://github.com/maxritter/diy-thermocam/releases/download/2.5.2/Firmware_V1.hex".into(),
                    },
                    GhAsset {
                        name: "Firmware_V2.hex".into(),
                        browser_download_url: "https://github.com/maxritter/diy-thermocam/releases/download/2.5.2/Firmware_V2.hex".into(),
                    },
                    GhAsset {
                        name: "SHA256SUMS.txt".into(),
                        browser_download_url: "https://github.com/maxritter/diy-thermocam/releases/download/2.5.2/SHA256SUMS.txt".into(),
                    },
                ],
            },
            GhRelease {
                tag_name: "v4.9.9".into(),
                draft: true,
                prerelease: false,
                html_url: String::new(),
                published_at: None,
                body: None,
                assets: vec![GhAsset {
                    name: "firmware.hex".into(),
                    browser_download_url: "https://github.com/maxritter/diy-thermocam/releases/download/v4.9.9/firmware.hex".into(),
                }],
            },
        ]
    }

    #[test]
    fn routes_v1_v2_v3_v4_to_correct_release_and_asset() {
        let rels = sample_releases();

        let v1 = select_firmware_release(&rels, 1, 251).unwrap();
        assert!(v1.update_available);
        assert_eq!(v1.tag, "2.5.2");
        assert_eq!(v1.asset_name, "Firmware_V1.hex");
        assert_eq!(v1.current_version, "2.5.1");
        assert_eq!(v1.latest_version, "2.5.2");

        let v2 = select_firmware_release(&rels, 2, 252).unwrap();
        assert!(!v2.update_available);
        assert_eq!(v2.asset_name, "Firmware_V2.hex");

        let v3 = select_firmware_release(&rels, 3, 401).unwrap();
        assert!(v3.update_available);
        assert_eq!(v3.tag, "v4.0.2");
        assert_eq!(v3.asset_name, "firmware.hex");
        assert!(v3.checksums_url.is_some());

        let v4 = select_firmware_release(&rels, 4, 402).unwrap();
        assert!(!v4.update_available);
        assert_eq!(v4.tag, "v4.0.2");
    }

    #[test]
    fn parses_sha256sums_and_rejects_foreign_urls() {
        let txt = "\
760f33899204945b84542ec10902866761ba438c7ba7076a347b4b04c105a8d6  Firmware_V1.hex
b6afc6fc807627204e8dc32ce4b9f8145d7bd6de846e6f9eed47edfde8ca02f8 *./firmware.hex
";
        assert_eq!(
            parse_sha256sums(txt, "Firmware_V1.hex").as_deref(),
            Some("760f33899204945b84542ec10902866761ba438c7ba7076a347b4b04c105a8d6")
        );
        assert_eq!(
            parse_sha256sums(txt, "firmware.hex").as_deref(),
            Some("b6afc6fc807627204e8dc32ce4b9f8145d7bd6de846e6f9eed47edfde8ca02f8")
        );
        assert!(parse_sha256sums(txt, "missing.hex").is_none());

        assert!(validate_download_url(
            "https://github.com/maxritter/diy-thermocam/releases/download/v4.0.2/firmware.hex"
        )
        .is_ok());
        assert!(validate_download_url("https://evil.example.com/firmware.hex").is_err());
        assert!(validate_download_url(
            "https://github.com/maxritter/diy-thermocam/releases/download/../other"
        )
        .is_err());
    }

    #[test]
    #[ignore = "hits live GitHub Releases API; run manually with --ignored"]
    fn live_github_check_and_download_verify() {
        tauri::async_runtime::block_on(async {
            let client = http_client().unwrap();

            for (hw, cur_fw, exp_tag, exp_asset, exp_board) in [
                (
                    1u8,
                    251u16,
                    "2.5.2",
                    "Firmware_V1.hex",
                    TeensyBoard::Teensy32,
                ),
                (
                    2u8,
                    251u16,
                    "2.5.2",
                    "Firmware_V2.hex",
                    TeensyBoard::Teensy36,
                ),
                (3u8, 401u16, "v4.0.2", "firmware.hex", TeensyBoard::Teensy41),
            ] {
                let res = cmd_check_camera_firmware(hw, cur_fw).await.unwrap();
                assert!(res.update_available, "expected update for V{hw}: {res:?}");
                assert_eq!(res.tag, exp_tag);
                assert_eq!(res.asset_name, exp_asset);
                assert!(res.checksums_url.is_some());

                let hex_text = fetch_bounded_text(&client, &res.download_url, MAX_HEX_BYTES)
                    .await
                    .unwrap();
                let sums = fetch_bounded_text(
                    &client,
                    res.checksums_url.as_deref().unwrap(),
                    MAX_CHECKSUMS_BYTES,
                )
                .await
                .unwrap();
                let sha = parse_sha256sums(&sums, &res.asset_name).unwrap();
                let img = parse_teensy_hex(&hex_text, Some(&sha)).unwrap();
                assert_eq!(img.board, exp_board);
                println!(
                    "[LIVE GITHUB] V{hw} ({exp_tag}/{exp_asset}): SHA-256 OK, board={:?}, {} blocks",
                    img.board,
                    img.blocks.len()
                );
            }
        });
    }

    #[test]
    #[ignore = "flashes a real connected DIY-Thermocam V3/V4: 4.0.1 -> auto-detect -> 4.0.2"]
    fn live_hardware_downgrade_detect_and_auto_update_to_402() {
        use thermocam_core::flasher::{run_flash_update, FlashUpdateOptions, RealHalfKayDevice};
        use thermocam_core::protocol::transport::{list_ports, ProtocolClient, SerialTransport};
        use thermocam_core::protocol::{MsgType, BOOTLOADER_MAGIC};

        fn connect_teensy(deadline_secs: u64) -> (String, ProtocolClient<SerialTransport>) {
            let start = std::time::Instant::now();
            loop {
                for p in list_ports().into_iter().filter(|p| p.is_thermocam) {
                    if let Ok(t) = SerialTransport::open(&p.name) {
                        let mut c = ProtocolClient::new(t);
                        if c.hello().is_ok() {
                            return (p.name, c);
                        }
                    }
                }
                assert!(
                    start.elapsed() < Duration::from_secs(deadline_secs),
                    "timed out waiting for DIY-Thermocam serial reconnect"
                );
                std::thread::sleep(Duration::from_millis(500));
            }
        }

        tauri::async_runtime::block_on(async {
            let client = http_client().unwrap();

            // 1. Connect to live camera (if it is already waiting in HalfKay, skip directly to flashing 4.0.1)
            let mut cam_opt = list_ports()
                .into_iter()
                .filter(|p| p.is_thermocam)
                .find_map(|p| {
                    let t = SerialTransport::open(&p.name).ok()?;
                    let mut c = ProtocolClient::new(t);
                    let h = c.hello().ok()?;
                    println!(
                        "[LIVE] Initial camera on {}: hw=V{}, fw={} ({}), diag=0x{:02X}",
                        p.name, h.hw_version, h.fw_version, h.fw_build_str, h.diagnostic_mask
                    );
                    assert!(h.hw_version == 3 || h.hw_version == 4);
                    Some(c)
                });
            if cam_opt.is_none() {
                println!("[LIVE] Camera already in HalfKay update mode — flashing v4.0.1 directly");
            }

            // 2. Step back to v4.0.1 from GitHub Releases so we can test the real upgrade path
            let hex_401 = fetch_bounded_text(
                &client,
                "https://github.com/maxritter/diy-thermocam/releases/download/v4.0.1/firmware.hex",
                MAX_HEX_BYTES,
            )
            .await
            .unwrap();
            let sums_401 = fetch_bounded_text(
                &client,
                "https://github.com/maxritter/diy-thermocam/releases/download/v4.0.1/SHA256SUMS.txt",
                MAX_CHECKSUMS_BYTES,
            )
            .await
            .unwrap();
            let sha_401 = parse_sha256sums(&sums_401, "firmware.hex").unwrap();
            println!("[LIVE] Flashing v4.0.1 (sha256={})...", &sha_401[..12]);
            run_flash_update(
                &hex_401,
                Some(&sha_401),
                FlashUpdateOptions::default(),
                || {
                    if let Some(mut c) = cam_opt.take() {
                        let _ = c.request(
                            MsgType::EnterBootloaderReq,
                            &BOOTLOADER_MAGIC.to_le_bytes(),
                            Duration::from_millis(500),
                        );
                        drop(c);
                    }
                },
                RealHalfKayDevice::open,
                |ev| {
                    if !matches!(ev, thermocam_core::flasher::FlashEvent::Flashing { done, total } if done % 50 != 0 && done != total && done > 5) {
                        println!("[LIVE FLASH 4.0.1] {ev:?}");
                    }
                },
            )
            .unwrap();

            // 3. Reconnect and confirm camera is now running 4.0.1
            std::thread::sleep(Duration::from_secs(2));
            let (port1, mut cam1) = connect_teensy(20);
            let h1 = cam1.hello().unwrap();
            println!(
                "[LIVE] Reconnected on {port1}: hw=V{}, fw={} ({})",
                h1.hw_version, h1.fw_version, h1.fw_build_str
            );
            assert_eq!(h1.fw_version, 401);

            // 4. Run Studio's online firmware check against live GitHub Releases
            let check = cmd_check_camera_firmware(h1.hw_version, h1.fw_version)
                .await
                .unwrap();
            println!(
                "[LIVE] Auto-check result: update_available={}, {} -> {} (tag={}, asset={})",
                check.update_available,
                check.current_version,
                check.latest_version,
                check.tag,
                check.asset_name
            );
            assert!(check.update_available);
            assert_eq!(check.current_version, "4.0.1");
            assert_eq!(check.latest_version, "4.0.2");
            assert_eq!(check.asset_name, "firmware.hex");

            // 5. Download & SHA-256 verify v4.0.2 and flash via HalfKay
            let hex_402 = fetch_bounded_text(&client, &check.download_url, MAX_HEX_BYTES)
                .await
                .unwrap();
            let sums_402 = fetch_bounded_text(
                &client,
                check.checksums_url.as_deref().unwrap(),
                MAX_CHECKSUMS_BYTES,
            )
            .await
            .unwrap();
            let sha_402 = parse_sha256sums(&sums_402, &check.asset_name).unwrap();
            let img_402 = parse_teensy_hex(&hex_402, Some(&sha_402)).unwrap();
            assert_eq!(img_402.board, TeensyBoard::Teensy41);
            println!(
                "[LIVE] Verified v4.0.2 (sha256={}, {} blocks); flashing...",
                &sha_402[..12],
                img_402.blocks.len()
            );

            let mut cam1_opt = Some(cam1);
            run_flash_update(
                &hex_402,
                Some(&sha_402),
                FlashUpdateOptions::default(),
                || {
                    if let Some(mut c) = cam1_opt.take() {
                        let _ = c.request(
                            MsgType::EnterBootloaderReq,
                            &BOOTLOADER_MAGIC.to_le_bytes(),
                            Duration::from_millis(500),
                        );
                        drop(c);
                    }
                },
                RealHalfKayDevice::open,
                |ev| println!("[LIVE FLASH 4.0.1] {ev:?}"),
            )
            .unwrap();

            // 6. Reconnect and confirm camera is back on 4.0.2, healthy, and Up to date!
            std::thread::sleep(Duration::from_secs(2));
            let (port2, mut cam2) = connect_teensy(20);
            let h2 = cam2.hello().unwrap();
            println!(
                "[LIVE] Final camera on {port2}: hw=V{}, fw={} ({}), diag=0x{:02X}",
                h2.hw_version, h2.fw_version, h2.fw_build_str, h2.diagnostic_mask
            );
            assert_eq!(h2.fw_version, 402);
            assert_eq!(h2.diagnostic_mask, 0xFF);

            let check2 = cmd_check_camera_firmware(h2.hw_version, h2.fw_version)
                .await
                .unwrap();
            assert!(
                !check2.update_available,
                "expected up to date after flashing 4.0.2"
            );
            println!(
                "[LIVE] Post-flash check: Up to date ({})",
                check2.current_version
            );
        });
    }
}
