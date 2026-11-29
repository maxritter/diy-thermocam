import {
  ACRYLIC_PRINT_PARTS,
  FAB,
  MAKERS,
  type Maker,
  type Offer,
  PARTS,
  type Part,
  type PrintPart,
  type Region,
  SHELL_PARTS,
  type Shell,
  USD_PER_EUR,
} from '../data/parts';

const GH = 'https://github.com/maxritter/diy-thermocam/raw/master/';
const TREE = 'https://github.com/maxritter/diy-thermocam/tree/master/';
const F = 'diy-thermocam-v4.0-';
const JLCPCB_FR4_URL = 'https://cart.jlcpcb.com/quote';

const ICON: Record<string, string> = {
  header:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="2" y="13" width="20" height="5" rx="1"/><path d="M4.5 13V5M8.5 13V5M12 13V5M15.5 13V5M19.5 13V5M4.5 18v3M8.5 18v3M12 18v3M15.5 18v3M19.5 18v3"/></svg>',
  screw:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 4h12l-6 4z"/><path d="M12 8v13M9 11l6-1M9 14l6-1M9 17l6-1"/></svg>',
  nut: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M7 3.5h10l5 8.5-5 8.5H7L2 12z"/><circle cx="12" cy="12" r="3.5"/></svg>',
};

const UI_ICON = {
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 2.6 17.5a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.5M12 17h.01"/></svg>',
  cart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2"/><circle cx="9.5" cy="20" r="1.2"/><circle cx="17" cy="20" r="1.2"/></svg>',
  download:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
  ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  layers:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/></svg>',
  check:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
};

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const form = document.getElementById('cfg') as HTMLFormElement | null;
const orders = document.getElementById('orders');
const totalEl = document.getElementById('total');
const plusEl = document.getElementById('plus');
const statusEl = document.getElementById('copy-status');

if (form && orders && totalEl && plusEl && statusEl) {
  let chosenShop: Record<string, number> = {};
  let region: Region = 'us';
  try {
    if (
      /^(de|fr|es|it|nl|pt|fi|el|sk|sl|et|lv|lt|ga|mt|pl|cs|da|sv|hu|ro|bg|hr)\b/i.test(
        navigator.language,
      )
    )
      region = 'eu';
  } catch {
    /* keep US */
  }
  const regionInput = document.querySelector<HTMLInputElement>(
    `input[name="cur"][value="${region}"]`,
  );
  if (regionInput) regionInput.checked = true;

  const esc = (s: string) =>
    s.replace(
      /[&<>"]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string,
    );
  const money = (n: number) => (region === 'eu' ? '€' : '$') + n.toFixed(2);
  /* The offer's price in the chosen region: the store's own price, else the other region's converted. */
  function priceOf(o: Offer): { v: number; conv?: boolean } | null {
    if (region === 'eu')
      return o.eu != null
        ? { v: o.eu }
        : o.us != null
          ? { v: o.us / USD_PER_EUR, conv: true }
          : null;
    return o.us != null ? { v: o.us } : o.eu != null ? { v: o.eu * USD_PER_EUR, conv: true } : null;
  }
  const usable = (o: Offer) => !(region === 'eu' && o.euNo);
  function state() {
    const fd = new FormData(form as HTMLFormElement);
    return {
      own: fd.getAll('own') as string[],
      sensor: String(fd.get('sensor')),
      fab: 'jlc' as keyof typeof FAB,
      shell: String(fd.get('shell')) as Shell,
      pmaker: String(fd.get('pmaker')),
      lmaker: String(fd.get('lmaker')),
      smaker: String(fd.get('smaker')),
      dist: String(fd.get('dist')),
    };
  }
  function thumb(p: { img?: string; fit?: boolean; icon?: string }) {
    if (p.img)
      return `<span class="thumb${p.fit ? ' fit' : ''}"><img src="${p.img}" alt="" loading="lazy"></span>`;
    return `<span class="thumb">${ICON[p.icon ?? 'screw']}</span>`;
  }
  function fileRow(path: string, where: string, label = 'Upload at') {
    const folder = path.endsWith('/');
    const name = folder
      ? `${path.replace(/\/$/, '').split('/').pop()}/`
      : (path.split('/').pop() ?? path);
    const href = folder ? TREE + path : GH + path;
    return `<div class="file"><span><code>${esc(name)}</code><small>${esc(label)}: ${esc(where)}</small></span><a href="${href}" target="_blank" rel="noopener noreferrer">${folder ? 'Open folder' : 'Download'}</a></div>`;
  }

  interface CsvItem {
    qty: number;
    mpn: string;
    dkPn: string;
    ref: string;
  }
  interface Row {
    html: string;
    price?: number | null;
    own?: boolean;
    pending?: boolean;
  }
  interface ShopGroup {
    rows: Row[];
    extra: string;
    csv: CsvItem[];
  }
  const specGrid = (items: { k: string; v: string; tag?: string; copy?: string }[]) =>
    `<dl class="specs-k">${items
      .map(
        (it) =>
          `<div class="sk"><dt>${esc(it.k)}</dt><dd><b>${esc(it.v)}</b>${it.tag ? `<span class="sk-tag">${esc(it.tag)}</span>` : ''}${it.copy ? `<button type="button" class="mini-btn sk-copy" data-copy-text="${esc(it.copy)}">${UI_ICON.copy}<span>Copy</span></button>` : ''}</dd></div>`,
      )
      .join('')}</dl>`;
  const warnBox = (title: string, body: string) =>
    `<div class="callout-warn">${UI_ICON.warn}<div><b>${esc(title)}</b> ${body}</div></div>`;
  const triggerDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  let lastCsv: Record<string, { filename: string; content: string }> = {};

  function render() {
    const st = state();
    lastCsv = {};
    for (const fs of (form as HTMLFormElement).querySelectorAll<HTMLFieldSetElement>(
      'fieldset[data-kind]',
    ))
      fs.hidden = fs.dataset.kind !== st.shell;
    const fab = FAB[st.fab];
    const groups: Record<string, ShopGroup> = {};
    const order: string[] = [];
    let total = 0;
    let converted = false;
    const add = (shop: string, entry: Row, csvItem?: CsvItem) => {
      if (!groups[shop]) {
        groups[shop] = { rows: [], extra: '', csv: [] };
        order.push(shop);
      }
      groups[shop].rows.push(entry);
      if (csvItem) groups[shop].csv.push(csvItem);
    };

    /* Board fab: Economic bottom-side assembled main board + bare 0.6 mm FR4 battery boards,
       included in the JLCPCB subtotal and overall total. */
    const fabPrice = (item: { usd: number; eu?: number }) =>
      region === 'eu' ? (item.eu ?? Math.round(item.usd / USD_PER_EUR)) : item.usd;
    const boardPrice = fabPrice(fab.estBoard);
    const fr4Price = fabPrice(fab.estFr4);
    total += boardPrice + fr4Price;
    const boardEst = `<span class="p">${money(boardPrice)}<small>${esc(fab.estBoard.label)}</small></span>`;
    const fr4Est = `<span class="p">${money(fr4Price)}<small>${esc(fab.estFr4.label)}</small></span>`;
    add(fab.name, {
      price: boardPrice,
      html: `<div class="prow">${thumb({ img: '/images/v4/pcb-modules.png', fit: true })}<span><b>V4 main board, bottom-side assembled</b><span class="d">${esc(fab.note)} ${esc(fab.min)}</span><span class="links"><a class="act-link" href="${fab.url}" target="_blank" rel="noopener noreferrer">Open JLCPCB (pre-filled) ${UI_ICON.ext}</a></span></span><span></span>${boardEst}</div>`,
    });
    add(fab.name, {
      price: fr4Price,
      html: `<div class="prow">${thumb({ img: '/images/v4/fr4-battery.png', fit: true })}<span><b>Battery floor and lid, bare FR4</b><span class="d">Two separate bare-PCB orders (both 0.6 mm, default Green, no assembly). Required for both cases.</span><span class="links"><a class="act-link" href="${JLCPCB_FR4_URL}" target="_blank" rel="noopener noreferrer">Open JLCPCB ${UI_ICON.ext}</a></span></span><span></span>${fr4Est}</div>`,
    });
    const boardFiles = (prefix: string) =>
      fileRow(`${fab.dir}${prefix}${fab.gerbers}`, fab.up[0]) +
      fileRow(`${fab.dir}${prefix}bom-bottom.csv`, fab.up[1]) +
      fileRow(`${fab.dir}${prefix}cpl-bottom.csv`, fab.up[2]);
    const FR4 = 'hardware/enclosure/exports/fr4/';
    const SEAT_REMARK = 'Seat J2, J5 and J6 flush and square before soldering.';
    const boardPriceHint = region === 'eu' ? '€65–75' : '$70–80';
    const emptyFeeHint = region === 'eu' ? '€8' : '$8';
    const boardSpecs = [
      { k: '1 · PCB Color & Finish', v: 'Green · LeadFree HASL', tag: 'For Economic PCBA' },
      { k: '2 · PCB Assembly', v: 'Economic · Bottom Side · Qty 2' },
      { k: '3 · Assembly Remark (Advanced Options → Yes)', v: SEAT_REMARK, copy: SEAT_REMARK },
      { k: '4 · Product Description', v: 'Research\\Education\\DIY\\Entertainment' },
    ];
    groups[fab.name].extra =
      `<div class="files">` +
      `<b class="h">1. Main board — upload Gerber first, then set these options on JLCPCB</b>` +
      boardFiles(F) +
      specGrid(boardSpecs) +
      warnBox(
        'Before adding to cart:',
        `Click <b>NEXT</b> twice, upload the BOM + CPL files, and click <b>Process BOM &amp; CPL</b>. Manually tick the unchecked box for <code>P1–P4</code> (<code>C5221289</code>, pogo pins) so all <b>33 lines / 56 parts</b> are included (${esc(boardPriceHint)} for 2 boards; ${esc(emptyFeeHint)} means assembly is off).`,
      ) +
      `<div class="fr4-box">` +
      `<b class="h sub-flush">${UI_ICON.layers}<span>2. Add both bare FR4 battery boards to the same JLCPCB cart</span></b>` +
      `<p class="pf-note">Upload each zip as a separate bare-PCB order. JLCPCB defaults to 1.6 mm on every upload — change both boards to <b>0.6 mm</b>.</p>` +
      fileRow(`${FR4}${F}battery_floor-gerbers.zip`, 'Bare PCB #1 (no assembly)', 'Order as') +
      fileRow(`${FR4}${F}battery_lid-gerbers.zip`, 'Bare PCB #2 (no assembly)', 'Order as') +
      specGrid([
        { k: 'PCB Thickness (both boards)', v: '0.6 mm', tag: 'Change from 1.6 mm' },
        { k: 'Color & Assembly', v: 'Default Green · No assembly' },
      ]) +
      `</div>` +
      `</div>`;

    /* The shell: who makes it, what to order there, the price and the files. */
    const PRINTED = 'hardware/enclosure/exports/3d-printed/';
    const LASER = 'hardware/enclosure/exports/laser-cut/';
    const maker = (id: string, kind: Shell) =>
      MAKERS.find((m) => m.id === id && m.kind === kind) ??
      (MAKERS.find((m) => m.kind === kind) as Maker);
    let unquotedShell = false;
    const shellRow = (m: Maker, what: string, img: string, est: number | undefined, f: string) => {
      let price: string;
      let priceNum: number | undefined;
      if (m.own) price = m.kind === 'print' ? 'Your filament' : 'Your acrylic';
      else if (est != null) {
        priceNum = region === 'eu' ? est / USD_PER_EUR : est;
        total += priceNum;
        if (region === 'eu') converted = true;
        price = `${money(priceNum)}<small>estimate</small>`;
      } else {
        price = 'Quote<small>on upload</small>';
        unquotedShell = true;
      }
      const basis = !m.own && est != null && m.est ? ` Estimate: ${m.est.basis}.` : '';
      add(m.name, {
        own: m.own,
        price: priceNum,
        html: `<div class="prow">${thumb({ img })}<span><b>${esc(what)}</b><span class="d">${esc(m.how)}${m.where ? ` ${esc(m.where)}` : ''}${esc(basis)}</span>${m.url ? `<span class="links"><a class="act-link" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Open ${esc(m.name)} ${UI_ICON.ext}</a></span>` : ''}</span><span></span><span class="p">${price}</span></div>`,
      });
      groups[m.name].extra += f;
    };
    const filesBox = (title: string, rows: string) =>
      `<div class="files"><b class="h">${title}</b>${rows}</div>`;
    /* One line per printed part: its quantity and the file in each format. */
    const partFiles = (parts: PrintPart[], note: string) => {
      const rows = parts
        .map((pp) => {
          const base = `hardware/enclosure/exports/${pp.dir}/${F}${pp.file}`;
          const links = ['step', 'stl', '3mf']
            .map(
              (x) =>
                `<a href="${GH}${base}.${x}" target="_blank" rel="noopener noreferrer">${x.toUpperCase()}</a>`,
            )
            .join('');
          const qClass = pp.qty > 1 ? 'q multi' : 'q';
          const qText = pp.qty > 1 ? `SET QTY × ${pp.qty}` : `× ${pp.qty}`;
          return `<div class="pf"><code>${esc(pp.file)}</code><span class="${qClass}">${qText}</span><span class="fl">${links}</span></div>`;
        })
        .join('');
      return `<p class="pf-note">${esc(note)}</p><div class="pfs">${rows}</div>`;
    };
    /* Print services want one part per file; the zip holds every part once as STEP and STL,
       plus ORDER.txt with the quantities. */
    const serviceFiles = (m: Maker, zip: string, parts: PrintPart[], count: number) => {
      const multiParts = parts.filter((pp) => pp.qty > 1);
      const multis = multiParts.map((pp) => `<code>${esc(pp.file)}</code> (×${pp.qty})`);
      const multisPlain = multiParts.map((pp) => `${pp.file} ×${pp.qty}`).join(', ');
      return filesBox(
        'Files to upload',
        fileRow(
          zip,
          `${m.name}. Unzip and drag all ${count} files from step/ at once (or stl/, never both).`,
        ) +
          partFiles(
            parts,
            'Double-check every quantity — parts highlighted amber MUST be set to Qty 2:',
          ) +
          `<b class="h sub">Set AFTER uploading your STEP files</b>` +
          specGrid([
            { k: 'Technology', v: 'MJF (Nylon)', tag: 'Reset on upload' },
            { k: 'Material', v: 'PA12-HP Nylon (or PA12S)' },
            { k: 'Surface Finish', v: 'Yes → Dyeing → Dyed Black', tag: 'Skip Sanding' },
            { k: 'Quantities (default is 1!)', v: multisPlain, tag: 'SET QTY = 2' },
            { k: 'Thread / Desc', v: 'Thread: No · Plastic Enclosure' },
          ]) +
          warnBox(
            'Do not forget before checkout:',
            `1) Change <b>Qty from 1 → 2</b> on ${multis.join(' and ')} (JLC3DP defaults every uploaded file to Qty 1). 2) Uploading resets JLC3DP to SLA resin — switch back to <b>MJF PA12-HP Nylon</b> (SLA resin softens at 46 °C).`,
          ),
      );
    };

    if (st.shell === 'print') {
      const m = maker(st.pmaker, 'print');
      shellRow(
        m,
        m.own ? 'Shell, every part on one plate' : 'Shell, 8 printed pieces',
        '/images/v4/view-kit-thumb.jpg',
        m.est?.shell,
        m.own
          ? filesBox(
              'Files to print',
              fileRow(
                `${PRINTED}${F}print-plate.3mf`,
                'your slicer, every part at its quantity',
                'Open in',
              ) + partFiles(SHELL_PARTS, 'Or print single parts:'),
            )
          : serviceFiles(m, `${PRINTED}${F}shell-print-files.zip`, SHELL_PARTS, 7),
      );
    } else {
      const m = maker(st.lmaker, 'laser');
      const sheet = `${LASER}${F}laser-sheet.${m.file ?? 'svg'}`;
      const laserExtra = m.own
        ? filesBox(
            'File to cut',
            fileRow(
              sheet,
              'your laser. Blue hairlines cut, red ones engrave the optional logo. Parts span 213.1 × 195.6 mm (0.35 mm kerf).',
              'Open in',
            ),
          )
        : m.id === 'formulor'
          ? filesBox(
              'File to upload',
              fileRow(
                sheet,
                'Formulor (plate P2 auto-selects from the 213.1 × 195.6 mm drawing).',
              ) +
                `<b class="h sub">Choose on Formulor after upload</b>` +
                specGrid([
                  { k: 'Material', v: 'Acrylglas Spezial → Acrylglas GS matt' },
                  { k: 'Color', v: 'schwarz, opak, einseitig matt (9H01 SC)' },
                  { k: 'Thickness', v: '3 mm', tag: 'Confirm 2.8–3.2 mm' },
                  { k: 'Plate', v: 'P2 (384 × 384 mm)', tag: 'Auto-selected' },
                ]) +
                warnBox(
                  'Expected yellow warning:',
                  'Formulor flags 8 tiny 0.8 mm button bridges as open paths (non-blocking) — keep them, they hold the spare keys.',
                ),
            )
          : filesBox(
              'File to upload',
              fileRow(
                sheet,
                `${m.name}. 3 mm black matte cast acrylic (213.1 × 195.6 mm; confirm 2.8–3.2 mm thickness). Blue cuts, red engraves.`,
              ),
            );
      shellRow(
        m,
        'Acrylic case, one 3 mm sheet',
        '/images/v4/laser-sheet.jpg',
        m.est?.shell,
        laserExtra,
      );
      const s = maker(st.smaker, 'print');
      shellRow(
        s,
        '7 small printed pieces',
        '/images/v4/laser-kit.jpg',
        s.est?.small,
        s.own
          ? filesBox(
              'Files to print',
              fileRow(
                `${LASER}${F}laser-print-plate.3mf`,
                'your slicer, every part at its quantity',
                'Open in',
              ) + partFiles(ACRYLIC_PRINT_PARTS, 'Or print single parts:'),
            )
          : serviceFiles(s, `${LASER}${F}acrylic-files.zip`, ACRYLIC_PRINT_PARTS, 5),
      );
    }

    const SEPARATE_GROUP = region === 'eu' ? 'Separate local shops' : 'Any local shop';
    for (const p of PARTS as Part[]) {
      if (p.own && st.own.includes(p.own)) continue;
      if (p.sensor && p.sensor !== st.sensor) continue;
      if (p.shell && !p.shell.includes(st.shell as never)) continue;
      if (p.anyIn?.includes(region)) {
        const ex = p.shops.find((s) => s[region] != null);
        add(SEPARATE_GROUP, {
          own: true,
          html: `<div class="prow">${thumb(p)}<span><b>${esc(p.name)}</b><span class="d">${esc(p.anyD || p.d)}</span>${ex ? `<span class="links"><a href="${esc(ex.u[region])}" target="_blank" rel="noopener noreferrer">Example at ${esc(ex.s)} ${UI_ICON.ext}</a></span>` : ''}</span><span></span><span class="p">Any shop</span></div>`,
        });
        continue;
      }
      /* Default: the chosen distributor if it sells this part here, else the first regional shop, else any usable shop. */
      let def = p.shops.findIndex((o) => o.dist === st.dist && usable(o));
      if (def < 0) def = p.shops.findIndex((o) => o[region] != null && usable(o));
      if (def < 0) def = p.shops.findIndex(usable);
      if (def < 0) def = 0;
      const need = st.shell === 'laser' && p.needLaser ? p.needLaser : p.need;
      const i = chosenShop[p.id] ?? def;
      const o = p.shops[i];
      const pr = o.pending ? null : priceOf(o);
      const isPack = !!p.pack || o.s === 'ettinger.de';
      const qty = need && !isPack ? need : 1;
      const line = pr ? pr.v * qty : null;
      const sel =
        p.shops.length > 1
          ? `<select aria-label="Shop for ${esc(p.name)}" data-part="${p.id}">${p.shops.map((s, k) => `<option value="${k}"${k === i ? ' selected' : ''}${usable(s) ? '' : ' disabled'}>${esc(s.alt || s.s)}${usable(s) ? '' : ' (not in Europe)'}</option>`).join('')}</select>`
          : '<span></span>';
      const link = `<a href="${esc(o.u[region])}" target="_blank" rel="noopener noreferrer">Open at ${esc(o.s)} ${UI_ICON.ext}</a>`;
      const alt = p.shops
        .filter((s, k) => k !== i && s.s !== o.s && usable(s))
        .map(
          (s) =>
            `<a href="${esc(s.u[region])}" target="_blank" rel="noopener noreferrer">or ${esc(s.s)}</a>`,
        )
        .join('');
      let notes = '';
      if (region === 'eu' && p.euNote) notes += `<span class="warn">${esc(p.euNote)}</span>`;
      if (region === 'eu' && i !== def && o.euNo)
        notes += `<span class="warn">${esc(o.euNo)}</span>`;
      const warn = o.warn ?? p.warn;
      if (warn) notes += `<span class="warn">${esc(warn)}</span>`;
      if (region === 'us' && p.usNote) notes += `<span class="d">${esc(p.usNote)}</span>`;
      if (region === 'eu' && st.dist === 'mouser' && o.dist !== 'mouser') {
        const m = p.shops.find((s) => s.dist === 'mouser');
        if (m?.euNo)
          notes += `<span class="d">${esc(m.euNo)}, so it comes from ${esc(o.s)}.</span>`;
      }
      let priceHtml: string;
      if (line == null || !pr) priceHtml = '<span class="pending">Price to come</span>';
      else {
        const unit = pr.v;
        priceHtml =
          money(line) +
          (isPack
            ? '<small>pack of 100</small>'
            : qty > 1
              ? `<small>${qty} × ${money(unit)}</small>`
              : pr.conv
                ? '<small>converted</small>'
                : '');
        total += line;
        if (pr.conv) converted = true;
      }
      const groupName = p.separateIn?.includes(region) ? SEPARATE_GROUP : o.s;
      const csvItem =
        (o.s === 'DigiKey' || o.s === 'Mouser') && o.mpn
          ? {
              qty: o.minQty ?? qty,
              mpn: o.mpn,
              dkPn: o.dkPn ?? '',
              ref: (o.n || p.name).slice(0, 22),
            }
          : undefined;
      add(
        groupName,
        {
          price: line,
          pending: !!o.pending,
          html: `<div class="prow">${thumb(p)}<span><b>${need ? `${need}× ` : ''}${esc(o.n || p.name)}</b><span class="d">${esc(o.d || p.d)}</span>${notes}<span class="links">${link}${alt}</span></span>${sel}<span class="p">${priceHtml}</span></div>`,
        },
        csvItem,
      );
    }

    let html = '';
    let shops = 0;
    const isJlc = (n: string) => n === 'JLCPCB' || n === 'JLC3DP';
    const isSeparate = (n: string) => n === 'Separate local shops' || n === 'Any local shop';
    const shopRank = (n: string) => {
      if (n === 'JLCPCB') return 0;
      if (n === 'JLC3DP') return 1;
      if (n === 'My 3D printer' || n === 'My laser cutter' || n === 'Formulor' || n === 'Ponoko')
        return 2;
      if (n === 'DigiKey' || n === 'Mouser') return 3;
      if (n === 'BuyDisplay') return 4;
      if (n === 'ettinger.de') return 5;
      if (isSeparate(n)) return 7;
      return 6;
    };
    order.sort((a, b) => shopRank(a) - shopRank(b));

    const renderShop = (name: string, inBundle: boolean) => {
      const g = groups[name];
      const sub = g.rows.reduce((a, r) => a + (r.price || 0), 0);
      let badge = '';
      let tip = '';
      let action = '';
      if (!inBundle && isJlc(name)) {
        badge = `<span class="badge-cart">${UI_ICON.cart}<span>Combined JLC cart</span></span>`;
      }
      if (name === 'ettinger.de') {
        tip =
          '<div class="shop-tip">Ettinger sells in packs of 100 (great for multiple builds). Building one camera? You can also grab these exact DIN metric sizes in small packs from a local hardware store, eBay, or Amazon.</div>';
      } else if (name === 'DigiKey' && g.csv.length > 0) {
        const lines = [
          'Quantity,Manufacturer Part Number,DigiKey Part Number,Customer Reference',
          ...g.csv.map((c) => [c.qty, c.mpn, c.dkPn, c.ref].map(csvCell).join(',')),
        ];
        lastCsv.DigiKey = {
          filename: 'diy-thermocam-v4-digikey.csv',
          content: `${lines.join('\n')}\n`,
        };
        action = `<button type="button" class="mini-btn" data-csv="DigiKey">${UI_ICON.download}<span>Download CSV</span></button>`;
        const dkHost = region === 'eu' ? 'digikey.de' : 'digikey.com';
        const smallOrderNote =
          sub > 0 && sub < 25
            ? ' <b>Small order?</b> These are standard hardware parts (2×20 2.54 mm / 8.5 mm header, DIN 125 nylon washers M2 × 0.3 mm &amp; M2.5 × 0.5 mm, 1/4"-20 hex nut) — you can also grab them locally (Reichelt, BerryBase, eBay or Amazon) to skip DigiKey shipping.'
            : '';
        tip = `<div class="shop-tip">Upload this CSV in your ${dkHost} Cart (<b>Upload a File</b>) or <b>myLists</b> to add all ${g.csv.length} parts at once — no login needed.${smallOrderNote}</div>`;
      } else if (name === 'Mouser' && g.csv.length > 0) {
        const lines = [
          'Manufacturer Part Number,Quantity,Customer Part Number',
          ...g.csv.map((c) => [c.mpn, c.qty, c.ref].map(csvCell).join(',')),
        ];
        lastCsv.Mouser = {
          filename: 'diy-thermocam-v4-mouser.csv',
          content: `${lines.join('\n')}\n`,
        };
        action = `<button type="button" class="mini-btn" data-csv="Mouser">${UI_ICON.download}<span>Download CSV</span></button>`;
        const mUrl = region === 'eu' ? 'https://www.mouser.de/Bom/' : 'https://www.mouser.com/Bom/';
        tip = `<div class="shop-tip">Upload this CSV in <a href="${mUrl}" target="_blank" rel="noopener noreferrer">Mouser BOM Tool</a> (free My Mouser login required).</div>`;
      } else if (name === 'Separate local shops') {
        tip =
          '<div class="shop-tip">Air-freight rules block DigiKey and Mouser from shipping standalone LiPo cells to Europe, so grab the battery, microSD card and USB-C cable locally.</div>';
      } else if (name === 'Any local shop') {
        badge = '<span class="n">Not in the total</span>';
      }
      return `<section class="shop" aria-label="${esc(name)}"><div class="shop-h"><h3>${esc(name)}</h3><span class="n">${g.rows.length}${g.rows.length === 1 ? ' item' : ' items'}</span>${badge}<span class="shop-r">${action}${sub ? `<span class="st">${money(sub)}</span>` : ''}</span></div>${tip}${g.rows.map((r) => r.html).join('')}${g.extra || ''}</section>`;
    };

    const jlcShops = order.filter(isJlc);
    const otherShops = order.filter((n) => !isJlc(n));
    if (jlcShops.length > 1) {
      shops++;
      const jlcSub = jlcShops.reduce(
        (sum, n) => sum + groups[n].rows.reduce((a, r) => a + (r.price || 0), 0),
        0,
      );
      html += `<div class="jlc-bundle" role="region" aria-label="JLC Combined Cart"><div class="jlc-bundle-h"><span class="jlc-bundle-t">${UI_ICON.cart}<span>JLC Combined Cart</span></span><span class="badge-cart"><span>1 checkout · 1 shipping</span></span><span class="jlc-bundle-sub">${esc(jlcShops.join(' + '))}</span><span class="st">${money(jlcSub)}</span></div>${jlcShops.map((n) => renderShop(n, true)).join('')}</div>`;
    } else if (jlcShops.length === 1) {
      if (!groups[jlcShops[0]].rows.every((r) => r.own || r.pending)) shops++;
      html += renderShop(jlcShops[0], false);
    }
    for (const name of otherShops) {
      const g = groups[name];
      if (!g.rows.every((r) => r.own || r.pending)) shops++;
      html += renderShop(name, false);
    }
    (orders as HTMLElement).innerHTML =
      html || '<div class="empty">Nothing to buy. You have every part.</div>';
    (totalEl as HTMLElement).textContent = money(total);
    (plusEl as HTMLElement).textContent =
      `${shops} ${shops === 1 ? 'checkout' : 'checkouts'}${jlcShops.length > 1 ? ' (JLC combined)' : ''} · includes 2-board JLCPCB minimum${unquotedShell ? ' · plus shell quote on upload' : ''}${converted ? ` · converted at €1 = $${USD_PER_EUR.toFixed(2)}` : ''}`;
    for (const s of (orders as HTMLElement).querySelectorAll<HTMLSelectElement>(
      'select[data-part]',
    )) {
      s.addEventListener('change', () => {
        const id = s.getAttribute('data-part') as string;
        chosenShop[id] = Number(s.value);
        render();
        (orders as HTMLElement)
          .querySelector<HTMLSelectElement>(`select[data-part="${id}"]`)
          ?.focus();
      });
    }
    for (const btn of (orders as HTMLElement).querySelectorAll<HTMLButtonElement>(
      'button[data-csv]',
    )) {
      btn.addEventListener('click', () => {
        const key = btn.dataset.csv ?? '';
        const item = lastCsv[key];
        if (!item) return;
        triggerDownload(item.filename, item.content);
        (statusEl as HTMLElement).textContent = `Downloaded ${item.filename}.`;
      });
    }
    for (const btn of (orders as HTMLElement).querySelectorAll<HTMLButtonElement>(
      'button[data-copy-text]',
    )) {
      btn.addEventListener('click', () => {
        const val = btn.dataset.copyText ?? '';
        if (!val) return;
        const done = () => {
          btn.innerHTML = `${UI_ICON.check}<span>Copied</span>`;
          setTimeout(() => {
            btn.innerHTML = `${UI_ICON.copy}<span>Copy</span>`;
          }, 1800);
        };
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(val).then(done, () => {});
      });
    }
  }

  const V3_PARTS = ['teensy', 'lepton', 'breakout', 'adapter', 'display', 'm25standoffs', 'sd'];
  const v3Preset = document.getElementById('v3-preset') as HTMLInputElement | null;
  const syncV3Preset = () => {
    if (!v3Preset) return;
    const checked = new Set(
      [...form.querySelectorAll<HTMLInputElement>('input[name="own"]:checked')].map((i) => i.value),
    );
    v3Preset.checked = V3_PARTS.every((v) => checked.has(v));
  };

  form.addEventListener('change', (e) => {
    statusEl.textContent = '';
    const target = e.target as HTMLInputElement;
    if (target === v3Preset) {
      for (const inp of form.querySelectorAll<HTMLInputElement>('input[name="own"]')) {
        if (V3_PARTS.includes(inp.value)) inp.checked = v3Preset.checked;
      }
    } else if (target.name === 'own') {
      syncV3Preset();
    }
    if (target.name === 'dist') chosenShop = {};
    render();
  });
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="cur"]')) {
    r.addEventListener('change', () => {
      if (!r.checked) return;
      region = r.value as Region;
      chosenShop = {};
      statusEl.textContent = '';
      render();
    });
  }
  document.getElementById('reset')?.addEventListener('click', () => {
    form.reset();
    chosenShop = {};
    statusEl.textContent = '';
    render();
  });
  document.getElementById('copy')?.addEventListener('click', () => {
    const text = [...orders.querySelectorAll('.shop')]
      .map((s) => {
        const head = s.querySelector('h3')?.textContent ?? '';
        const rows = [...s.querySelectorAll('.prow')].map((r) => {
          const b = r.querySelector('b');
          const a = r.querySelector<HTMLAnchorElement>('.links a');
          const p = r.querySelector('.p');
          const price = p?.firstChild?.textContent ?? '';
          return `- ${b?.textContent ?? ''}${price ? `, ${price}` : ''}${a ? `\n  ${a.href}` : ''}`;
        });
        const fl = [
          ...[...s.querySelectorAll('.file')].map(
            (x) =>
              `  file: ${x.querySelector('code')?.textContent ?? ''} ${x.querySelector<HTMLAnchorElement>('a')?.href ?? ''}`,
          ),
          ...[...s.querySelectorAll('.pf')].map(
            (x) =>
              `  part: ${x.querySelector('code')?.textContent ?? ''} ${x.querySelector('.q')?.textContent ?? ''} ${x.querySelector<HTMLAnchorElement>('a')?.href ?? ''}`,
          ),
        ];
        return `${head}\n${rows.join('\n')}${fl.length ? `\n${fl.join('\n')}` : ''}`;
      })
      .join('\n\n');
    const done = (ok: boolean) => {
      statusEl.textContent = ok
        ? 'Copied the list.'
        : "Couldn't copy here. Select the list and copy it by hand.";
    };
    const legacy = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      document.body.removeChild(ta);
      done(ok);
    };
    if (navigator.clipboard?.writeText)
      navigator.clipboard.writeText(text).then(() => done(true), legacy);
    else legacy();
  });
  render();
}
