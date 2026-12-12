/* Shops and prices for the /docs/partlist/ configurator.
   Prices were verified on each shop's own page on 30 November 2026, logged out and without VAT:
   `us` is the US store's price in $, `eu` the European store's price in €.
   `euNo` means the European store doesn't sell the part to private buyers.
   Mouser's short product links break on eu.mouser.com, so Mouser links use its search, which lands on the
   product page in every region. Recheck prices when a part or shop changes. */

export type Region = 'us' | 'eu';
export type Dist = 'digikey' | 'mouser';
export type Shell = 'print' | 'laser';

export interface Offer {
  s: string;
  /** This offer's own product name and warning, when it differs from the part's. */
  n?: string;
  warn?: string;
  dist?: Dist;
  alt?: string;
  d?: string;
  /** Verified distributor / manufacturer part numbers for 1-click CSV or Quick Buy export. */
  mpn?: string;
  dkPn?: string;
  tmeSku?: string;
  /** Fixed minimum pack size whose total price is given in `us` / `eu` (e.g. 10 or 100). */
  packQty?: number;
  minQty?: number;
  us?: number;
  eu?: number;
  euNo?: string;
  u: Record<Region, string>;
  pending?: boolean;
}

export interface Part {
  id: string;
  name: string;
  d: string;
  sensor?: '35' | '31';
  shell?: Shell[];
  need?: number;
  needLaser?: number;
  img?: string;
  fit?: boolean;
  icon?: 'header' | 'nut' | 'screw';
  warn?: string;
  euNote?: string;
  usNote?: string;
  anyIn?: Region[];
  anyD?: string;
  /** Group under "Separate local shops" in these regions (e.g. EU LiPo cells blocked from air freight). */
  separateIn?: Region[];
  shops: Offer[];
}

const mouser = (q: string) => ({
  us: `https://www.mouser.com/c/?q=${encodeURIComponent(q)}`,
  eu: `https://eu.mouser.com/c/?q=${encodeURIComponent(q)}`,
});
const digikey = (path: string) => ({
  us: `https://www.digikey.com/en/products/detail/${path}`,
  eu: `https://www.digikey.de/de/products/detail/${path}`,
});
const same = (u: string) => ({ us: u, eu: u });
const tme = (path: string) => ({
  us: `https://www.tme.com/us/en-us/details/${path}`,
  eu: `https://www.tme.eu/de/en/details/${path}`,
});

export const USD_PER_EUR = 1.08;

export const PARTS: Part[] = [
  {
    id: 'teensy',
    name: 'Teensy 4.1 with headers',
    d: 'SparkFun DEV-16996, pins already soldered',
    img: '/images/parts/s-teensy.jpg',
    fit: true,
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: '16996',
        dkPn: '1568-16996-ND',
        us: 35.95,
        eu: 31.91,
        u: digikey('sparkfun-electronics/16996/13158152'),
      },
      {
        s: 'Mouser',
        dist: 'mouser',
        mpn: 'DEV-16996',
        us: 35.95,
        euNo: "Mouser doesn't sell it in Europe",
        u: mouser('DEV-16996'),
      },
      {
        s: 'PJRC',
        us: 31.5,
        u: same('https://www.pjrc.com/store/teensy41.html'),
      },
      {
        s: 'Eckstein',
        alt: 'Eckstein (DE/EU)',
        eu: 39.45,
        u: same('https://eckstein-shop.de/PJRC-Teensy-41-Pre-Soldered-mit-Pins'),
      },
    ],
  },
  {
    id: 'lepton35',
    sensor: '35',
    name: 'FLIR Lepton 3.5',
    d: '500-0771-01 · radiometric, 57°',
    img: '/images/parts/s-lepton35.jpg',
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: '500-0771-01',
        us: 172,
        eu: 152.68,
        u: digikey('flir-lepton/500-0771-01/7606616'),
      },
      {
        s: 'Mouser',
        dist: 'mouser',
        mpn: '500-0771-01',
        us: 172,
        eu: 152.74,
        u: mouser('500-0771-01'),
      },
      { s: 'GroupGets', us: 172, u: same('https://groupgets.com/products/flir-lepton-3-5') },
    ],
  },
  {
    id: 'lepton31',
    sensor: '31',
    name: 'FLIR Lepton 3.1R',
    d: '500-0758-03 · radiometric, 95°',
    img: '/images/parts/s-lepton31.jpg',
    euNote: 'Out of stock in Europe at both. DigiKey expects stock in March 2027.',
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: '500-0758-03',
        dkPn: '1577-500-0758-03-ND',
        us: 149,
        eu: 132.27,
        u: digikey('flir-lepton/500-0758-03/16694505'),
      },
      {
        s: 'Mouser',
        dist: 'mouser',
        mpn: '500-0758-03',
        us: 149,
        eu: 132.31,
        u: mouser('500-0758-03'),
      },
      { s: 'GroupGets', us: 149, u: same('https://groupgets.com/products/flir-lepton-31r') },
    ],
  },
  {
    id: 'breakout',
    name: 'FLIR Lepton Breakout Board V2.0',
    d: 'Teledyne FLIR 250-0577-00 (Rev R200; check the label on arrival). Do not substitute a PureThermal USB board.',
    img: '/images/parts/s-breakout.jpg',
    fit: true,
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: '250-0577-00',
        dkPn: '1577-250-0577-00-ND',
        us: 66,
        eu: 57.95,
        u: digikey('flir-lepton/250-0577-00/10385179'),
      },
      {
        s: 'Mouser',
        dist: 'mouser',
        mpn: '250-0577-00',
        us: 66,
        eu: 58.61,
        u: mouser('250-0577-00'),
      },
      {
        s: 'GroupGets',
        us: 66,
        u: same('https://groupgets.com/products/lepton-breakout-board-v2-0'),
      },
    ],
  },
  {
    id: 'adapter',
    name: 'Right-angle 2×10 female header (plug-in adapter)',
    d: 'No soldering — Sullins PPPC102LJBN-RC (3.15 mm tails). Pushes onto the Breakout V2.0 male pins, and its legs plug straight into pre-soldered socket J2.',
    icon: 'header',
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: 'PPPC102LJBN-RC',
        dkPn: 'S5563-ND',
        us: 1.58,
        eu: 1.39,
        u: digikey('sullins-connector-solutions/PPPC102LJBN-RC/776021'),
      },
    ],
  },
  {
    id: 'j1header',
    name: '2×20 female display header (J1)',
    d: 'Sullins PPTC202LFBN-RC (2.54 mm, straight, 8.5 mm height). The only part you solder — onto top side J1.',
    icon: 'header',
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: 'PPTC202LFBN-RC',
        dkPn: 'S6104-ND',
        us: 1.98,
        eu: 1.75,
        u: {
          us: 'https://www.digikey.com/en/products/result?keywords=S6104-ND',
          eu: 'https://www.digikey.de/de/products/result?keywords=S6104-ND',
        },
      },
      {
        s: 'Mouser',
        dist: 'mouser',
        mpn: 'PPTC202LFBN-RC',
        us: 1.98,
        eu: 1.78,
        u: mouser('PPTC202LFBN-RC'),
      },
      {
        s: 'TME',
        alt: 'TME (2-pack)',
        d: 'Connfly DS1023-2*20S21 (ZL262-40DG · 2×20, 2.54 mm, straight, 8.5 mm height, min. 2 pcs).',
        tmeSku: 'ZL262-40DG',
        packQty: 2,
        us: 0.92,
        eu: 0.85,
        u: tme('zl262-40dg/pin-headers/connfly/ds1023-2-20s21/'),
      },
      {
        s: 'Amazon.de',
        alt: 'Amazon.de · 2×20 2.54 mm / 8.5 mm (EU)',
        d: 'Any straight 2×20 (40-pin) 2.54 mm female header with standard 8.5 mm housing height.',
        eu: 6.99,
        u: same('https://www.amazon.de/s?k=2x20+40+Pin+Buchsenleiste+2.54mm+gerade'),
      },
    ],
  },
  {
    id: 'display',
    name: '3.2" touch display',
    d: 'ER-TFTM032-3 · pick 4-wire SPI, 5 V, resistive touch, pin header, no font chip',
    img: '/images/parts/s-display.jpg',
    shops: [
      {
        s: 'BuyDisplay',
        us: 13.51,
        u: same(
          'https://www.buydisplay.com/240x320-touch-screen-3-2-inch-tft-lcd-module-display-arduino-library',
        ),
      },
    ],
  },
  {
    id: 'lipo',
    name: '3.7 V LiPo battery (1000–2000 mAh)',
    d: 'Reference: Adafruit 258 / LP503562 (1200 mAh). Built-in PCM · JST-PH 2.0 mm · ≥ 50 mm lead · ≥ 500 mA charge.',
    warn: 'Max cell size 5.0 × 50.5 × 62 mm (5.45 mm swollen) — thicker cells will not fit the cradle. Always check + matches J4.',
    separateIn: ['eu'],
    img: '/images/parts/s-lipo.jpg',
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: '258',
        dkPn: '1528-1838-ND',
        alt: 'DigiKey · Adafruit 258, 1200 mAh (US)',
        n: 'LiPo, Adafruit 258, 1200 mAh',
        d: '5 × 34 × 62 mm · JST-PH 2.0 mm (100 mm lead) · PCM · 2.5–3.5 h. Sits between both spacer bars.',
        us: 9.95,
        euNo: "DigiKey doesn't ship LiPo cells in Europe",
        u: digikey('adafruit-industries-llc/258/5054544'),
      },
      {
        s: 'Adafruit',
        alt: 'Adafruit 258 · 1200 mAh (US)',
        n: 'LiPo, Adafruit 258, 1200 mAh',
        d: '5 × 34 × 62 mm · JST-PH 2.0 mm (100 mm lead) · PCM · 2.5–3.5 h. Sits between both spacer bars.',
        us: 9.95,
        u: same('https://www.adafruit.com/product/258'),
      },
      {
        s: 'Eckstein',
        alt: 'Eckstein · LP503562, 1200 mAh (DE/EU)',
        n: 'LiPo PKCELL LP503562, 1200 mAh',
        d: '5 × 35 × 62 mm · JST-PH 2.0 mm · PCM · 2.5–3.5 h. Same cell as Adafruit 258; sits between both spacer bars.',
        eu: 5.86,
        u: same(
          'https://eckstein-shop.de/LiPo-Akku-Lithium-Ion-Polymer-Batterie-37V-1200mAh-mit-JST-PHR-2-Stecker-LP503562',
        ),
      },
      {
        s: 'Gotron',
        alt: 'Gotron · Adafruit 258, 1200 mAh (EU)',
        n: 'LiPo, Adafruit 258, 1200 mAh',
        d: '5 × 34 × 62 mm · JST-PH 2.0 mm (100 mm lead) · PCM · 2.5–3.5 h. Genuine Adafruit 258; sits between both spacer bars.',
        eu: 9.84,
        u: same('https://www.gotron.be/lithium-ion-polymer-battery-3-7v-1200mah.html'),
      },
      {
        s: 'EREMIT',
        alt: 'EREMIT · 503450, 1000 mAh (DE/EU)',
        n: 'LiPo EREMIT 503450, 1000 mAh',
        d: '5 × 34 × 50 mm · JST-PH 2.0 mm · PCM · UN38.3 · 2–3 h. Sits between both spacer bars.',
        eu: 4.83,
        u: same('https://www.eremit.de/p/eremit-3-7v-1000mah-lipo-akku-503450'),
      },
      {
        s: 'ampul.eu',
        alt: 'ampul.eu · 505060, 2000 mAh (bare wires)',
        n: 'LiPo 505060, 2000 mAh',
        d: '5.0 × 50 × 60 mm · PCM · 4–6 h. Omit both battery spacer bars.',
        warn: 'Ships with bare wires (no JST-PH plug) — crimp or solder a JST-PH 2.0 mm plug and verify + matches J4.',
        eu: 7.29,
        u: same('https://ampul.eu/en/li-po-batteries/4394-li-pol-battery-2000mah-37v-505060'),
      },
      {
        s: 'Amazon.de',
        alt: 'Amazon.de · 505060, 2000 mAh JST-PH (DE/EU)',
        n: 'LiPo 505060, 2000 mAh (JST-PH 2.0)',
        d: '5.0 × 50 × 60 mm · JST-PH 2.0 mm · PCM · 4–6 h. Fills the cradle without spacer bars.',
        warn: 'Check + / − polarity against J4 before plugging in (many Amazon LiPos have reversed JST-PH pins — swap with tweezers if needed).',
        eu: 12.99,
        u: same('https://www.amazon.de/s?k=505060+3.7V+2000mAh+LiPo+JST+PH+2.0'),
      },
    ],
  },
  {
    id: 'sd',
    name: 'microSD card, 16–32 GB',
    d: 'Any 16–32 GB Class 10 / U1 microSDHC card (e.g. SanDisk Ultra or Kingston Canvas Select Plus, ~$10–18 / €10–18).',
    img: '/images/parts/s-microsd.jpg',
    anyIn: ['us', 'eu'],
    shops: [
      {
        s: 'Welectron',
        eu: 15.04,
        u: same(
          'https://www.welectron.com/SanDisk-SDSQUA4-032G-GN6MA-Ultra-microSD-Card-32-GB-98-MB-s',
        ),
      },
      {
        s: 'B&H Photo',
        us: 19.99,
        u: same(
          'https://www.bhphotovideo.com/c/product/1638656-REG/sandisk_sdsqunr_032_gn3ma_32gb_ultra_uhs_i_microsd.html',
        ),
      },
    ],
  },
  {
    id: 'cable',
    name: 'USB-C cable, 1 m',
    d: 'Any USB-A or USB-C to USB-C data + power cable (≥ 1.5 A; e.g. Adafruit 4474).',
    img: '/images/parts/s-cable.jpg',
    anyIn: ['us', 'eu'],
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: '4474',
        dkPn: '1528-4474-ND',
        us: 4.95,
        eu: 4.39,
        u: digikey('adafruit-industries-llc/4474/11587355'),
      },
      {
        s: 'Mouser',
        dist: 'mouser',
        mpn: '4474',
        us: 4.95,
        euNo: 'Mouser sells it only to business buyers in Europe',
        u: mouser('4474'),
      },
    ],
  },

  /* Fasteners: TME (10-packs of Dremec brass standoffs + ~€1–2 DIN screw packs, all in stock in one cart)
     with DigiKey / Mouser single-piece Würth standoff options and Bolt Depot US single-screw options. */
  {
    id: 'so20',
    need: 4,
    name: 'Hex standoff M2.5 × 20, female/female',
    d: 'Brass, nickel-plated, SW 5 · Dremec 112X20 (TME) or Würth 970200154 (DigiKey / Mouser)',
    img: '/images/parts/s-so20.jpg',
    fit: true,
    shops: [
      {
        s: 'TME',
        alt: 'TME (10-pack)',
        tmeSku: 'TFF-M2.5X20/DR112',
        packQty: 10,
        us: 3.9,
        eu: 3.39,
        u: tme('tff-m2.5x20_dr112/metal-spacers/dremec/112x20/'),
      },
      {
        s: 'DigiKey',
        alt: 'DigiKey (qty 4)',
        d: 'Brass, nickel-plated, SW 5 · Würth Elektronik 970200154 (732-12874-ND)',
        mpn: '970200154',
        dkPn: '732-12874-ND',
        us: 0.68,
        eu: 0.6,
        u: digikey('w%C3%BCrth-elektronik/970200154/9488578'),
      },
      {
        s: 'Mouser',
        alt: 'Mouser (qty 4)',
        d: 'Brass, nickel-plated, SW 5 · Würth Elektronik 970200154 (710-970200154)',
        mpn: '970200154',
        us: 0.71,
        eu: 0.63,
        u: mouser('970200154'),
      },
    ],
  },
  {
    id: 'so11',
    need: 4,
    name: 'Hex standoff M2.5 × 11, male/female',
    d: 'Brass, nickel-plated, SW 5, 6 mm stud · Dremec 212X11 (TME) or Würth 971110154 (Mouser / DigiKey)',
    img: '/images/parts/s-so11.jpg',
    shops: [
      {
        s: 'TME',
        alt: 'TME (10-pack)',
        tmeSku: 'TFM-M2.5X11/DR212',
        packQty: 10,
        us: 2.1,
        eu: 1.83,
        u: tme('tfm-m2.5x11_dr212/metal-spacers/dremec/212x11/'),
      },
      {
        s: 'Mouser',
        alt: 'Mouser (qty 4)',
        d: 'Brass, nickel-plated, SW 5, 6 mm stud · Würth Elektronik 971110154 (710-971110154)',
        mpn: '971110154',
        us: 0.9,
        eu: 0.8,
        u: mouser('971110154'),
      },
      {
        s: 'DigiKey',
        alt: 'DigiKey (qty 4)',
        d: 'Brass, nickel-plated, SW 5, 6 mm stud · Würth Elektronik 971110154 (732-12923-ND)',
        warn: 'Check stock at DigiKey — TME and Mouser stock this size when DigiKey is backordered.',
        mpn: '971110154',
        dkPn: '732-12923-ND',
        us: 0.9,
        eu: 0.8,
        u: digikey('w%C3%BCrth-elektronik/971110154/9488627'),
      },
    ],
  },
  {
    id: 'm2so12',
    need: 4,
    name: 'Hex standoff M2 × 12, female/female',
    d: 'Brass, nickel-plated, SW 4 · mounts Breakout V2.0 (no threadlocker) · Dremec 111X12 (TME) or Würth 970120244',
    img: '/images/parts/s-so11.jpg',
    shops: [
      {
        s: 'TME',
        alt: 'TME (10-pack)',
        tmeSku: 'TFF-M2X12/DR111',
        packQty: 10,
        us: 3.9,
        eu: 3.44,
        u: tme('tff-m2x12_dr111/metal-spacers/dremec/111x12/'),
      },
      {
        s: 'DigiKey',
        alt: 'DigiKey (qty 4)',
        d: 'Brass, nickel-plated, SW 4 · Würth Elektronik 970120244 (732-12852-ND)',
        mpn: '970120244',
        dkPn: '732-12852-ND',
        us: 0.68,
        eu: 0.6,
        u: digikey('w%C3%BCrth-elektronik/970120244/9488556'),
      },
      {
        s: 'Mouser',
        alt: 'Mouser (qty 4)',
        d: 'Brass, nickel-plated, SW 4 · Würth Elektronik 970120244 (710-970120244)',
        mpn: '970120244',
        us: 0.71,
        eu: 0.63,
        u: mouser('970120244'),
      },
    ],
  },
  {
    id: 'm2x5',
    need: 8,
    name: 'Screw M2 × 5, cheese head, slotted',
    d: 'Stainless A2, DIN 84A / ISO 1207 (D = 3.8 mm, K = 1.3 mm) · 4 display side + 4 Breakout side · Bossard 1243799',
    img: '/images/parts/s-m2x18.jpg',
    shops: [
      {
        s: 'TME',
        alt: 'TME · A2 stainless (100-pack)',
        tmeSku: 'B2X5/BN650',
        packQty: 100,
        us: 1.6,
        eu: 1.48,
        u: tme('b2x5_bn650/bolts/bossard/1243799/'),
      },
      {
        s: 'TME',
        alt: 'TME · zinc steel (100-pack)',
        d: 'Zinc steel, DIN 84A / ISO 1207 (D = 3.8 mm, K = 1.3 mm) · Bossard 1122770 (B2X5/BN330)',
        tmeSku: 'B2X5/BN330',
        packQty: 100,
        us: 1.25,
        eu: 1.15,
        u: tme('b2x5_bn330/bolts/bossard/1122770/'),
      },
    ],
  },
  {
    id: 'csk6',
    need: 4,
    shell: ['print'],
    name: 'Countersunk screw M2.5 × 6',
    d: 'DIN 965 / ISO 7046, Phillips PH1, back · black zinc steel (Kraftberg M2.5X6/D965B) or A2 stainless',
    img: '/images/parts/s-csk.jpg',
    shops: [
      {
        s: 'TME',
        alt: 'TME · black zinc (100-pack)',
        tmeSku: 'M2.5X6/D965B',
        packQty: 100,
        us: 1.37,
        eu: 1.22,
        u: tme('m2.5x6_d965b/bolts/kraftberg/'),
      },
      {
        s: 'TME',
        alt: 'TME · A2 stainless (100-pack)',
        d: 'Stainless A2, DIN 965A / ISO 7046, Phillips PH1, back · Bossard 1250698 (B2.5X6/BN661)',
        tmeSku: 'B2.5X6/BN661',
        packQty: 100,
        us: 1.0,
        eu: 0.95,
        u: tme('b2.5x6_bn661/bolts/bossard/1250698/'),
      },
      {
        s: 'Bolt Depot',
        alt: 'Bolt Depot (qty 4)',
        d: 'Stainless A2, DIN 965 / ISO 7046, Phillips PH1, back · Bolt Depot #6853',
        us: 0.07,
        euNo: 'Ships to US, Canada and Mexico only',
        u: same('https://boltdepot.com/Product-Details?product=6853'),
      },
    ],
  },
  {
    id: 'csk12',
    need: 4,
    shell: ['print'],
    name: 'Countersunk screw M2.5 × 12',
    d: 'DIN 965 / ISO 7046, Phillips PH1, front · black zinc steel (Kraftberg M2.5X12/D965B) or A2 stainless',
    img: '/images/parts/s-csk.jpg',
    shops: [
      {
        s: 'TME',
        alt: 'TME · black zinc (100-pack)',
        tmeSku: 'M2.5X12/D965B',
        packQty: 100,
        us: 2.0,
        eu: 1.85,
        u: tme('m2.5x12_d965b/bolts/kraftberg/'),
      },
      {
        s: 'TME',
        alt: 'TME · A2 stainless (100-pack)',
        d: 'Stainless A2, DIN 965A / ISO 7046, Phillips PH1, front · Bossard 1212745 (B2.5X12/BN661)',
        tmeSku: 'B2.5X12/BN661',
        packQty: 100,
        us: 2.0,
        eu: 1.85,
        u: tme('b2.5x12_bn661/bolts/bossard/1212745/'),
      },
      {
        s: 'Bolt Depot',
        alt: 'Bolt Depot (qty 4)',
        d: 'Stainless A2, DIN 965 / ISO 7046, Phillips PH1, front · Bolt Depot #6856',
        us: 0.07,
        euNo: 'Ships to US, Canada and Mexico only',
        u: same('https://boltdepot.com/Product-Details?product=6856'),
      },
    ],
  },
  {
    id: 'pan8',
    need: 4,
    shell: ['laser'],
    name: 'Pan head screw M2.5 × 8',
    d: 'DIN 7985 / ISO 7045, Phillips PH1, back plate · stainless A2 (Kraftberg M2.5X8/D7985-A2) or zinc steel',
    img: '/images/parts/s-pan.jpg',
    shops: [
      {
        s: 'TME',
        alt: 'TME · A2 stainless (100-pack)',
        tmeSku: 'M2.5X8/D7985-A2',
        packQty: 100,
        us: 1.4,
        eu: 1.3,
        u: tme('m2.5x8_d7985-a2/bolts/kraftberg/'),
      },
      {
        s: 'TME',
        alt: 'TME · zinc steel (100-pack)',
        d: 'Zinc steel, DIN 7985 / ISO 7045, Phillips PH1, back plate · Kraftberg M2.5X8/D7985',
        tmeSku: 'M2.5X8/D7985',
        packQty: 100,
        us: 1.4,
        eu: 1.3,
        u: tme('m2.5x8_d7985/bolts/kraftberg/'),
      },
      {
        s: 'Bolt Depot',
        alt: 'Bolt Depot (qty 4)',
        d: 'Stainless A2, DIN 7985 / ISO 7045, Phillips PH1, back plate · Bolt Depot #6821',
        us: 0.05,
        euNo: 'Ships to US, Canada and Mexico only',
        u: same('https://boltdepot.com/Product-Details?product=6821'),
      },
    ],
  },
  {
    id: 'pan14',
    need: 4,
    shell: ['laser'],
    name: 'Pan head screw M2.5 × 14',
    d: 'DIN 7985 / ISO 7045, Phillips PH1, front plate · zinc steel (Kraftberg M2.5X14/D7985) or A2 stainless',
    img: '/images/parts/s-pan.jpg',
    shops: [
      {
        s: 'TME',
        alt: 'TME · zinc steel (100-pack)',
        tmeSku: 'M2.5X14/D7985',
        packQty: 100,
        us: 1.4,
        eu: 1.3,
        u: tme('m2.5x14_d7985/bolts/kraftberg/'),
      },
      {
        s: 'TME',
        alt: 'TME · A2 stainless (100-pack)',
        d: 'Stainless A2, DIN 7985 / ISO 7045, Phillips PH1, front plate · Kraftberg M2.5X14/D7985-A2',
        tmeSku: 'M2.5X14/D7985-A2',
        packQty: 100,
        us: 2.0,
        eu: 1.85,
        u: tme('m2.5x14_d7985-a2/bolts/kraftberg/'),
      },
      {
        s: 'Bolt Depot',
        alt: 'Bolt Depot (qty 4)',
        d: 'Stainless A2, DIN 7985 / ISO 7045, Phillips PH1, front plate · Bolt Depot #6824',
        us: 0.08,
        euNo: 'Ships to US, Canada and Mexico only',
        u: same('https://boltdepot.com/Product-Details?product=6824'),
      },
    ],
  },
  {
    id: 'washer25',
    need: 4,
    needLaser: 16,
    name: 'Washer M2.5, insulating',
    d: 'Ø2.7/6.0 × 0.5 mm, DIN 125 · Essentra MFW020A nylon (DigiKey, exact qty) or TME Essentra 20-pack / Bossard 200-pack',
    img: '/images/parts/s-washer.jpg',
    shops: [
      {
        s: 'DigiKey',
        n: 'Washer M2.5, nylon',
        alt: 'DigiKey · exact qty (cheapest)',
        dist: 'digikey',
        mpn: 'MFW020A',
        dkPn: 'RPC1999-ND',
        us: 0.12,
        eu: 0.11,
        u: digikey('essentra-components/MFW020A/4105388'),
      },
      {
        s: 'TME',
        n: 'Washer M2.5, nylon (Ø6.5 mm)',
        alt: 'TME · Essentra natural (20-pack)',
        d: 'Ø2.7/6.5 × 0.5 mm, PA6.6 natural · Essentra 10178584 (ESS-10178584; low-MOQ 20-pack).',
        warn: 'OD is 6.5 mm vs 6.0 mm — trim ~0.3 mm off one edge on the two right-hand holes (H2/H4) if a washer touches the SW2/SW3 solder fillet.',
        tmeSku: 'ESS-10178584',
        packQty: 20,
        us: 1.36,
        eu: 1.25,
        u: tme('ess-10178584/washers/essentra/10178584/'),
      },
      {
        s: 'TME',
        n: 'Washer M2.5, nylon black (Ø6.5 mm)',
        alt: 'TME · Essentra black (20-pack)',
        d: 'Ø2.7/6.5 × 0.5 mm, PA6.6 black · Essentra 10213407 (ESS-10213407; low-MOQ 20-pack).',
        warn: 'OD is 6.5 mm vs 6.0 mm — trim ~0.3 mm off one edge on the two right-hand holes (H2/H4) if a washer touches the SW2/SW3 solder fillet.',
        tmeSku: 'ESS-10213407',
        packQty: 20,
        us: 1.46,
        eu: 1.35,
        u: tme('ess-10213407/washers/essentra/10213407/'),
      },
      {
        s: 'TME',
        n: 'Washer M2.5, pressboard',
        alt: 'TME · Bossard pressboard (200-pack)',
        d: 'Ø2.7/6.0 × 0.5 mm, pressboard, DIN 125A · Bossard 1405047 (B2.5/BN1076; exact 6.0 mm OD)',
        tmeSku: 'B2.5/BN1076',
        packQty: 200,
        us: 4.84,
        eu: 4.5,
        u: tme('b2.5_bn1076/washers/bossard/1405047/'),
      },
      {
        s: 'TME',
        n: 'Washer M2.5, nylon',
        alt: 'TME · Bossard nylon (200-pack)',
        d: 'Ø2.7/6.0 × 0.5 mm, PA6.6, DIN 125A · Bossard 3139487 (B2.5/BN1074; exact 6.0 mm OD)',
        tmeSku: 'B2.5/BN1074',
        packQty: 200,
        us: 7.0,
        eu: 6.4,
        u: tme('b2.5_bn1074/washers/bossard/3139487/'),
      },
    ],
  },
  {
    id: 'm2washer',
    need: 20,
    name: 'Washer M2, insulating',
    d: 'Ø2.2/5.0 × 0.3 mm, DIN 125 · Essentra MFW010A nylon (DigiKey, cheapest), Electrokit (EU), or Bossard at TME (snip a 0.6 mm flat on 6 Breakout washers)',
    img: '/images/parts/s-washer.jpg',
    shops: [
      {
        s: 'DigiKey',
        n: 'Washer M2, nylon',
        alt: 'DigiKey · exact qty (cheapest)',
        dist: 'digikey',
        mpn: 'MFW010A',
        dkPn: 'RPC4343-ND',
        us: 0.15,
        eu: 0.14,
        u: digikey('essentra-components/MFW010A/4105387'),
      },
      {
        s: 'Electrokit',
        n: 'Washer M2, nylon',
        alt: 'Electrokit · single pcs (EU)',
        d: 'Ø2.2/5.0 × 0.3 mm, PA6.6, DIN 125A · Bossard 8110867 (art. 4103 7947; sold per piece in EU).',
        eu: 0.09,
        u: same('https://www.electrokit.com/en/washer-m2-0.3mm-polyamide'),
      },
      {
        s: 'TME',
        n: 'Washer M2, pressboard',
        alt: 'TME · pressboard (200-pack)',
        d: 'Ø2.2/5.0 × 0.3 mm, pressboard, DIN 125A · Bossard 1405020 (B2/BN1076; snip a 0.6 mm flat on 6 Breakout washers)',
        tmeSku: 'B2/BN1076',
        packQty: 200,
        us: 12.0,
        eu: 9.5,
        u: tme('b2_bn1076/washers/bossard/1405020/'),
      },
      {
        s: 'TME',
        n: 'Washer M2, nylon',
        alt: 'TME · nylon (100-pack, check stock)',
        d: 'Ø2.2/5.0 × 0.3 mm, PA6.6, DIN 125A · Bossard 8110867 (B2/BN1074; cheapest TME pack when in stock)',
        warn: 'Check stock at TME — B2/BN1074 sells out periodically; use DigiKey MFW010A or TME B2/BN1076 when out of stock.',
        tmeSku: 'B2/BN1074',
        packQty: 100,
        us: 2.0,
        eu: 1.76,
        u: tme('b2_bn1074/washers/bossard/8110867/'),
      },
      {
        s: 'TME',
        n: 'Washer M2, laminated paper',
        alt: 'TME · laminated paper (200-pack)',
        d: 'Ø2.2/5.0 × 0.3 mm, laminated paper · Bossard 1405187 (B2/BN1077; rigid — snip the 0.6 mm flats carefully)',
        tmeSku: 'B2/BN1077',
        packQty: 200,
        us: 20.0,
        eu: 17.0,
        u: tme('b2_bn1077/washers/bossard/1405187/'),
      },
    ],
  },
  {
    id: 'nut1420',
    name: 'Hex nut 1/4"-20 UNC (tripod mount)',
    d: 'Stainless, 7/16" (11.1 mm) AF × 7/32" (5.56 mm) tall, ASME B18.2.2 · BFirst HNSS 025 20 (or grab a single nut at any local hardware / camera shop)',
    icon: 'nut',
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: 'HNSS 025 20',
        dkPn: 'H233-ND',
        minQty: 10,
        packQty: 10,
        us: 1.16,
        eu: 1.03,
        u: digikey('bfirst-industrial/HNSS-025-20/2619052'),
      },
      {
        s: 'McMaster-Carr',
        alt: 'McMaster-Carr (US)',
        us: 5.5,
        euNo: 'Ships mainly within North America',
        u: same('https://www.mcmaster.com/products/hex-nuts/thread-size~1-4-20/'),
      },
      {
        s: 'Amazon.de',
        alt: 'Amazon.de · 1/4"-20 UNC (EU)',
        d: 'Any 1/4"-20 UNC stainless hex nut, 7/16" (11.1 mm) AF × 5.56 mm tall (ASME B18.2.2).',
        eu: 5.99,
        u: same('https://www.amazon.de/s?k=1%2F4-20+UNC+Sechskantmutter+Edelstahl'),
      },
    ],
  },
];

export interface Fab {
  name: string;
  url: string;
  dir: string;
  min: string;
  note: string;
  /** The Gerber zip's name after `diy-thermocam-v4.0-`; JLCPCB gets a routed panel. */
  gerbers: string;
  drawings?: boolean;
  up: [string, string, string];
  /** Estimated cost for the minimum assembled board order and for the two bare FR4 boards. */
  estBoard: { usd: number; eu?: number; label: string };
  estFr4: { usd: number; eu?: number; label: string };
}

export const FAB: Record<'jlc' | 'seeed' | 'pcbway', Fab> = {
  jlc: {
    name: 'JLCPCB',
    url: 'https://cart.jlcpcb.com/quote?pcbColor=Green&typeNum=4&pcbAType=1&patchLocation=B',
    dir: 'hardware/pcb/fab/jlcpcb/',
    gerbers: 'gerbers.zip',
    min: 'Assembly starts at 2 boards.',
    note: 'Economic (bottom-side) assembly: all 56 bottom parts pre-soldered; you only solder the 2×20 display header J1 (included in DigiKey below).',
    up: ['Gerber step', 'Assembly: BOM (33 lines, J1 omitted)', 'Assembly: CPL (56 bottom parts)'],
    estBoard: { usd: 67, eu: 62, label: '2 boards (after coupon)' },
    estFr4: { usd: 11.65, eu: 10.8, label: '2 × 5 boards' },
  },
  seeed: {
    name: 'Seeed Fusion',
    url: 'https://www.seeedstudio.com/fusion_pcb.html',
    dir: 'hardware/pcb/fab/seeed/',
    gerbers: 'gerbers.zip',
    min: 'Takes about 4 weeks.',
    note: 'Seeed buys the parts. Also upload both assembly drawings.',
    drawings: true,
    up: ['PCB files', 'Assembly: BOM', 'Assembly: placement'],
    estBoard: { usd: 110, label: 'est. for 2 boards' },
    estFr4: { usd: 10, label: 'est. (5 of each)' },
  },
  pcbway: {
    name: 'PCBWay',
    url: 'https://www.pcbway.com/pcb-assembly.html',
    dir: 'hardware/pcb/fab/pcbway/',
    gerbers: 'gerbers.zip',
    min: '',
    note: 'PCBWay buys the parts. Answer "no" to substitutes.',
    up: ['Gerber file', 'Assembly: BOM', 'Assembly: placement'],
    estBoard: { usd: 115, label: 'est. for 2 boards' },
    estFr4: { usd: 10, label: 'est. (5 of each)' },
  },
};

/* Who makes the shell. Researched 26 November 2026 on each service's own pages.
   No service publishes a price for an uploaded part except JLC3DP, which charges MJF PA12 by weight
   ($0.275 per gram, at least $1 per part). Its estimates below use the STL volumes in
   hardware/enclosure/exports at 1.01 g/cm³: the shell is 76.2 cm³ in 8 pieces, the acrylic case's
   printed parts 8.2 cm³ in 7 pieces, each under the $1 minimum. The others price the files on upload.
   Seeed's laser service is left out: its sheets stop at 20 × 20 cm and 2.55 mm acrylic, and the case
   sheet is 213.1 × 195.6 mm with slots for 2.8–3.2 mm. */
/* The printed parts, one file per part as the services want them (JLC3DP takes 10 files per upload,
   Craftcloud any number; both want one part per file). Folders are under hardware/enclosure/exports/. */
export interface PrintPart {
  file: string;
  qty: number;
  dir: '3d-printed' | 'laser-cut';
}
export const SHELL_PARTS: PrintPart[] = [
  { file: 'back_shell', qty: 1, dir: '3d-printed' },
  { file: 'front_shell', qty: 1, dir: '3d-printed' },
  { file: 'lens_cap', qty: 1, dir: '3d-printed' },
  { file: 'capture_button', qty: 1, dir: '3d-printed' },
  { file: 'slide_switch_cap', qty: 1, dir: '3d-printed' },
  { file: 'battery_cradle', qty: 1, dir: '3d-printed' },
  { file: 'battery_spacer', qty: 2, dir: '3d-printed' },
];
export const ACRYLIC_PRINT_PARTS: PrintPart[] = [
  { file: 'battery_cradle', qty: 1, dir: '3d-printed' },
  { file: 'battery_spacer', qty: 2, dir: '3d-printed' },
  { file: 'tripod_mount', qty: 1, dir: 'laser-cut' },
  { file: 'display_spacer', qty: 2, dir: 'laser-cut' },
  { file: 'sd_chute', qty: 1, dir: 'laser-cut' },
];

export interface Maker {
  id: string;
  name: string;
  kind: Shell;
  own?: boolean;
  url: string;
  short: string;
  how: string;
  where: string;
  /** What to pick on the service's order form, in its own words. */
  order?: string[];
  /** Laser services: which sheet file to upload. */
  file?: 'svg' | 'dxf';
  /** Estimated price in $ for the full shell, and for the acrylic case's small printed parts. */
  est?: { shell: number; small: number; basis: string };
}

export const MAKERS: Maker[] = [
  {
    id: 'jlc3dp',
    kind: 'print',
    name: 'JLC3DP',
    url: 'https://jlc3dp.com/3d-printing-quote',
    short: 'MJF PA12 nylon, combined JLC cart',
    how: 'MJF PA12-HP nylon, dyed black.',
    where: 'Combines shipping in the same JLC cart as JLCPCB.',
    order: [
      'Technology: MJF (Nylon). Material: PA12-HP Nylon (or PA12S).',
      'Surface Finish: Yes → Dyeing → Dyed Black (skip Sanding).',
      'Thread: No. Product Desc: Plastic Enclosure.',
      'Skip SLA resin (Imagine Black): its 46 °C heat limit warps in sun or a warm car.',
    ],
    est: {
      shell: 32.05,
      small: 7.5,
      basis: '8 MJF PA12-HP dyed-black pieces (incl. dyeing), excl. shipping',
    },
  },
  {
    id: 'self',
    kind: 'print',
    own: true,
    name: 'My 3D printer',
    url: '',
    short: 'PETG, under 100 g of filament',
    how: 'PETG, 0.4 mm nozzle, 0.2 mm layers, 3–4 walls. The back shell needs supports from the plate.',
    where: '',
  },
  {
    id: 'selflaser',
    kind: 'laser',
    own: true,
    name: 'My laser cutter',
    url: '',
    short: '3 mm black cast acrylic, 220 × 200 mm',
    how: 'One 220 × 200 mm blank of 3 mm black cast acrylic. Check for 2.8–3.2 mm without film.',
    where: '',
    file: 'svg',
  },
  {
    id: 'formulor',
    kind: 'laser',
    name: 'Formulor',
    url: 'https://www.formulor.de/dateien',
    short: 'Berlin, ships in Europe (~€18)',
    how: 'Acrylglas GS matt — schwarz, opak, einseitig matt (9H01 SC), 3 mm. Plate P2 (384 × 384 mm) auto-selects on upload.',
    where: 'Ships from Germany: €5.90 within Germany, free from €50.',
    file: 'svg',
    est: {
      shell: 20,
      small: 0,
      basis: 'P2 3 mm black GS matte sheet + laser cut (~€18.20), excl. shipping',
    },
  },
  {
    id: 'ponoko',
    kind: 'laser',
    name: 'Ponoko',
    url: 'https://www.ponoko.com/laser-cutting/acrylic',
    short: 'US, ships worldwide',
    how: 'Black matte cast acrylic, 3 mm. No minimum order.',
    where: 'Ships from the US, worldwide.',
    file: 'svg',
  },
];
