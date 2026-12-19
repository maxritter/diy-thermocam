# Desktop app and software

DIY-Thermocam Desktop Studio is a free app for macOS, Windows and Linux. It shows the live image, measures temperatures, edits and exports captures, reads the microSD card and updates the firmware.

![Live view of a breaker panel with a box on the hot breaker, a line across the row, the color scale and the charts below](/images/studio/studio-live-pro.png)

## Supported systems

Download the installer from [GitHub Releases](https://github.com/maxritter/diy-thermocam/releases).

| System | Architecture | Setup |
| --- | --- | --- |
| macOS 12+ | Apple Silicon (`arm64`) and Intel (`x64`) | None |
| Windows 10 / 11 | `x64` | None |
| Linux | `x86_64` | Set up [USB permissions](/docs/manual/#linux-usb-permissions) once |

## How Studio works

Studio has three places, chosen in the header: **Live**, **Captures** and **Camera**.

| Live | An opened capture | Captures library |
| --- | --- | --- |
| ![Studio Live view of a house in Ironblack.](/images/studio/studio-live-standard.png) | ![Saved solar panel snapshot with a hot-cell box.](/images/studio/studio-editor.png) | ![Captures library on the microSD card.](/images/studio/studio-sd-browser.png) |

<details>
<summary>Technology and speed</summary>

- Built with [Tauri v2](https://github.com/tauri-apps/tauri), Rust (`thermocam-core`), React 19 and WebGL2.
- Talks to the camera over [USB Protocol v2](/docs/protocol-v2/).
- Measured on a Teensy 4.1 with Lepton 3.5: 8.77 fps live, 0.26 ms median command latency, 9.20 MB/s microSD reads.

</details>

### First start

- Plug in the camera and Studio connects by itself.
- No camera? Click **Try the demo camera** for real sample captures.
- Unplugged, the last image stays dimmed until the camera returns.

### Live

- Drag the color scale's handles to fix the range, nudge `From` / `To` live with `↑`/`↓` or the scroll wheel, or leave it on **Auto**.
- Palettes: the 19 firmware ones, `Inferno`, `Viridis`, `Magma`, `Plasma`, `Turbo`.
- Import your own under **Image › All palettes**.
- Draw spots, boxes, circles, polygons, lines and differences (keys `V S B C P L D`).
- The **Measure** tab lists each region's min, average, max, σ and pixel count.
- Set emissivity and reflected temperature for the image or per region.
- **Highlight** paints up to two temperature bands, each in its own color and marked on the scale.
- **Changes** (Image tab): pin a moment, then see what warmed up (red) or cooled down (blue) since.
- **Webcam** (Image tab, macOS and Windows): blend a webcam's picture, or its outlines, with the thermal image. Display only.
- **Alarms** notify, snapshot, record or play a sound. A rule can watch a limit, a range (between or outside) or a rate (rises or falls faster than), and fire every time or only once.
- Charts log the session and show line profiles. Click the chart to place markers A and B for min, average, max and rate between them. **Save PNG…** saves the chart, **Save CSV…** every sample.
- Press `?` for keyboard shortcuts.

<details>
<summary>More Live options</summary>

- The histogram sits beside the color scale.
- Spots are 1 pixel or 3 × 3. Move, resize and rename regions on the image.
- Smoothing, noise reduction, rotation in quarter turns, mirroring: **Image › Image options**. Regions and labels turn with the image; `.DAT` files keep the sensor's orientation.
- Raw sensor values, sensor temperature, frame numbers: gear menu › **Engineering details**.

</details>

### Snapshot, Record and Export

- **Snapshot** saves the frame as a `.DAT` file, then offers **Copy image**, **Save PNG…** and **Show in Finder**.
- **Record** writes to disk until you stop it or space runs low.
- The arrow beside Record sets a time-lapse interval and the folder.
- The tag button beside Snapshot names captures after the job, such as `Kitchen 001.DAT`. Record, time-lapse and alarm captures use the name too.
- **Export…** (`⌘E` / `Ctrl+E`) saves images up to 4K with selectable overlays and live preview, video, radiometric data, and reports.
- Files go to **Pictures › Thermocam**. Change this in the gear menu.

<details>
<summary>Export formats and recording limits</summary>

- Formats: PNG, JPEG, lossless TIFF, lossless WebP (at `1×`, `HD`, `2K`, or `4K`), MP4, animated GIF, 32-bit float °C TIFF, 16-bit centi-Kelvin TIFF, temperature & measurements CSV, NumPy `.npy`, raw `.DAT` frames, and HTML/Markdown reports.
- MP4 uses the bundled [OpenH264](https://github.com/cisco/openh264); no FFmpeg to install.
- Record needs 500 MB free to start. When it stops for space, it keeps every frame.
- Gear menu › **Also save a PNG with every snapshot**.

</details>

### Captures

- One library: **On the camera** (microSD, no MTP drivers) and **On this computer**.
- Opens `.DAT` captures from every DIY-Thermocam camera, with every Live tool.
- Search, sort, and switch between grid and list.
- **Compare with…** shows two captures side by side.
- Select several captures and **Export…** saves pictures, temperatures, TIFFs, a summary table and one report, optionally measured with Live's regions.
- Reports open with a title, site and inspector. Studio remembers them for the next report.
- Edits save by themselves, with **Undo** and **Reset to original**. The original `.DAT` never changes.
- Recordings play back with a chart and trim. **Export…** writes the trimmed part.
- **Delete** asks first. Files on this computer go to the Trash or Recycle Bin.

<details>
<summary>Where edits and videos are kept</summary>

- Edits to a file on this computer sit beside it; edits to card files, in Studio's data folder.
- A video on the card is copied to this computer before it plays.

</details>

### Camera

- Settings apply at once and stay on the camera. A refused setting flips back with its reason.
- **Measuring range**, **Mounted upside down**, and the screen's spot, scale and battery.
- Camera button: **Snapshot in Studio**, **Record in Studio** or **Nothing**.
- **Accuracy › Temperature correction:** measure one or two references of known temperature, such as ice water, and Studio corrects every reading. The correction is kept per camera and measuring range, and captures saved while it is on keep the corrected readings.
- **Use Studio's material on the camera's screen** sends Live's emissivity and reflected temperature to the sensor.
- It is off by default; off restores factory values. Connecting never changes the camera.
- **Firmware updates:** Studio automatically checks GitHub Releases for your connected camera (V1, V2, V3 or V4), downloads and SHA-256-verifies the matching `.hex`, and installs it in one click. You can still flash any local build via **Custom .hex…**; see [Firmware](/docs/firmware/#with-studio-recommended).
- **Diagnostics** shows frame timing, link health and memory, with **Copy for a bug report**.

### Updating Studio

- Studio checks for signed updates automatically when it starts. Turn this off anytime under the gear menu › **Automatic updates**.
- Check manually with the gear menu › **Check for updates…**.
- Updates download in the background and verify their signature before installing. If you are recording or updating camera firmware, Studio waits until you finish before restarting.
- Studio (`1.x`) and camera firmware (`4.0.x` for V3/V4, `2.5.x` for V1/V2) release on separate schedules so each can update independently.
