# Hardware and fabrication

Board, schematic, BOM and enclosure files are in [`hardware/`](https://github.com/maxritter/diy-thermocam/tree/master/hardware), under [CC BY-NC-SA 4.0](https://github.com/maxritter/diy-thermocam/blob/master/hardware/LICENSE).

- Build and change them for non-commercial use.
- Selling boards, kits or cameras needs permission.

## V4 hardware

> **V4 is experimental.** Its board and shell are not yet tested on a real camera. A V3 can run the new firmware and Studio today.

**Already have a V3?** V3 and V4 are functionally identical; V4 only adds the 3D-printed enclosure and a mostly pre-soldered PCB for easier assembly. No hardware upgrade is needed — install [Firmware 4.0](/docs/firmware/) on your V3 to use [Studio](/software/).

![Exploded render of DIY-Thermocam V4: front shell, display, board with modules, battery and back shell](/images/v4/exploded.jpg)

![KiCad render of the V4 board, module side, with the Teensy, Lepton and battery sockets](/images/v4/pcb-modules.png)

## Schematic

[diy-thermocam-v4.0-schematic.pdf](https://github.com/maxritter/diy-thermocam/blob/master/hardware/pcb/fab/diy-thermocam-v4.0-schematic.pdf)

## Teensy 4.1 pin map

| Pin | Function |
| --- | --- |
| `D2` | Capture push button (active high) |
| `D3` | FLIR Lepton VSync interrupt |
| `D5` | Resistive touch screen interrupt |
| `D9` | Touch screen Chip Select (`SPI0`) |
| `D10` | Display Data/Command (`SPI0`) |
| `D11` | `SPI0` MOSI (Display & Touch) |
| `D12` | `SPI0` MISO (Touch) |
| `D13` | `SPI0` SCK (Display & Touch) |
| `D18` | `I2C` SDA (Lepton CCI) |
| `D19` | `I2C` SCL (Lepton CCI) |
| `D21` | TFT LCD Chip Select (`SPI0`) |
| `D22` | LCD backlight enable |
| `D23` | Battery voltage divider ADC |
| `D26` | `SPI1` MOSI (Lepton VoSPI) |
| `D27` | `SPI1` SCK (Lepton VoSPI) |
| `D38` | FLIR Lepton Chip Select (`SPI1`) |
| `D39` | `SPI1` MISO (Lepton VoSPI) |
| `A16` | USB power sense divider ADC |

## PCB V4.0

One compact main board, pre-soldered by the fab. Solder the 2×20 display header (`J1`), then plug in the Teensy 4.1, Lepton Breakout V2.0, display, and LiPo.

- **Size:** 89.4 × 68.4 mm, 1.6 mm FR-4, 2 layers, 1 oz copper, Green mask, LeadFree HASL.
- **Carries:** USB-C, TI `BQ24074` charger, TI `TPS61022` boost, reverse-polarity protection, `XC6206` RTC supply, SMD switches, spring pins for Teensy USB/VBAT/PROG, and the sockets for the Teensy, Lepton Breakout V2.0 and display.

### Ordering the assembled board

1. Open the interactive [parts list](/docs/partlist/) for pre-filled shop links, CSV downloads and every upload file.
2. Upload `diy-thermocam-v4.0-gerbers.zip`, `diy-thermocam-v4.0-bom-bottom.csv` and `diy-thermocam-v4.0-cpl-bottom.csv` from [`hardware/pcb/fab/jlcpcb/`](https://github.com/maxritter/diy-thermocam/tree/master/hardware/pcb/fab/jlcpcb).
3. Follow the full checklist in the [PCB README](https://github.com/maxritter/diy-thermocam/tree/master/hardware/pcb#order-the-board).

At JLCPCB (~€65 / $70 for 2 boards after coupon):
- Upload `diy-thermocam-v4.0-gerbers.zip`, keep **PCB Color:** *Green* and **Surface Finish:** *LeadFree HASL*, and enable **PCB Assembly:** *Economic*, *Bottom Side*, Qty 2.
- Upload `bom-bottom.csv` + `cpl-bottom.csv` and click **Process BOM & CPL**. JLCPCB leaves `P1,P2,P3,P4` (`C5221289`, the 4 pogo pins) unchecked by default due to a ~€0.07/pin manual-placement fee — **tick that checkbox** so all **33 lines / 56 parts** are assembled.
- Solder the single 2×20 display socket `J1` (`Sullins PPTC202LFBN-RC`, DigiKey `S6104-ND`) on the top side before stacking the modules.

<details>
<summary>Other PCB fabs and what each folder holds</summary>

- `hardware/pcb/fab/` also keeps ready-to-upload folders for `seeed/` and `pcbway/` (`diy-thermocam-v4.0-gerbers.zip`, BOM and CPL).
- The JLCPCB Gerber puts the board in a 107.4 × 86.4 mm break-off frame. JLCPCB assembles both sides only on panels of at least 70 × 70 mm.

</details>

## Shell and case

Two enclosures for the same board stack, from one [build123d](https://github.com/gumyr/build123d) model in [`hardware/enclosure/`](https://github.com/maxritter/diy-thermocam/tree/master/hardware/enclosure).

| Printed shell | Laser-cut acrylic case |
| --- | --- |
| ![The printed shell from the back, lens cap open](/images/v4/hero-back.jpg) | ![The laser-cut acrylic case from the front](/images/v4/laser-hero.jpg) |
| ![Every part of the printed build laid out](/images/v4/kit.jpg) | ![Every part of the acrylic build laid out](/images/v4/laser-kit.jpg) |

- **Printed shell:** sliding lens cap, capture button, switch slider, captive 1/4"-20 tripod nut.
- **Acrylic case:** six plates of 3 mm black cast acrylic, plus button and switch keys.
- **Tripod:** the thread is centered on the bottom; USB-C sits 23 mm to its left.
- A tripod plate up to 30 mm wide, centered on the screw, leaves the cable free.

The [build guide](/building-instructions/) shows every step. The [parts list](/docs/partlist/) has the files for each service.

### Printing the shell

Each part comes as STEP, STL and 3MF, plus a print plate for one camera.

| | Print service (recommended) | At home |
| --- | --- | --- |
| Material | MJF PA12, dyed black | PETG |
| Settings | | 0.4 mm nozzle, 0.2 mm layers, 3–4 walls |

- For JLC3DP, unzip `diy-thermocam-v4.0-shell-print-files.zip` and drag all 7 files from `step/` at once.
- **Set Qty = 2 on `battery_spacer`** (every other shell file is Qty 1).
- After uploading, set **MJF (Nylon) → PA12-HP Nylon → Surface Finish: Yes → Dyeing → Dyed Black** and **Thread: No** (skip SLA resin).
- At home, print in the plate file's orientation.
- `back_shell`, `lens_cap` and `battery_cradle` need supports from the build plate only.
- The other parts need no supports.

### Cutting the acrylic case

- Upload `diy-thermocam-v4.0-laser-sheet.svg` at [Formulor](https://www.formulor.de/dateien) (or `DXF` elsewhere).
- Pick **Acrylglas Spezial → Acrylglas GS matt — schwarz, opak, einseitig matt (9H01 SC), 3 mm** and confirm the bare sheet measures 2.8–3.2 mm.
- Formulor auto-selects plate **P2 (384 × 384 mm)** from the 213.1 × 195.6 mm drawing.
- Keep the 8 tiny 0.8 mm button bridges (Formulor shows a non-blocking yellow warning for them).
- Cut only the blue RGB(0, 0, 255) lines at 1:1 with no extra kerf compensation.
- Test one wall tab in a slot on the same material before cutting the set. Dry-fit the six plates without film or electronics. The tabs should slide in by hand.

> **3D-printed parts still required:** Even with laser-cut acrylic outer plates, V4 requires **7 small 3D-printed internal parts** (`battery_cradle`, 2× `battery_spacer`, `tripod_mount`, 2× `display_spacer`, and `sd_chute` — about $7 / €6.50 at JLC3DP in your combined JLC cart, or print at home). Button and power-switch keys are cut directly from the acrylic sheet.

- Unzip `diy-thermocam-v4.0-acrylic-files.zip`. It also holds the laser sheet.
- Upload all 5 files from `step/` and set **Qty = 2** on `battery_spacer` and `display_spacer`.

### Battery floor and lid

Both builds need two bare FR4 boards from JLCPCB (add both to the same cart as the main board):

- `diy-thermocam-v4.0-battery_floor-gerbers.zip` — set **PCB Thickness = 0.6 mm**, default Green mask, no assembly.
- `diy-thermocam-v4.0-battery_lid-gerbers.zip` — set **PCB Thickness = 0.6 mm**, default Green mask, no assembly.

The shell takes ergonomic ideas from the community [3.0b enclosure](https://github.com/helmarw/DIY-Thermocam/tree/master/Enclosure/3.0b) by helmarw.
