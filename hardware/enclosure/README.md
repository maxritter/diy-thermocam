# DIY-Thermocam V4.0 Enclosures

![DIY-Thermocam V4.0 in the 3D-printed shell](renders/v4.0-3d-hero-front.jpg)

> **V4 is experimental and not yet tested.** No camera has been built in these enclosures yet.

Two enclosures for the V4.0 board share one parametric CAD model: a **3D-printed shell** and a **laser-cut acrylic case**. Both hold the same board stack and use the same fasteners. You need a PH1 Phillips screwdriver, a 2 mm flat screwdriver, fine tweezers, and a 3/16" (4.76 mm) or 5 mm nut driver at most 7.5 mm across. No threadlocker is needed.

| 3D-printed shell | Laser-cut acrylic |
| --- | --- |
| ![3D-printed shell, back with the lens cap open](renders/v4.0-3d-hero-back.jpg) | ![Laser-cut acrylic case](renders/v4.0-laser-hero.jpg) |
| Order MJF PA12 from a print service, or print at home | Order 3 mm black cast acrylic from a laser-cutting service, plus a few small printed parts |
| Sliding lens cap, capture button, switch slider, captive tripod nut | Six interlocking plates; button and switch keys cut from the same sheet |

The 1/4"-20 tripod thread sits in the middle of the bottom face, 23 mm right of the USB-C port. A tripod plate up to 30 mm wide, centred on the screw, leaves the cable free; wider quick-release plates cover the port while attached.

![Section through the 3D-printed shell at the Lepton](renders/v4.0-3d-section.jpg)

## Make the 3D-printed shell

Files are in [`exports/3d-printed/`](exports/3d-printed/): one STEP, STL and 3MF per part, plus [`diy-thermocam-v4.0-print-plate.3mf`](exports/3d-printed/diy-thermocam-v4.0-print-plate.3mf) with every part at the quantity one camera needs.

- **Print service (recommended):** order **MJF PA12, dyed black**. Unzip [`diy-thermocam-v4.0-shell-print-files.zip`](exports/3d-printed/diy-thermocam-v4.0-shell-print-files.zip) and upload every file in its `step/` folder at the quantity its `ORDER.txt` lists (two battery spacers, one of everything else): one part per file, as JLC3DP and most services want. Every wall is at least 1.0 mm thick and every raised or engraved detail at least 0.8 mm. Those are JLC3DP's MJF minimums for small parts; on larger parts it recommends 1.5–2 mm, so its upload check may flag the 1.0–1.2 mm walls of the shells and the battery cradle as a risk.
- **At home:** PETG, 0.4 mm nozzle, 0.2 mm layers, 3–4 walls; the plate file fits a 220 × 220 mm bed. In the orientation of the plate file, `back_shell`, `lens_cap` and `battery_cradle` need supports touching the build plate only: the back shell's lens-cap track is a 28 × 58 mm bridge, and most of the lens cap's and the cradle's undersides start above the plate. The other parts print without supports. `lens_cap`, `capture_button` and `slide_switch_cap` look good in orange.

| Part | Qty | Part | Qty |
| --- | :-: | --- | :-: |
| `front_shell` | 1 | `capture_button` | 1 |
| `back_shell` | 1 | `slide_switch_cap` | 1 |
| `lens_cap` | 1 | `battery_cradle` | 1 |
| `battery_spacer` | 2 | | |

The two battery spacers hold the 34 mm wide Adafruit 258 LiPo in the middle of the cradle; a 50 × 60 mm cell fills the cradle without them. The battery lead must reach about 45 mm from the cell to J4; check that when the battery arrives. The battery floor and lid are FR4 boards; see [Order the battery floor and lid](#order-the-battery-floor-and-lid).

![Everything for the 3D-printed build](renders/v4.0-3d-kit.jpg)

## Make the laser-cut case

![The acrylic parts as they come off the sheet](renders/v4.0-laser-sheet.jpg)

Upload [`diy-thermocam-v4.0-laser-sheet.svg`](exports/laser-cut/diy-thermocam-v4.0-laser-sheet.svg) (or the [`.dxf`](exports/laser-cut/diy-thermocam-v4.0-laser-sheet.dxf)) and order **3 mm black matte cast acrylic (GS)** — at Formulor: **Acrylglas Spezial → Acrylglas GS matt — schwarz, opak, einseitig matt (9H01 SC), 3 mm, Platte P2 (384 × 384 mm)**. The parts span 213.1 × 195.6 mm. Cut the blue RGB(0, 0, 255) lines at 1:1 with no extra kerf compensation.

**Check the fit before cutting a full set.** Ask for 2.8–3.2 mm measured without film. [Nominal 3 mm cast acrylic can measure 2.3–3.7 mm](https://www.formulor.de/en/knowledge/acrylic-thickness-tolerance). The slot paths measure 3.20 × 12.00 mm and the tabs span 12.00 mm. At [Formulor’s typical 0.30–0.40 mm kerf](https://www.formulor.de/en/knowledge/kerf-allowance), the slots finish 3.50–3.60 mm wide. Test one joint on the same stock. A bare tab should slide in by hand. Dry-fit all six plates before installing electronics. Never pull a tight joint together with screws.

The sheet holds a spare of each key on 0.8 mm bridges; cut them free with a craft knife.

The acrylic case also needs these printed parts. Print them at home from [`diy-thermocam-v4.0-laser-print-plate.3mf`](exports/laser-cut/diy-thermocam-v4.0-laser-print-plate.3mf) with the shell's settings above; the cradle needs supports here too. Or order them from a print service: unzip [`diy-thermocam-v4.0-acrylic-files.zip`](exports/laser-cut/diy-thermocam-v4.0-acrylic-files.zip), which also holds the laser sheet, and upload every file in its `step/` folder:

| Part | Qty | What it does |
| --- | :-: | --- |
| `battery_cradle` | 1 | Holds the LiPo (same file as the shell) |
| `battery_spacer` | 2 | Hold the 34 mm LiPo in the middle of the cradle (same file as the shell) |
| `tripod_mount` | 1 | Holds the 1/4"-20 nut in the bottom plate |
| `display_spacer` | 2 | Clamp the display between the board stack and the front plate |
| `sd_chute` | 1 | Guides the microSD card from the top plate into the Teensy |

It also needs the FR4 battery floor and lid below.

![Everything for the acrylic build](renders/v4.0-laser-kit.jpg)

## Order the battery floor and lid

Both builds hold the LiPo between two thin 0.6 mm FR4 boards: a floor that rests in the printed cradle and a lid on top. At that thickness a printed plate would be thinner than a print service accepts. Order them from a PCB maker as bare boards with no copper, default green solder mask and 0.6 mm thickness. The boards have no holes, so the Gerber zips have no drill file. The usual minimum order of five covers five cameras.

| Board | Upload | Thickness |
| --- | --- | :-: |
| Floor | [`diy-thermocam-v4.0-battery_floor-gerbers.zip`](exports/fr4/diy-thermocam-v4.0-battery_floor-gerbers.zip) | 0.6 mm |
| Lid | [`diy-thermocam-v4.0-battery_lid-gerbers.zip`](exports/fr4/diy-thermocam-v4.0-battery_lid-gerbers.zip) | 0.6 mm |

[`exports/fr4/`](exports/fr4/) also has a DXF and a STEP of each board, for shops that cut FR4 sheet.

## Buy the hardware

All metric standoffs and screws are available in one order from **[TME](https://www.tme.eu/)** (~€13 EU / ~$15 US, plus ~€6–8 EU DHL or $14.90 US DHL Air with tariffs included — 10-packs of brass standoffs and ~€1–2 DIN screw packs). Already have the screws locally? All three standoffs are also sold singly as Würth Elektronik parts at **[DigiKey](https://www.digikey.com/)** and **[Mouser](https://www.mouser.com/)**, and the small-quantity nylon washers and 1/4"-20 tripod nut live in the DigiKey electronics CSV. No threadlocker is needed.

| Qty | Part | Standard | Order SKU | Used in |
| :-: | --- | --- | --- | --- |
| 4 | Hex standoff M2.5 × 20, F-F, brass, SW 5 | – | [TME `TFF-M2.5X20/DR112`](https://www.tme.eu/de/en/details/tff-m2.5x20_dr112/metal-spacers/dremec/112x20/) / [DigiKey `970200154`](https://www.digikey.com/en/products/detail/w%C3%BCrth-elektronik/970200154/9488578) | both |
| 4 | Hex standoff M2.5 × 11, M-F, brass, SW 5 (6 mm stud) | – | [TME `TFM-M2.5X11/DR212`](https://www.tme.eu/de/en/details/tfm-m2.5x11_dr212/metal-spacers/dremec/212x11/) / [Mouser `971110154`](https://www.mouser.com/c/?q=971110154) | both |
| 4 | Countersunk screw M2.5 × 6, Phillips PH1 | ISO 7046 / DIN 965 | [TME `M2.5X6/D965B`](https://www.tme.eu/de/en/details/m2.5x6_d965b/bolts/kraftberg/) (black) / [Bolt Depot `6853`](https://boltdepot.com/Product-Details?product=6853) (US, A2) | shell, back |
| 4 | Countersunk screw M2.5 × 12, Phillips PH1 | ISO 7046 / DIN 965 | [TME `M2.5X12/D965B`](https://www.tme.eu/de/en/details/m2.5x12_d965b/bolts/kraftberg/) (black) / [Bolt Depot `6856`](https://boltdepot.com/Product-Details?product=6856) (US, A2) | shell, front |
| 4 | Pan head screw M2.5 × 8, Phillips PH1 | ISO 7045 / DIN 7985 | [TME `M2.5X8/D7985-A2`](https://www.tme.eu/de/en/details/m2.5x8_d7985-a2/bolts/kraftberg/) / [Bolt Depot `6821`](https://boltdepot.com/Product-Details?product=6821) (US, A2) | acrylic, back |
| 4 | Pan head screw M2.5 × 14, Phillips PH1 | ISO 7045 / DIN 7985 | [TME `M2.5X14/D7985`](https://www.tme.eu/de/en/details/m2.5x14_d7985/bolts/kraftberg/) / [Bolt Depot `6824`](https://boltdepot.com/Product-Details?product=6824) (US, A2) | acrylic, front |
| 4 | Hex standoff M2 × 12, F-F, brass, SW 4 | – | [TME `TFF-M2X12/DR111`](https://www.tme.eu/de/en/details/tff-m2x12_dr111/metal-spacers/dremec/111x12/) / [DigiKey `970120244`](https://www.digikey.com/en/products/detail/w%C3%BCrth-elektronik/970120244/9488556) | both (Lepton) |
| 8 | Cheese head screw M2 × 5, slotted, A2 (`D = 3.8 mm`, `K = 1.3 mm`) | ISO 1207 / DIN 84A | [TME `B2X5/BN650`](https://www.tme.eu/de/en/details/b2x5_bn650/bolts/bossard/1243799/) | both (Lepton) |
| 4 (+12) | Washer M2.5, nylon, 2.7/6.0 × 0.5 mm | DIN 125 | [DigiKey `MFW020A`](https://www.digikey.com/en/products/detail/essentra-components/MFW020A/4105388) / [TME `B2.5/BN1074`](https://www.tme.eu/de/en/details/b2.5_bn1074/washers/bossard/3139487/) | both (+12 for acrylic) |
| 20 | Washer M2, insulating, 2.2/5.0 × 0.3 mm | DIN 125 | [DigiKey `MFW010A`](https://www.digikey.com/en/products/detail/essentra-components/MFW010A/4105387) (nylon) / [TME `B2/BN1076`](https://www.tme.eu/de/en/details/b2_bn1076/washers/bossard/1405020/) (pressboard) | both (16 used + 4 spares; snip 0.6 mm flat on 6 Breakout washers) |
| 1 | Hex nut 1/4"-20 UNC, 7/16" (11.1 mm) AF × 5.56 mm, stainless | ASME B18.2.2 | [DigiKey `HNSS 025 20`](https://www.digikey.com/en/products/detail/bfirst-industrial/HNSS-025-20/2619052) (min. 10 = $1.16) | both (tripod) |

The M2.5 nylon washers keep the rear standoffs off the button pads on the board back. The M2 nylon washers insulate the M2 hardware on both PCB sides and set the 12.9 mm spacing for the Breakout V2.0 (`250-0577-00`) and its header (`PPPC102LJBN-RC`). No threadlocker is needed. See the [main parts list](../bom/README.md) for electronics.

## Build the 3D-printed shell

The board and battery steps are the same for the acrylic case. Orange marks the parts you add in each step.

| | |
| --- | --- |
| ![Step 1](renders/assembly-3d-01-lepton-screws.png) | ![Step 2](renders/assembly-3d-02-lepton.png) |
| **1. Lepton standoffs.** From the display side, fasten the four M2 × 12 brass standoffs (`TFF-M2X12/DR111`) with M2 × 5 DIN 84A cheese-head screws (`B2X5/BN650`). Put one 0.3 mm M2 nylon washer (`MFW010A`) under each screw head and one on the board back. | **2. Lepton.** Turn the board over and place two 0.3 mm M2 nylon washers (`MFW010A`) on each M2 × 12 standoff (12.9 mm spacing; snip a 0.6 mm flat off the 6 washers facing Teensy, J5 and J7 so they seat flat). Confirm Breakout V2.0 says Rev R200, snap in the Lepton, push on `PPPC102LJBN-RC`, lower into `J2`, and fasten with the four `B2X5/BN650` screws before fitting Teensy. |
| ![Step 3](renders/assembly-3d-03-teensy.png) | ![Step 4](renders/assembly-3d-04-rear-standoffs.png) |
| **3. Teensy.** Push the Teensy 4.1 into its two back-side sockets beside the breakout, USB end toward the bottom edge. | **4. Rear standoffs.** Seat the four 20 mm standoffs in the back shell and fasten from outside with M2.5 × 6 countersunk screws. Hold each with the 5 mm nut driver (max 7.5 mm socket width). |
| ![Step 5](renders/assembly-3d-05-back-shell-parts.png) | ![Step 6](renders/assembly-3d-06-board.png) |
| **5. Tripod nut and slider.** With the shell open side up, drop the 1/4"-20 nut into its pocket and push it home past the two ribs with a screwdriver; they hold it in line with the tripod hole. Drop the switch slider into its slot. | **6. Battery and board.** Plug the LiPo into J4 on the back of the board and lay its wires round the right board edge, level with J4; J4 is out of reach once the board is in. Put a nylon M2.5 washer on each standoff and lower the board onto them, holding the LiPo above it. Line the slider up with the slide switch so the switch drops into its fork. |
| ![Step 7](renders/assembly-3d-07-capture-button.png) | ![Step 8](renders/assembly-3d-08-mid-standoffs.png) |
| **7. Capture button.** Drop the capture button into its slot in the top wall, flange inside, so the flange slides down past the board edge. Press it: you should feel the switch click. | **8. Middle standoffs.** Screw the four 11 mm standoffs through the board into the standoffs below with the 5 mm nut driver. |
| ![Step 9](renders/assembly-3d-09-cradle.png) | ![Step 10](renders/assembly-3d-10-battery.png) |
| **9. Cradle and floor.** Lower the cradle over the four 11 mm standoffs until its feet stand on the board, with the wire gap in its right wall. Drop the 0.6 mm FR4 floor into the cradle; it rests on the ledge at the bottom. | **10. Battery.** Lay a battery spacer against each long wall of the cradle. Press the LiPo down between them so its wires come out at the corner nearest the gap in the right wall, and lead them straight out through the gap. Fold the spare lead flat on the board beside the cradle. Lay the 0.6 mm FR4 lid on the cradle so its four rounded tabs sit against the standoffs. A 50 × 60 mm cell goes in without the spacers. |
| ![Step 11](renders/assembly-3d-11-display.png) | ![Step 12](renders/assembly-3d-12-front-shell.png) |
| **11. Display.** Press the display onto its 2 × 20 header. It rests on the 11 mm standoffs. | **12. Front shell.** Fit the front shell. Its four bosses press the display onto the standoffs; tighten the M2.5 × 12 countersunk screws (`M2.5X12/D965B`) until snug. |
| ![Step 13](renders/assembly-3d-13-lens-cap.png) | |
| **13. Lens cap.** Slide the cap into its track from the top. It clicks at the open and closed positions. | |

The microSD card goes in last, through the slot in the top edge: push it in with fine tweezers until it stops, with its end about 9 mm inside the shell. The Teensy's socket holds the card by friction and doesn't click; pull it out the same way. Take the card out before you lift the board out of the shell.

![The 3D-printed shell, exploded](renders/v4.0-3d-exploded.jpg)

## Build the laser-cut case

| | |
| --- | --- |
| ![Step 1](renders/assembly-laser-1-back-plate.png) | ![Step 2](renders/assembly-laser-2-tripod.png) |
| **1. Back plate.** Screw the four 20 mm standoffs to the back plate with the M2.5 × 8 pan head screws, a nylon washer under each head, holding each standoff with a 5 mm nut driver. | **2. Bottom plate and tripod mount.** Slot the bottom plate into the back plate. Slide the 1/4"-20 nut into the tripod mount from its back face until it stops; two ribs hold it there. Set the mount into the hole in the bottom plate, which then keeps the nut in. |
| ![Step 3](renders/assembly-laser-3-stack.png) | ![Step 4](renders/assembly-laser-4-top.png) |
| **3. Board stack.** Follow shell steps 1–3, 6 and 8–11 (the acrylic case has no slider; its switch key goes in at step 5). The board slides down past the tripod mount's fin, which then holds the mount in place. | **4. Top plate.** From the inside, push the button key into the small slot in the top plate. Hold it there and slot the top plate straight down into the back plate. Press the key: you should feel the switch click. |
| ![Step 5](renders/assembly-laser-5-sides.png) | ![Step 6](renders/assembly-laser-6-front-plate.png) |
| **5. Side plates.** Push the switch key into the right plate's slot from inside. Drop the right plate onto the back plate with the fork over the slide switch, then slot in the left plate. | **6. Front plate.** Lay the two spacer bars on the display's mounting holes, fit the front plate, and tighten the M2.5 × 14 pan head screws with nylon washers. |
| ![Step 7](renders/assembly-laser-7-sd-chute.png) | |
| **7. microSD chute.** Push the chute into the slot in the top plate until it clicks. Insert the card through it with fine tweezers until it stops, about 11 mm below the chute's opening; the socket doesn't click. | |

![The laser-cut case, exploded](renders/v4.0-laser-exploded.jpg)

## Change the design

The CAD lives in [`cad/`](cad/) as a Python [build123d](https://github.com/gumyr/build123d) package. Positions come from the KiCad board, [`../pcb/diy-thermocam-v4.0.kicad_pcb`](../pcb/diy-thermocam-v4.0.kicad_pcb); the parts inside the camera are modelled from their datasheets in [`cad/src/thermocam_case/keepout.py`](cad/src/thermocam_case/keepout.py).

```bash
cd hardware/enclosure/cad
uv sync --extra dev --python 3.12
uv run pytest                  # clearances to every part, button and switch travel, screw engagement, Lepton field of view, print minimums
uv run thermocam-case-export   # rebuild exports/ (STEP, STL, 3MF, SVG, DXF, FR4 Gerbers)
uv run thermocam-case-render   # rebuild renders/ with Blender and the KiCad 3D board
```

The export and the renders need KiCad 10; rendering also needs [Blender](https://www.blender.org/) 4.2 or newer (`brew install --cask blender`). [`cad/blender/render_scene.py`](cad/blender/render_scene.py) defines every photo and build step.
