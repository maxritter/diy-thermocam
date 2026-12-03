DIY-Thermocam Studio 1.0.0 introduces a signed built-in auto-updater and decouples Studio releases (`studio-vX.Y.Z`) from camera firmware versions (V3/V4 Firmware [4.0.2](https://github.com/maxritter/diy-thermocam/releases/tag/v4.0.2), V1/V2 Firmware [2.5.2](https://github.com/maxritter/diy-thermocam/releases/tag/2.5.2)).

## Downloads

| | File |
| --- | --- |
| **Studio for macOS** (Apple silicon and Intel) | `DIY-Thermocam-Studio-macOS.dmg` |
| **Studio for Windows** 10 and 11 | `DIY-Thermocam-Studio-Windows.exe` |
| **Studio for Linux** (x86-64) | `DIY-Thermocam-Studio-Linux.AppImage` or `.deb` |

Camera firmware files are published separately so Studio and camera firmware can update independently:
- **V3 and V4 cameras (Teensy 4.1):** [Firmware 4.0.2](https://github.com/maxritter/diy-thermocam/releases/tag/v4.0.2) (`firmware.hex`)
- **V1 and V2 cameras (Teensy 3.1/3.2 and Teensy 3.6):** [Firmware 2.5.2](https://github.com/maxritter/diy-thermocam/releases/tag/2.5.2) (`Firmware_V1.hex` / `Firmware_V2.hex`)

Install any camera firmware directly from Studio (**Camera › Update firmware…**). On Linux, [allow USB access](https://github.com/maxritter/diy-thermocam/blob/master/docs/manual.md#linux-usb-permissions) first.

## What's new

- **Signed automatic updates:** Studio checks quietly on launch for newer signed releases (configurable via **Settings › Automatic updates**) and adds **Check for updates…** in the Settings menu with download progress, release notes, and safe restart deferral while recording or flashing firmware.
- **Cryptographic update verification:** Every macOS (`.app.tar.gz`), Windows (`.exe`), and Linux (`.AppImage`) update package is verified against Studio's embedded minisign public key before installation.
- **Independent Studio versioning:** Studio now follows its own `1.0.0` release line (`studio-vX.Y.Z`) while remaining compatible with V1/V2 (`2.5.x`) and V3/V4 (`4.0.x`) firmware.

The full list is in the [changelog](https://github.com/maxritter/diy-thermocam/blob/master/CHANGELOG.md). `SHA256SUMS.txt` lists a checksum for every file.
