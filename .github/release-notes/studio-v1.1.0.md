DIY-Thermocam Studio 1.1.0 adds automatic camera firmware detection and one-click verified GitHub flashing for V1, V2, V3, and V4 cameras — plus a Teensy 4.1 macOS HalfKay flash reliability fix tested on live hardware.

## Downloads

| | File |
| --- | --- |
| **Studio for macOS** (Apple silicon and Intel) | `DIY-Thermocam-Studio-macOS.dmg` |
| **Studio for Windows** 10 and 11 | `DIY-Thermocam-Studio-Windows.exe` |
| **Studio for Linux** (x86-64) | `DIY-Thermocam-Studio-Linux.AppImage` or `.deb` |

Already running **Studio 1.0.0**? Studio will offer this update automatically via its built-in signed updater (**Settings › Check for updates…**).

## What's new

- **Automatic camera firmware updates (V1, V2, V3 & V4):** When your camera connects over USB, Studio detects its hardware generation (`V1`, `V2`, `V3`, or `V4`), checks GitHub Releases for newer firmware (`2.x.y` for V1/V2, `4.x.y` for V3/V4), downloads the matching `.hex`, verifies its `SHA256SUMS.txt` checksum and Teensy board signature, and flashes it in one click — no manual GitHub downloads needed.
- **Custom `.hex` flashing preserved:** Developers and blank-Teensy builds can still flash any local `.hex` file anytime via **Camera › Custom .hex…** or directly from the update dialog.
- **Real camera model display:** The Camera page now shows the connected hardware generation (`Thermocam V1`, `V2`, `V3`, or `V4`).
- **Teensy 4.1 macOS HalfKay reliability fix:** Extended the initial FlexSPI NOR flash-erase retry window to blocks `0–4` (matching PJRC `teensy_loader_cli`), fixing transient `kUSBHostReturnPipeStalled` (`0xE0005000`) HID errors during V3/V4 flashing.

The full list is in the [changelog](https://github.com/maxritter/diy-thermocam/blob/master/CHANGELOG.md). `SHA256SUMS.txt` lists a checksum for every file.
