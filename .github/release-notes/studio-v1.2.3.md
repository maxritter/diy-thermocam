DIY-Thermocam Studio 1.2.3 fixes first-connect timeouts when plugging in a camera on Windows or while the camera is still starting up.

## Downloads

| | File |
| --- | --- |
| **Studio for macOS** (Apple silicon and Intel) | `DIY-Thermocam-Studio-macOS.dmg` |
| **Studio for Windows** 10 and 11 | `DIY-Thermocam-Studio-Windows.exe` |
| **Studio for Linux** (x86-64) | `DIY-Thermocam-Studio-Linux.AppImage` or `.deb` |

Already running **Studio 1.0.0+**? Studio offers this update automatically via **Settings › Check for updates…**.

## What's new

- **First-time USB connection on Windows:** Studio sets DTR on open and waits briefly for Windows USB serial setup. On a handshake timeout, it retries and reopens the port instead of failing with `timeout waiting for response to seq 1`.
- **Handles booting or busy cameras:** Cameras finishing startup calibration, waking the screen, or clearing leftover bytes now connect on the first plug-in without a power cycle.

The full list is in the [changelog](https://github.com/maxritter/diy-thermocam/blob/master/CHANGELOG.md). `SHA256SUMS.txt` lists a checksum for every file.
