# Changelog

All notable changes to DIY-Thermocam are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Studio 1.3.0] - 2026-12-19

### Added
- **Unified high-resolution Export dialog:** Export captures, live frames, and recordings at `1×`, `HD`, `2K`, or `4K` with aspect-matched layouts (no letterboxing), bundled Geist UI/mono typography, and a live preview. Choose individual overlays: regions (toggle specific regions and choose `As on screen` or full `Min / Avg / Max`), hot and cold points, center reading, temperature grid, color scale with 48-bin histogram, info bar, and Dark or Light canvas.
- **More visual and radiometric thermal formats:** Save visual exports as **PNG**, **JPEG** (adjustable quality), **lossless TIFF**, or **lossless WebP**. Export radiometric data as **32-bit float TIFF** (°C per pixel), **16-bit centi-Kelvin TIFF** with JSON metadata, **temperature matrix CSV**, **measurements summary CSV**, **NumPy `.npy`**, raw **`.DAT`**, or **HTML / Markdown reports**.
- **Live-stepping numeric controls:** Adjust Color scale `From`/`To`, highlight bands, emissivity, reflected temperature, and alarm limits with `↑`/`↓` (`Shift` for 10×), mouse wheel while focused, or hover steppers and see the thermal image update live.

## [4.0.7] - 2026-12-19

### Fixed
- **V3 cold-boot shutter calibration (FFC):** Wait for the FLIR Lepton ROM to finish booting (`BOOT_STATUS=1`, `BOOT_MODE=1`, `BUSY=0`), apply the stored EEPROM gain mode before triggering the initial flat-field correction, verify the CCI shutter status with fallback handling, and preserve the gain setting during `readEEPROM()`. The camera now boots with a calibrated thermal image immediately instead of waiting for a later automatic shutter cycle.

## [Studio 1.2.3] - 2026-12-08

### Fixed
- **First-connect USB timeout on Windows (`timeout waiting for response to seq 1`):** Opening a serial port now asserts DTR on open, waits 50 ms for the OS USB serial driver to settle, flushes only stale input bytes, retries the `HELLO` handshake (accepting delayed replies and clearing stale pre-session events), and closes/reopens the port on timeout so freshly plugged or booting cameras connect without needing to unplug or power-cycle.

## [4.0.6] - 2026-12-08

### Fixed
- **USB serial handshake scanner:** Drains leading stray bytes in one bounded pass and resets the 50 ms magic-byte window cleanly so a `HELLO` packet arriving after serial noise is never dropped.
- **Live mode watchdog on stray USB bytes:** Non-protocol bytes on USB no longer reset Lepton frame capture in Live mode.

## [Studio 1.2.2] - 2026-12-07

### Fixed
- **Camera menu stay-in after exiting USB PC mode:** When you hold the camera touchscreen to leave USB PC mode (`EVT_SESSION_EXIT` reason `user_touch`), Studio now releases the serial port and stays disconnected with a **Reconnect** action instead of auto-reconnecting 6 seconds later and pulling the camera back out of its menu.
- **Bootloader reboot notice:** Entering HalfKay update mode no longer shows a spurious "Thermocam unplugged" toast.

## [4.0.5] - 2026-12-07

### Fixed
- **Touchscreen exit from USB PC mode:** Holding the screen (~0.8 s with 200 ms resistive-touch bounce tolerance) now reliably leaves USB PC mode, opens the Main Menu directly, and ignores incoming USB reconnect probes until you return to Live mode.

## [2.5.5] - 2026-12-07 (V1 & V2 — Teensy 3.2 / 3.6)

### Fixed
- **V1/V2 USB unplug freeze:** Added the `written == 0` bounded-timeout guard to `write_all_bounded()` and immediate TX-stall session exit so unplugging the USB cable during PC streaming never hangs or freezes the live screen.
- **V1/V2 touchscreen exit from USB PC mode:** Holding the screen (~0.8 s with 200 ms XPT2046 bounce tolerance) exits USB PC mode directly into the Main Menu and ignores reconnect probes from older Studio versions while you navigate menus.

## [Studio 1.2.1] - 2026-12-06

### Fixed
- **Live image after a firmware update:** After Studio updated the camera's firmware, it said the camera was connected again, but the live image stayed frozen and the Camera page kept showing the old version until you reconnected by hand. Studio now opens the camera again by itself, and a camera that is still restarting is retried quietly.

## [Studio 1.2.0] - 2026-12-06

### Added
- **Rotate in quarter turns and mirror (Live › Image options):** 0°, 90°, 180° or 270°. Regions, labels, the cursor reading and exported pictures turn with the image; `.DAT` files keep the sensor's orientation. This replaces the Rotate 180° switch, whose regions did not follow the picture.
- **Two highlight bands:** each band paints above, below or between temperatures in its own color and is marked on the color scale.
- **Changes since a reference:** pin a moment, then see what warmed up or cooled down since, on the image, the cursor and each region's reading.
- **Webcam picture (macOS and Windows):** blend a webcam's picture or its outlines with the thermal image, lined up by dragging. Display only. On Linux, Studio now turns on WebKitGTK's camera access for its own page; the webcam there also needs GStreamer's camera plugins and is not yet tested.
- **Chart markers:** markers A and B on the Over time chart, and in the recording player, show min, average, max, change and rate between them. **Save PNG…** saves the chart.
- **More alarm conditions:** between, outside, rises faster than and falls faster than; a sound action; alarms that fire once and switch themselves off.
- **Capture names:** name and number captures after the job, such as `Kitchen 001.DAT`, for snapshots, recordings, time-lapses and alarm captures.
- **Export several captures at once:** pictures, temperatures, TIFFs, a summary table and one report for every selected capture, optionally measured with Live's regions.
- **Report header:** reports open with a title, site, inspector and date, then a summary table. Studio remembers the header for the next report.
- **Temperature correction (Camera › Accuracy):** check the camera against one or two references of known temperature. Studio corrects every reading for that camera and measuring range, and captures saved while it is on keep the corrected readings.

### Fixed
- **Camera name:** a V3 or V4 camera now reads **Thermocam V3/V4** everywhere. Before, the top bar said V4 and the Camera page said V3 for the same camera; firmware 4.x reports both boards alike.
- **Update dialog date:** the release date reads day first, such as 5 Dec 2026, like the rest of Studio.
- **Save error:** when Studio may not write to the captures folder (a read-only drive, missing permission or a macOS privacy block), the message now says so instead of calling the folder read-only.

## [4.0.4] - 2026-12-06

### Fixed
- **Hottest and coldest labels:** The labels now sit beside their marker instead of under it, so they no longer cover the center crosshair, the spot temperature, each other or the other marker. Near the color bar or the screen edges they move to the free side, and their darker box keeps the text readable on hot or cold areas.
- **No more -273.15 °C:** A pixel or spot reading without a value (an empty sensor packet) is ignored, so the color scale, the hottest and coldest point and the spot temperature keep their last good value.

## [4.0.3] - 2026-12-05

### Changed
- **Faster start-up:** The camera now waits only until the Lepton finishes its first flat-field correction (about 1.3 s on a Lepton 3.5) instead of a fixed 2 s.
- **Lower idle load in live view:** Between Lepton frames the processor now sleeps until the next interrupt instead of spinning at 450 MHz. Frame rate and USB response are unchanged; the processor ran about 1.4 °C cooler in our test.
- **Screen off:** While the screen is off the camera stops reading Lepton frames and sleeps between touch checks, then resynchronizes the Lepton when you touch the screen.
- **Steadier battery gauge:** The battery reading averages 8 samples and smooths over successive checks, so a short voltage dip under load no longer makes the percentage jump. While running on battery the shown percentage no longer climbs back up.
- **Faster Gallery:** Images and video frames load with one bulk read instead of tens of thousands of single-byte reads, and saved `.BMP` files load row by row. Counting and deleting video frames takes one pass over the folder.
- **No more flicker:** Video-to-BMP conversion draws its progress card once and only updates the bar and counter, with one progress bar across all folders of a long recording. The Gallery no longer flashes a full-screen "Loading.." before every image, and the temperature-point screen no longer blinks its buttons.
- **Gain switch keeps your limits:** Switching Lepton gain rescales manual temperature limits, and presets saved from this version on remember their gain so they load correctly in the other gain.

### Fixed
- **Saved `.BMP` showed the wrong frame:** With BMP conversion on, a button capture saved the previous frame, including the battery, time and storage pills, instead of the clean frame that matches the `.DAT`.
- **Gallery "Find" crash:** A file or folder on the SD card whose name has an out-of-range date or time (for example month 13 or hour 99) could crash the camera in **Find**. Such entries are now skipped.
- **Videos longer than 1000 frames:** BMP conversion now converts every 1000-frame folder of a recording, instead of only the last folder with wrong frame numbers. A frame that cannot be read is skipped instead of saved as a copy of the previous one.
- **Gallery images with low-gain data:** Images are shown and converted with the gain they were captured in, so temperatures are no longer about 10× off when the camera is in the other gain.
- **Gallery and live temperature points:** Leaving the Gallery restores your own temperature points; out-of-range points in damaged files are dropped. A USB session started from the Gallery now sees the camera's live settings, not those of the image on screen.
- **Gallery "Find" cancelled:** Cancelling **Find** or picking a missing date keeps the image you were viewing.
- **Video deletion:** Deleting a video removes every file in its folder, even if frame numbers have gaps; before, the folder could stay behind.
- **Two captures in the same second:** The second capture now gets the next second's name instead of replacing the first.
- **Range › Manual › Back:** Backing out of the preset chooser keeps the camera in its previous mode instead of switching it to manual.
- **Push-button bounce:** One press can no longer both stop a recording and abort the BMP conversion that follows, or save two images.
- **Studio connection:** The hot/cold threshold is exchanged in 0.1 °C as documented, also when the camera shows Fahrenheit, and switching °C/°F on the camera converts the stored threshold. Changing the screen-off time from Studio takes effect immediately (it could switch the screen off at once). Long SD commands no longer end the session with a heartbeat timeout, Lepton stall recovery keeps working after a Studio-triggered FFC, and a Studio capture always stores unfiltered raw data.
- The battery self-test now reports a failed battery reading. Before, the check could never trigger.
- A corrupted saved temperature preset (minimum not below maximum) is ignored and the camera falls back to automatic limits, instead of drawing the image with broken limits.
- Hot/cold mode level and color loaded from memory are range-checked; invalid values turn the mode off or fall back to white.
- Video frame images are overwritten instead of appended to if a file with the same name already exists.
- System Status showed `FW 4.0.2` regardless of the installed version; it now shows the real firmware version.

## [Studio 1.1.0] - 2026-12-04

### Added
- **Automatic camera firmware updater (`app/`):** On USB connect, Studio detects the camera's hardware version (`V1`, `V2`, `V3`, or `V4`), checks GitHub Releases for the latest matching firmware (`Firmware_V1.hex`, `Firmware_V2.hex`, or `firmware.hex`), verifies its `SHA256SUMS.txt` checksum and Teensy board header, and flashes it in one click. Manual local flashing remains available under **Camera › Custom .hex…**.
- **Camera update UI:** Added a subtle dot on the **Camera** tab, a connect notification toast, an inline update card and status pill on the Camera page, and the new online firmware update dialog.

### Fixed
- **Teensy 4.1 HalfKay flashing on macOS (`thermocam-core`):** Matched PJRC `teensy_loader_cli`'s FlexSPI NOR erase retry window across initial blocks `0–4` (`50 ms` polling), preventing `kUSBHostReturnPipeStalled` (`0xE0005000`) errors during V3/V4 flashing.
- **Camera model display:** Camera page now displays the connected model (`Thermocam V1`–`V4`) instead of hardcoded `Thermocam V4`.

## [Studio 1.0.0] - 2026-12-03

First standalone Studio release (`studio-v1.0.0`), decoupling Studio desktop versioning from camera firmware (`v4.0.2` for V3/V4, `2.5.2` for V1/V2).

### Added
- **Built-in signed auto-updater (`app/`):** Integrated Tauri v2 updater and process plugins (`tauri-plugin-updater`, `tauri-plugin-process`) with minisign verification against `latest.json` on GitHub Releases.
- **Settings & Update dialog:** Added **Automatic updates** toggle (silent launch check, default on), **Check for updates…** Gear Menu entry with pending-version badge, silent launch notification toast, and an Update dialog showing release notes, live download progress, and safe restart deferral while recording, time-lapsing, or flashing camera firmware.
- **Dedicated Studio release pipeline (`.github/workflows/release-studio.yml`):** Builds signed macOS universal (`.dmg` + `.app.tar.gz`), Azure-signed & minisigned Windows NSIS `.exe`, Linux `.AppImage` + `.deb`, and generates `latest.json` automatically on `studio-v*` tags.

## [4.0.2] - 2026-11-30

### Added
- **On-device Emissivity editor (`Settings › Hardware › Emiss.`):** Set FLIR Lepton radiometric scene emissivity on the camera with quick presets (`Matte 0.95`, `Skin 0.98`, `Paint 0.90`, `Metal 0.70`) and a `0.10–1.00` stepper, persisted to EEPROM and shown in System Status (`THERMAL / EMISS`).
- **On-device Firmware Update menu (`Settings › Hardware › FW Upd.`):** Confirmed HalfKay bootloader entry from the touchscreen so cameras can be flashed from Studio or Teensy Loader without pressing the hardware Program button.
- **`< Cancel` pill in Temperature Points placement:** Cancel spot placement directly from the touchscreen while continuing to service USB serial connections.

### Changed
- Upgraded `Settings › Hardware` to a 6-tile 3×2 grid (`Battery`, `Gain`, `Emiss.`, `Format`, `USB MTP`, `FW Upd.`).
- Hardened video menu counter formatting with `snprintf`.

### Fixed
- Fixed colorbar tick label buffer sizing and right-alignment so 4-character temperatures (`-100` to `450`) render cleanly without clipping or negative-zero artifacts.

## [4.0.1] - 2026-11-30

### Added
- **Universal V1, V2, V3 & V4 firmware flashing in Studio (`app/`):** Native HalfKay updater now flashes DIY-Thermocam V1 (`Teensy 3.1/3.2`), V2 (`Teensy 3.6`), and V3/V4 (`Teensy 4.1`) `.hex` files directly from **Camera › Update firmware…**, with automatic board detection and dual-layer board-mismatch protection (before rebooting via Protocol v2 `hw_version` and against the HalfKay HID usage ID).

## [4.0.0] - 2026-11-25

Major release unifying firmware, desktop software, KiCad 10 hardware, parametric enclosures, single-source BOM, and documentation into one repository.

### Added
- **Unified repository:** Merged `firmware/`, `app/`, `hardware/` (`pcb/`, `enclosure/`, `bom/`), `docs/`, and `website/` with path-filtered CI, `.vscode/` tasks, and `.githooks/pre-commit`.
- **USB Protocol v2.0 (`docs/protocol-v2.md`):** Little-endian binary framing with CRC-8 and CRC-32 checks. Measured on a real camera at **8.77 fps** streaming, **0.26 ms** median command latency, and **9.20 MB/s** direct microSD reads without MTP.
- **Desktop Studio (`app/`):** Cross-platform Tauri v2, Rust (`thermocam-core`), React 19, and WebGL2 app for macOS, Windows, and Linux. Includes Standard and Pro modes, 19 firmware plus 4 scientific colormaps, ROIs with per-ROI emissivity, Line Profiles, isotherms, and Time Plotter alarms. Exports H.264 MP4, GIF, 16-bit Kelvin TIFF, and reports, with direct SD browsing and HalfKay firmware updates.
- **Firmware tests and simulator (`firmware/tests_host/`, `firmware/sim/`, `firmware/test/`):** Host C++17 unit tests, virtual Protocol v2 simulator, and physical Teensy 4.1 hardware regression suite.
- **KiCad 10 V4.0 PCB (`hardware/pcb/`):** Zero-solder PCBA with USB-C, ESD protection (`USBLC6-2SC6`), TI `BQ24074RGTR` charger, and TI `TPS61022RWUR` 5 V boost. Adds `AO3401A`/`AO3400A` reverse-polarity protection, 2 A PTC fuse, `XC6206P332MR-G` 3.3 V RTC LDO, SMD switches, USB pogo pins, touch jumpers, and 31 verified LCSC SKUs.
- **Parametric [build123d](https://github.com/gumyr/build123d) enclosures (`hardware/enclosure/`):** V4.0 support-free 3D-printed shell (`STEP`, `STL`, `3MF`) and 3 mm acrylic case (`SVG`, `DXF`). Clears both FLIR Lepton 3.5 (`71°`) and 3.1R (`119°`), with a dovetail lens cap, `505060` battery cradle, `1/4"-20` tripod pocket, automated geometry tests, and Blender renders.
- **Single-source BOM (`hardware/bom/`):** Machine-readable `bom.csv` and `validate_bom.py` aligned 1:1 with all 31 V4.0 LCSC SKUs.
- **Official website (`website/`):** Astro 5 + Starlight site for `www.diy-thermocam.net` with an interactive `/docs/partlist/` configurator, Pagefind search, and single-sourced repo docs.

### Changed
- Migrated firmware builds from PlatformIO to `arduino-cli` (`firmware/sketch.yaml`) pinned to Teensy core `1.62.0` (`0 errors, 0 warnings`).
- Upgraded on-device video playback to double-buffered rendering and restored interactive menus cleanly after USB disconnect.
- Updated manuals and hardware docs for Firmware 4.0 benchmarks, the V4.0 hardware, and `.DAT` compatibility.

### Fixed
- Resolved all Teensy 1.62.0 compiler warnings in firmware sources.
- Fixed USB serial live streaming stability and menu-return state handling (`#122`, `#123`).
- Fixed Python live viewer crash when displaying temperature points.

## [3.0.4] - 2023-05-06
- Firmware Version 3.0.4 ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/3.0.4)).

## [3.0.3] - 2023-05-05
- Firmware Version 3.0.3 ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/3.0.3)).

## [3.0.2] - 2021-06-21
- Firmware Version 3.0.2 ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/3.0.2)).

## [3.0.1] - 2021-06-05
- Firmware Version 3.0.1 ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/3.0.1)).

## [3.0.0] - 2021-06-04
- Initial DIY-Thermocam V3 (Teensy 4.1) firmware release ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/3.0.0)).

## [2.5.4] - 2026-12-06 (V1 & V2 — Teensy 3.2 / 3.6)
- Latest release for DIY-Thermocam V1 and V2 ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/2.5.4), source on branch [`v2.4.x`](https://github.com/maxritter/diy-thermocam/tree/v2.4.x/Firmware_V2)).
- **Wrong temperatures for a split second:** A frame the camera could not read completely from the Lepton was still measured, so the color scale and the hottest point jumped to wild values. Such a frame is now skipped and the last good one stays on screen. The Lepton packet check can no longer switch itself off after a burst of errors.
- **Readable labels:** Text boxes cover their whole text in live mode and in the video recording overlays. The hottest and coldest labels sit beside their marker, clear of the crosshair, the spot temperature and each other, on a darker box.
- **Spot sensor checksum:** The MLX90614 reading is checked with its checksum; a corrupted reading is read again or skipped.
- **Saving after a failed sensor read:** The camera shows "Save failed" after about 3 s instead of staying on "SAVING", Studio and the Thermal Live Viewer get an error instead of an old or incomplete frame, and no stray JPEG is left behind.
- **No more -273.15:** Pixels and temperature points without a value are no longer shown as -273.15, and menus keep their picture when a read fails.

## [2.5.3] - 2026-12-05 (V1 & V2 — Teensy 3.2 / 3.6)
- Previous release for DIY-Thermocam V1 and V2 ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/2.5.3), source on branch [`v2.4.x`](https://github.com/maxritter/diy-thermocam/tree/v2.4.x/Firmware_V2)).
- **Gallery "Find" crash:** A file or folder whose name has an out-of-range date or time (for example month 13 or hour 99) could crash the camera. Such entries are now skipped.
- **Gallery and live temperature points:** Leaving the Gallery restores your own temperature points. Out-of-range points from USB or a damaged `.DAT` file are dropped instead of reading past the image buffer.
- **Saved settings are range-checked:** The hot/cold level and color and the combined-mode alignment offsets are checked when loaded, so corrupted values can no longer overwrite memory.
- **Battery:** The self-test now detects a failed battery reading. The gauge averages 8 samples and smooths successive readings, so the percentage no longer jumps or climbs back up on battery.
- **Temperature limit preset at start-up:** Radiometric Lepton 2.5/3.5 cameras load the selected preset at start-up, like the other cameras after warm-up.
- **Studio connection (USB Protocol v2):** The hot/cold level is exchanged in 0.1 °C also in Fahrenheit mode, screen-off changes take effect immediately, and switching to manual limits turns automatic FFC off.
- **Smaller fixes:** A second visual-camera JPEG saved in the same second replaces the first instead of being appended to it; the V1 visual camera no longer crashes or hangs when a buffer allocation fails or the camera stops responding; one button press can no longer both stop a recording and abort its BMP conversion; System Status shows the installed firmware version instead of a fixed "2.52".

## [2.5.2] - 2026-11-30 (V1 & V2 — Teensy 3.2 / 3.6)
- Previous release for DIY-Thermocam V1 and V2 ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/2.5.2), source on branch [`v2.4.x`](https://github.com/maxritter/diy-thermocam/tree/v2.4.x/Firmware_V2)).
- Added on-device radiometric Emissivity editor (`Matte 0.95`, `Skin 0.98`, `Paint 0.90`, `Metal 0.70` presets + `0.10–1.00` stepper, EEPROM-persisted) and System Status emissivity readout.
- Added confirmed on-device `FW Upd.` HalfKay bootloader entry in the new 6-tile 3×2 Hardware Settings menu.
- Restored saved UI theme inside `display_init()` so the boot splash and POST match Light/Dark/High-Contrast immediately.
- Added `< Cancel` pill during Temperature Point placement, touch-to-cancel + USB serial polling while waiting for SD card insert, bounded touch/button release waits, deduplicated date/time chooser, refactored live HUD helpers, and `snprintf`-safe calibration progress formatting.

## [2.5.1] - 2026-11-30 (V1 & V2 — Teensy 3.2 / 3.6)
- Older release for DIY-Thermocam V1 and V2 ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/2.5.1), source on branch [`v2.4.x`](https://github.com/maxritter/diy-thermocam/tree/v2.4.x/Firmware_V2)). Can be flashed directly from DIY-Thermocam Studio 4.0.1+.
- Ported the modern 2026 UI from Firmware 4.0 (Dark/Light/High-Contrast themes, vector Ironbow boot splash, crisp Monaco/Menlo fonts, 2-page vector tile Main Menu, Visual LUT Palette Picker, 1-tap 3×3 Overlays Grid, modern Gallery/Video choosers, and System Status screen), reclaiming >24 KB of flash on both V1 and V2.
- Upgraded to Teensyduino 1.62.0 (GCC 15.2) and its bundled `ADC`, `Bounce`, `EEPROM`, `i2c_t3`, `Metro`, `SPI`, and `Time` libraries with pinned `sketch.yaml` profiles and zero firmware compiler warnings.
- Added bulk sector-buffered SD card I/O (5×–20× faster `.DAT`/`.BMP` save and load), non-blocking touch/button ISRs with touch-release lockout, fused single-pass min/max scan, `memmove` combined-mode resize, pre-filter lossless `.DAT` video capture with drift-free `millis()` intervals, universal `checkSerial()` polling from every menu, and a native V1/V2 host UI simulator (`sim/`).

## [2.5.0] - 2026-11-27 (V1 & V2 — Teensy 3.2 / 3.6)
- Added full USB Protocol v2.0 (`TC2\0`) support for DIY-Thermocam Studio on V1 and V2 ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/2.5.0)).

## [2.4.9] - 2026-11-27 (V1 & V2 — Teensy 3.2 / 3.6)
- Latest maintenance release for DIY-Thermocam V1 and V2 ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/2.4.9), source on branch [`v2.4.x`](https://github.com/maxritter/diy-thermocam/tree/v2.4.x/Firmware_V2)). V3 and V4 cameras (Teensy 4.1) use `4.0.0`.
- Fixed runaway calibration compensation in Fahrenheit/Celsius, EEPROM preset validation and auto-healing on upgrade, MLX90614 I2C retry freezes, Lepton 2.5/3.5 ID collision and bounded CCI I2C, and V1 USB Mass Storage boot jump (`extern "C" startup_late_hook`).
- Ported VoSPI CCITT CRC-16 verification, symmetric integer 3×3 filters, RGB565 colormap LUT, fixed-point V2 bilinear upscaling, and single-transaction V1 SPI refresh from Firmware 4.0.

## [2.4.8] - 2021-02-07
- Previous DIY-Thermocam V1/V2 (Teensy 3.2/3.6) firmware release ([GitHub Release](https://github.com/maxritter/diy-thermocam/releases/tag/2.4.8)).
