DIY-Thermocam Studio 1.3.0 overhauls image and data exports with up-to-4K rendering, selectable overlays, and radiometric thermal formats. Numeric inputs now step live with the keyboard and scroll wheel.

## Downloads

| | File |
| --- | --- |
| **Studio for macOS** (Apple silicon and Intel) | `DIY-Thermocam-Studio-macOS.dmg` |
| **Studio for Windows** 10 and 11 | `DIY-Thermocam-Studio-Windows.exe` |
| **Studio for Linux** (x86-64) | `DIY-Thermocam-Studio-Linux.AppImage` or `.deb` |

Already running **Studio 1.0.0+**? Studio offers this update automatically via **Settings › Check for updates…**.

## What's new

- **High-resolution exports with selectable overlays:** Export at `1×`, `HD`, `2K`, or `4K` with aspect-matched layouts (no letterboxing), bundled Geist typography, and a live preview. Toggle individual regions (`As on screen` or full `Min / Avg / Max`), hot and cold points, center reading, temperature grid, color scale with 48-bin histogram, info bar, and Dark or Light canvas.
- **More visual and radiometric formats:** Save images as **PNG**, **JPEG** (adjustable quality), **lossless TIFF**, or **lossless WebP**. Export thermal data as **32-bit float TIFF** (°C per pixel), **16-bit centi-Kelvin TIFF** with JSON metadata, **temperature CSV**, **measurements CSV**, **NumPy `.npy`**, raw **`.DAT`**, or **HTML / Markdown reports**.
- **Live-stepping numeric inputs:** Press `↑`/`↓` (`Shift` for 10×), scroll while focused, or click hover steppers on Color scale `From`/`To`, highlight bands, emissivity, reflected temperature, and alarm limits. The thermal image updates live as you adjust.

The full list is in the [changelog](https://github.com/maxritter/diy-thermocam/blob/master/CHANGELOG.md). `SHA256SUMS.txt` lists a checksum for every file.
