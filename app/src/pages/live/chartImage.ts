/**
 * Save PNG… for a chart: the legend above the drawn chart (lines, grid, markers), at twice the
 * screen size, on the card's own background. Theme colors are resolved, so the file looks like
 * the screen without the app's stylesheet.
 */

const STYLE_PROPS = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "display",
  "visibility",
] as const;

export interface LegendEntry {
  label: string;
  color: string;
}

function resolveColor(color: string, host: Element): string {
  const probe = document.createElement("span");
  probe.style.color = color;
  host.appendChild(probe);
  const out = getComputedStyle(probe).color;
  probe.remove();
  return out;
}

function inlineStyles(source: SVGSVGElement): SVGSVGElement {
  const clone = source.cloneNode(true) as SVGSVGElement;
  const from = [source, ...source.querySelectorAll("*")];
  const to = [clone, ...clone.querySelectorAll("*")];
  from.forEach((el, i) => {
    const cs = getComputedStyle(el);
    const target = to[i] as SVGElement;
    const decl = STYLE_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";");
    target.setAttribute("style", decl);
  });
  // Focus rings and hit areas are for the screen only.
  for (const hit of clone.querySelectorAll(".hit")) hit.remove();
  return clone;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The chart couldn’t be drawn"));
    img.src = url;
  });
}

/** The chart in `svg` with `legend` above it, as PNG bytes. */
export async function chartPng(
  svg: SVGSVGElement,
  legend: readonly LegendEntry[],
  scale = 2,
): Promise<Uint8Array> {
  const box = svg.getBoundingClientRect();
  const w = Math.max(1, Math.round(box.width));
  const h = Math.max(1, Math.round(box.height));
  const card = svg.closest(".st-card") ?? svg.parentElement ?? document.body;
  const cardStyle = getComputedStyle(card);
  const pad = 14;
  const legendH = legend.length > 0 ? 24 : 0;

  const clone = inlineStyles(svg);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(w));
  clone.setAttribute("height", String(h));
  const text = new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml;charset=utf-8" }));

  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = (w + pad * 2) * scale;
    canvas.height = (h + legendH + pad * 2) * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("The chart couldn’t be drawn");
    ctx.scale(scale, scale);
    ctx.fillStyle = cardStyle.backgroundColor || "#ffffff";
    ctx.fillRect(0, 0, w + pad * 2, h + legendH + pad * 2);

    let x = pad;
    ctx.font = `12px ${cardStyle.fontFamily}`;
    ctx.textBaseline = "middle";
    const muted = resolveColor("var(--tc-text-muted)", card);
    for (const l of legend) {
      ctx.fillStyle = resolveColor(l.color, card);
      ctx.fillRect(x, pad + 7, 10, 3);
      x += 15;
      ctx.fillStyle = muted;
      ctx.fillText(l.label, x, pad + 9);
      x += ctx.measureText(l.label).width + 12;
    }
    ctx.drawImage(img, pad, pad + legendH, w, h);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("The chart couldn’t be drawn");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** "chart 2026-12-05 14-02-22.png". */
export function chartFileName(at = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `chart ${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())} ${p(at.getHours())}-${p(at.getMinutes())}-${p(at.getSeconds())}.png`;
}
