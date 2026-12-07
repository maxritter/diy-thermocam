DIY-Thermocam Studio 1.2.2 stops Studio from reconnecting and pulling the camera out of its on-device menu after you exit USB PC mode on the touchscreen.

## Downloads

| | File |
| --- | --- |
| **Studio for macOS** (Apple silicon and Intel) | `DIY-Thermocam-Studio-macOS.dmg` |
| **Studio for Windows** 10 and 11 | `DIY-Thermocam-Studio-Windows.exe` |
| **Studio for Linux** (x86-64) | `DIY-Thermocam-Studio-Linux.AppImage` or `.deb` |

Already running **Studio 1.0.0+**? Studio offers this update automatically via **Settings › Check for updates…**.

## What's new

- **Standalone mode respected on camera exit:** When you hold the camera touchscreen to leave USB PC mode (`EVT_SESSION_EXIT`), Studio now closes the serial port cleanly and stays disconnected instead of auto-reconnecting 6 seconds later and pulling the camera out of its menu. Click **Reconnect** in the notification (or replug USB) whenever you want Studio back.
- **No spurious unplug banner during firmware updates:** Rebooting the camera into HalfKay update mode no longer flashes a "Thermocam unplugged" toast.

The full list is in the [changelog](https://github.com/maxritter/diy-thermocam/blob/master/CHANGELOG.md). `SHA256SUMS.txt` lists a checksum for every file.
