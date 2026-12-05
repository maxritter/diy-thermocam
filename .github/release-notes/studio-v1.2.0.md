DIY-Thermocam Studio 1.2.0 adds ten measuring tools for inspections. Rotate the image, highlight temperature bands, see what changed and overlay a webcam picture. Correct the camera against a known temperature, and export many captures with one report.

## Downloads

| | File |
| --- | --- |
| **Studio for macOS** (Apple silicon and Intel) | `DIY-Thermocam-Studio-macOS.dmg` |
| **Studio for Windows** 10 and 11 | `DIY-Thermocam-Studio-Windows.exe` |
| **Studio for Linux** (x86-64) | `DIY-Thermocam-Studio-Linux.AppImage` or `.deb` |

Already running **Studio 1.1.0**? Studio offers this update itself (**Settings › Check for updates…**).

## What's new

- **Rotate in quarter turns (Live › Image options):** 0°, 90°, 180° or 270°, and mirror. Regions, labels, the cursor reading and exported pictures turn with the image. `.DAT` files keep the sensor's orientation.
- **Two highlight bands:** paint everything above, below or between two temperatures in a color of your choice. Each band is marked on the color scale.
- **Changes since a reference:** pin a moment, then see what warmed up or cooled down since, on the image, under the cursor and in each region.
- **Webcam picture (macOS and Windows):** blend a webcam's picture, or just its outlines, with the thermal image and drag to line them up. The webcam picture is never saved.
- **Chart markers:** place markers A and B on the Over time chart or in the recording player to read min, average, max, change and rate between them. **Save PNG…** saves the chart.
- **More alarm conditions:** between, outside, rises faster than and falls faster than. Alarms can play a sound and can fire once, then switch themselves off.
- **Capture names:** name captures after the job, such as `Kitchen 001.DAT`. Studio numbers snapshots, recordings, time-lapses and alarm captures in order.
- **Export several captures at once (Captures):** pictures, temperatures, TIFFs, a summary table and one report for every selected capture, optionally measured with Live's regions.
- **Report header:** reports open with a title, site, inspector and date, then a summary table. Studio remembers the header for the next report.
- **Temperature correction (Camera › Accuracy):** check the camera against one or two references of known temperature. Studio corrects every reading for that camera and measuring range, and captures saved while it is on keep the corrected readings.

## Fixed

- **Camera name:** a V3 or V4 camera now reads **Thermocam V3/V4** everywhere. Before, the top bar said V4 and the Camera page said V3 for the same camera.
- **Update dialog date:** the release date reads day first, such as 5 Dec 2026.
- **Save error:** when Studio may not write to the captures folder, the message now says so. Before, it called the folder read-only, even when macOS had only blocked access to Pictures.

The full list is in the [changelog](https://github.com/maxritter/diy-thermocam/blob/master/CHANGELOG.md). `SHA256SUMS.txt` lists a checksum for every file.
