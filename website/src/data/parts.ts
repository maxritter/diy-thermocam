/* Shops and prices for the /docs/partlist/ configurator.
   Prices were verified on each shop's own page on 28 November 2026, logged out and without VAT:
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
  /** Verified distributor / manufacturer part numbers for 1-click CSV export. */
  mpn?: string;
  dkPn?: string;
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
  own?: string;
  sensor?: '35' | '31';
  shell?: Shell[];
  pack?: boolean;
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
const ettinger = (slug: string, art: string) => same(`https://www.ettinger.de/p/${slug}/${art}`);

export const USD_PER_EUR = 1.08;

export const PARTS: Part[] = [
  {
    id: 'teensy',
    own: 'teensy',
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
    ],
  },
  {
    id: 'lepton35',
    own: 'lepton',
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
    own: 'lepton',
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
    ],
  },
  {
    id: 'breakout',
    own: 'breakout',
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
    ],
  },
  {
    id: 'adapter',
    own: 'adapter',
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
    own: 'display',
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
    own: 'lipo',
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
    own: 'sd',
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
    own: 'cable',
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

  /* Fasteners: ettinger.de (100-packs, verified SKUs) + DigiKey small-quantity nylon washers & tripod nut. */
  {
    id: 'so20',
    own: 'm25standoffs',
    pack: true,
    need: 4,
    name: 'Hex standoff M2.5 × 20, female/female',
    d: 'Brass, nickel-plated, SW 5 · Ettinger 005.02.205',
    img: '/images/parts/s-so20.jpg',
    fit: true,
    shops: [
      {
        s: 'ettinger.de',
        eu: 19.6,
        u: ettinger(
          'abstandsbolzen-messing-vernickelt-i-i-sw5x20-gewinde-m2-5x6-m2-5x6',
          '005.02.205',
        ),
      },
    ],
  },
  {
    id: 'so11',
    own: 'm25standoffs',
    pack: true,
    need: 4,
    name: 'Hex standoff M2.5 × 11, male/female',
    d: 'SW 5, 6 mm stud · Ettinger 005.12.119 (stainless) or 005.12.115 (brass)',
    img: '/images/parts/s-so11.jpg',
    shops: [
      {
        s: 'ettinger.de',
        alt: 'Stainless (in stock)',
        eu: 56.8,
        u: ettinger(
          'abstandsbolzen-stahl-rostfrei-blank-i-a-sw5x11-i-m2-5x7-a-m2-5x6-m.-freistich',
          '005.12.119',
        ),
      },
      {
        s: 'ettinger.de',
        alt: 'Brass (longer lead time)',
        d: 'Brass, SW 5, 6 mm stud · Ettinger 005.12.115',
        eu: 20.7,
        u: ettinger(
          'abstandsbolzen-messing-vernickelt-i-a-sw5x11-i-m2-5x6-a-m2-5x6-m.-freistich',
          '005.12.115',
        ),
      },
    ],
  },
  {
    id: 'm2so12',
    pack: true,
    need: 4,
    name: 'Hex standoff M2 × 12, female/female',
    d: 'Brass, nickel-plated, SW 4 · mounts Breakout V2.0 (no threadlocker) · Ettinger 005.01.123',
    img: '/images/parts/s-so11.jpg',
    shops: [
      {
        s: 'ettinger.de',
        eu: 18.2,
        u: ettinger(
          'abstandsbolzen-messing-vernickelt-i-i-sw4x12-gewinde-m2-durchgehend',
          '005.01.123',
        ),
      },
    ],
  },
  {
    id: 'm2x5',
    pack: true,
    need: 8,
    name: 'Screw M2 × 5, cheese head, slotted',
    d: 'Stainless A2, ISO 1207 (D = 3.8 mm, K = 1.3 mm) · 4 display side + 4 Breakout side · Ettinger 001.14.112',
    img: '/images/parts/s-m2x18.jpg',
    shops: [
      {
        s: 'ettinger.de',
        eu: 1.75,
        u: ettinger(
          'zylinderkopfschraube-iso1207-m2x5-stahl-rostfrei-a2-blank-schlitz',
          '001.14.112',
        ),
      },
    ],
  },
  {
    id: 'csk6',
    pack: true,
    need: 4,
    shell: ['print'],
    name: 'Countersunk screw M2.5 × 6',
    d: 'Stainless A2, ISO 7046, Phillips PH1, back · Ettinger 001.12.228',
    img: '/images/parts/s-csk.jpg',
    shops: [
      {
        s: 'ettinger.de',
        eu: 2.4,
        u: ettinger(
          'senkkopfschraube-iso7046-m2-5x6-stahl-rostfrei-a2-blank-phillips',
          '001.12.228',
        ),
      },
    ],
  },
  {
    id: 'csk14',
    pack: true,
    need: 4,
    shell: ['print'],
    name: 'Countersunk screw M2.5 × 14',
    d: 'Stainless A2, ISO 7046, Phillips PH1, front · Ettinger 082.22.212',
    img: '/images/parts/s-csk.jpg',
    shops: [
      {
        s: 'ettinger.de',
        eu: 3.15,
        u: ettinger(
          'senkkopfschraube-iso7046-m2-5x14-stahl-rostfrei-a2-blank-phillips',
          '082.22.212',
        ),
      },
    ],
  },
  {
    id: 'pan8',
    pack: true,
    need: 4,
    shell: ['laser'],
    name: 'Pan head screw M2.5 × 8',
    d: 'Stainless A2, ISO 7045, Phillips PH1, back plate · Ettinger 001.17.232',
    img: '/images/parts/s-pan.jpg',
    shops: [
      {
        s: 'ettinger.de',
        eu: 2.95,
        u: ettinger(
          'flachkopfschraube-iso7045-m2-5x8-stahl-rf-a2-blank-phillips-linsenkopf',
          '001.17.232',
        ),
      },
    ],
  },
  {
    id: 'pan14',
    pack: true,
    need: 4,
    shell: ['laser'],
    name: 'Pan head screw M2.5 × 14',
    d: 'Stainless A2, ISO 7045, Phillips PH1, front plate · Ettinger 001.17.298',
    img: '/images/parts/s-pan.jpg',
    shops: [
      {
        s: 'ettinger.de',
        eu: 7.2,
        u: ettinger(
          'flachkopfschraube-iso7045-m2-5x14-stahl-rf-a2-blank-phillips-linsenkopf',
          '001.17.298',
        ),
      },
    ],
  },
  {
    id: 'washer25',
    need: 4,
    needLaser: 16,
    name: 'Washer M2.5, nylon',
    d: 'Ø2.7/6.0 × 0.5 mm, DIN 125 · Essentra MFW020A (DigiKey) or Ettinger 003.03.026 (pack of 100)',
    img: '/images/parts/s-washer.jpg',
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: 'MFW020A',
        dkPn: 'RPC1999-ND',
        us: 0.12,
        eu: 0.11,
        u: digikey('essentra-components/MFW020A/4105388'),
      },
      {
        s: 'ettinger.de',
        alt: 'ettinger.de (pack of 100)',
        d: 'Ø2.7/6.0 × 0.5 mm, PA6.6, pack of 100 · Ettinger 003.03.026',
        eu: 4.2,
        u: ettinger('unterlegscheibe-iso7089-oe2-7-6-0-x-0-5-pa6.6-natur', '003.03.026'),
      },
    ],
  },
  {
    id: 'm2washer',
    need: 20,
    name: 'Washer M2, nylon',
    d: 'Ø2.2/5.0 × 0.3 mm, DIN 125 · Essentra MFW010A (DigiKey) or Ettinger 003.03.010 (pack of 100; snip a 0.6 mm flat on 6 Breakout washers)',
    img: '/images/parts/s-washer.jpg',
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: 'MFW010A',
        dkPn: 'RPC4343-ND',
        us: 0.15,
        eu: 0.14,
        u: digikey('essentra-components/MFW010A/4105387'),
      },
      {
        s: 'ettinger.de',
        alt: 'ettinger.de (pack of 100)',
        d: 'Ø2.2/5.0 × 0.3 mm, PA6.0, pack of 100 · Ettinger 003.03.010',
        eu: 8.4,
        u: ettinger('unterlegscheibe-oe2-2-5-0-x-0-3-pa6.0-schwarz', '003.03.010'),
      },
    ],
  },
  {
    id: 'nut1420',
    name: 'Hex nut 1/4"-20 UNC',
    d: 'Stainless, 7/16" (11.1 mm) AF × 7/32" (5.56 mm) tall, ASME B18.2.2 · BFirst HNSS 025 20 (min. 10)',
    icon: 'nut',
    shops: [
      {
        s: 'DigiKey',
        dist: 'digikey',
        mpn: 'HNSS 025 20',
        dkPn: 'H233-ND',
        minQty: 10,
        us: 1.16,
        eu: 1.03,
        u: digikey('bfirst-industrial/HNSS-025-20/2619052'),
      },
      {
        s: 'McMaster-Carr',
        us: 5.5,
        euNo: 'Ships mainly within North America',
        u: same('https://www.mcmaster.com/products/hex-nuts/thread-size~1-4-20/'),
      },
      {
        s: 'Amazon.de',
        alt: 'Amazon.de · 1/4"-20 UNC stainless (DE/EU)',
        d: 'Stainless A2, standard ASME B18.2.2 hex nut (7/16" / 11.1 mm AF × 5.56 mm tall — not thin jam nut).',
        eu: 5.99,
        u: same('https://www.amazon.de/s?k=1%2F4-20+UNC+Sechskantmutter+Edelstahl+A2'),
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
    how: 'One 220 × 200 mm blank of 3 mm black cast acrylic. Slots fit 2.8–3.2 mm.',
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
