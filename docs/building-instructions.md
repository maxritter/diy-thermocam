# Build guide

The main board arrives pre-soldered except for one 2×20 display header — or optionally 100% solder-free. Plug the modules into their sockets, stack the shell with a PH1 screwdriver, a 5 mm nut driver and tweezers, and flash the firmware over USB-C in Studio. In each picture, the parts you add are orange.

> **V4 is experimental.** Its board and shell are not yet tested on a real camera. A V3 can run the new firmware and Studio today.

## What you need

| Part | Where |
| --- | --- |
| V4 main board, assembled *Gerbers, BOM and placement files in hardware/pcb/fab/jlcpcb* | JLCPCB |
| Shell, 8 printed parts *MJF PA12 dyed black (or a laser-cut 3 mm black matte acrylic case plus 7 small printed parts)* | Your printer or JLC3DP; acrylic from Formulor (EU) or Ponoko (worldwide) |
| Battery floor and lid *2 bare FR4 boards, both 0.6 mm; Gerbers in hardware/enclosure/exports/fr4* | JLCPCB |
| Teensy 4.1 with headers | DigiKey |
| FLIR Lepton 3.5 *500-0771-01, radiometric, 57°. Or the 3.1R for 95°* | DigiKey or Mouser |
| FLIR Lepton Breakout Board V2.0 + right-angle 2×10 female header *Teledyne FLIR 250-0577-00 (Rev R200) and Sullins PPPC102LJBN-RC (3.15 mm tails)* | DigiKey (or Mouser for the breakout) |
| 3.2" touch display *ER-TFTM032-3: 4-wire SPI, 5 V, resistive touch, pin header* | BuyDisplay |
| LiPo battery *Max 5.0 × 50.5 × 62 mm (5.45 mm swollen), 3.7 V, built-in PCM, ≥ 500 mA charge, JST-PH 2.0 mm plug, ≥ 50 mm lead. Reference: Adafruit 258 / PKCELL LP503562 (1200 mAh); or EREMIT 503450 (1000 mAh); or ampul.eu 505060 (2000 mAh, bare wires — add JST-PH plug)* | Adafruit, Eckstein, Gotron, EREMIT or ampul.eu |
| Standoffs & screws *M2.5×20 (`EJLD-U3-M2.5-L20`), M2.5×11 (`EJLJ-U-M2.5-L11-4`), M2×12 (`EJLD-U3-M2-L12`), M2×5 (`EDLU-S1-S-M2-L5`), M2.5 screws (`EDLW-S1-M2.5-L6`/`L12` shell or `EDLU-S1-M-M2.5-L8`/`L14` acrylic)* | JLCMC (combined JLC cart) |
| Nylon washers, 1/4"-20 hex nut, USB-C cable, microSD card *Essentra `MFW020A` + `20× MFW010A` nylon washers & `HNSS 025 20` tripod nut at DigiKey; any 16–32 GB Class 10 microSDHC card* | DigiKey, any shop |
| Tools *PH1 screwdriver, 3/16" (4.76 mm) or 5 mm nut driver (≤ 7.5 mm OD), fine tweezers, flush cutters. Add a soldering iron for J1 unless ordered solder-free.* | Any hardware store |

[Open the parts list](https://www.diy-thermocam.net/docs/partlist/) for prices, links and the files each fab needs.

## 1. Lepton standoffs

- From the display side, fasten the four M2 × 12 brass standoffs (`EJLD-U3-M2-L12`) with four M2 × 5 small pan screws (`EDLU-S1-S-M2-L5`).
- Put one 0.3 mm nylon M2 washer (`MFW010A`) under each screw head and one between the board back and each standoff.

![Line drawing: four M2 × 5 screws with nylon washers in orange, fastening the Lepton standoffs from the display side](../website/public/images/v4/steps/shell-01.jpg)

## 2. Lepton

- Turn the board over. Place two 0.3 mm nylon M2 washers (`MFW010A`) on top of each M2 × 12 standoff (= 12.9 mm total spacing, so the right-angle header clears `J2` across tolerances).
- Before stacking them, snip a 0.6 mm flat off the 6 washers facing Teensy and jumpers `J5`/`J7`. That keeps them flat on the Breakout PCB.
- Check the FLIR Breakout Board V2.0 label: it should be **Rev R200** (older Rev R120 boards had D1 reversed and cannot power up from `J2` pin 2).
- Snap the Lepton into the FLIR Breakout Board V2.0.
- Push the right-angle 2 × 10 female header (`PPPC102LJBN-RC`) firmly onto the breakout's header, legs pointing toward the main board (same side as the jumpers).
- Lower the breakout onto the standoffs, guiding the adapter's legs into `J2`. Press beside the header, never on the Lepton.
- Fasten the breakout with the remaining four M2 × 5 small pan screws (`EDLU-S1-S-M2-L5`) until snug — no threadlocker needed.
- Fit the breakout before the Teensy so you have easy access to the two right-hand screws.

![Line drawing: the Lepton on its Breakout Board V2.0 with right-angle header, standoffs and M2 screws in orange](../website/public/images/v4/steps/shell-02.jpg)

## 3. Teensy

- Push the Teensy into its two back-side sockets, USB end toward the bottom edge.
- Leave its five inner pads empty: spring pins press on them.
- Pins soldered there? Cut them flush first. Never force the Teensy.

![Line drawing: the Teensy 4.1 in orange above its two sockets on the back of the board](../website/public/images/v4/steps/shell-03.jpg)

## 4. Rear standoffs

- Stand the four 20 mm standoffs in their seats in the back shell.
- Screw them on from outside with M2.5 × 6 countersunk screws.
- Hold each with the 5 mm nut driver.

![Line drawing: four 20 mm standoffs and four M2.5 × 6 screws in orange on the back shell](../website/public/images/v4/steps/shell-04.jpg)

## 5. Tripod nut and slider

- Push the 1/4"-20 nut into its pocket, past the two ribs, with a screwdriver.
- Drop the switch slider into its slot.

![Line drawing: the tripod nut and switch slider in orange going into the back shell](../website/public/images/v4/steps/shell-05.jpg)

## 6. Battery and board

- Match the LiPo's + and − to the marking at J4, then plug it in.
- Lay its wires round the right board edge, level with J4. You can't reach J4 later.
- Put a nylon M2.5 washer on each standoff to protect the button pads.
- Lower the board onto them, holding the LiPo above.
- The slide switch must drop into the slider's fork.

![Line drawing: the LiPo, four nylon washers and the board with its modules in orange above the standoffs](../website/public/images/v4/steps/shell-06.jpg)

## 7. Capture button

- Drop the button into the top-wall slot, flange inside, past the board edge.
- Press it: the switch should click.

![Line drawing: the capture button in orange going into the top wall beside the board](../website/public/images/v4/steps/shell-07.jpg)

## 8. Middle standoffs

- Screw four 11 mm standoffs through the board into those below, with the 5 mm nut driver.

![Line drawing: four 11 mm standoffs in orange going into the board](../website/public/images/v4/steps/shell-08.jpg)

## 9. Cradle and floor

- Lower the cradle over the 11 mm standoffs onto the board, wire gap to the right.
- Drop the 0.6 mm FR4 floor onto its bottom ledge.

![Line drawing: the battery cradle and its FR4 floor in orange above the board](../website/public/images/v4/steps/shell-09.jpg)

## 10. Battery

- Put a spacer against each long cradle wall.
- Press the LiPo in between, wires at the corner nearest the gap, then out through it.
- Fold the spare lead flat beside the cradle.
- Lay the 0.6 mm FR4 lid on top, rounded tabs against the standoffs.
- A 50 × 60 mm cell needs no spacers.

![Line drawing: the two battery spacers, the LiPo and the FR4 lid in orange above the cradle](../website/public/images/v4/steps/shell-10.jpg)

## 11. Display

- Press the display onto its 2 × 20 header. It rests on the 11 mm standoffs.

![Line drawing: the 3.2-inch display in orange above the stack](../website/public/images/v4/steps/shell-11.jpg)

## 12. Front shell

- Fit the front shell over the display.
- Tighten the four M2.5 × 12 countersunk screws (`EDLW-S1-M2.5-L12`) with the PH1 screwdriver until snug.

![Line drawing: the front shell and four M2.5 × 14 screws in orange](../website/public/images/v4/steps/shell-12.jpg)

## 13. Lens cap

- Slide the cap into its track from the top. It clicks open and closed.

![Line drawing: the lens cap in orange sliding into its track on the back](../website/public/images/v4/steps/shell-13.jpg)

## 14. microSD card

- With tweezers, push the card into the top slot, contacts toward the Teensy.
- It stops about 9 mm inside (11 mm in the acrylic case). No click.
- Pull it out the same way.
- Remove the card before lifting the board out, or it catches.

## 15. Firmware

- Connect USB-C to a port or powered hub rated **1.5 A or more** (the camera's USB input limit is 1.3 A nominal, up to 1.45 A worst case; a 500 mA hub port can cut out) and switch the camera on.
- In [Studio](https://www.diy-thermocam.net/software/#download), open **Camera › Update firmware…**.
- Choose the file from the [latest release](https://github.com/maxritter/diy-thermocam/releases/latest). Studio restarts the camera.

<!-- studio-download -->

## Acrylic case

The same board stack between six black acrylic plates.

- Also needs 7 printed parts: cradle, 2 battery spacers, tripod mount, 2 display spacer bars, microSD chute.
- Uses the same two FR4 battery boards.
- Pan head screws with nylon washers replace the countersunk screws.

![Render of the laser-cut black acrylic case](../website/public/images/v4/laser-hero.jpg)

### 1. Back plate

- Screw the four 20 mm standoffs on with M2.5 × 8 pan head screws.
- Nylon washer under each head. Hold each standoff with the 5 mm nut driver.

![Line drawing: the back plate with four 20 mm standoffs, pan head screws and nylon washers in orange](../website/public/images/v4/steps/acrylic-01.jpg)

### 2. Bottom plate and tripod mount

- Slot the bottom plate into the back plate.
- Slide the 1/4"-20 nut into the tripod mount's back face until it stops.
- Set the mount into the bottom plate's hole.

![Line drawing: the bottom plate, the tripod mount and the nut in orange, with a close-up of the nut in the mount](../website/public/images/v4/steps/acrylic-02.jpg)

### 3. Board stack

- Follow shell steps 1–3, 6 and 8–11, without the slider.
- Slide the board down past the tripod mount's fin.

![Line drawing: the board, battery and display stack in orange on the back plate](../website/public/images/v4/steps/acrylic-03.jpg)

### 4. Top plate

- From inside, push the button key into the top plate's small slot.
- Hold it and slot the top plate straight down.
- Press the key: the switch should click.

![Line drawing: the button key and the top plate in orange going into the back plate](../website/public/images/v4/steps/acrylic-04.jpg)

### 5. Side plates

- From inside, push the switch key into the right plate's slot.
- Slot the right plate down, the key's fork over the slide switch.
- Slot in the left plate.

![Line drawing: the switch key and the left and right plates in orange slotting into the back plate](../website/public/images/v4/steps/acrylic-05.jpg)

### 6. Front plate

- Lay the two spacer bars on the display's mounting holes.
- Fit the front plate with M2.5 × 14 pan head screws and nylon washers.

![Line drawing: two spacer bars, the front plate, four M2.5 × 14 screws and washers in orange](../website/public/images/v4/steps/acrylic-06.jpg)

### 7. microSD chute

- Push the chute into the top plate's slot until it clicks.
- Insert the card through it with tweezers until it stops.

![Line drawing: the microSD chute in orange going into the top plate](../website/public/images/v4/steps/acrylic-07.jpg)

Then install the firmware as in step 15.
