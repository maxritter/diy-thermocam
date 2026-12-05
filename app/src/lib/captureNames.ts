/**
 * Capture names: "Kitchen 001", "Kitchen 002", … instead of the date and time. Twin of Rust's
 * `captures::clean_capture_name` and `next_numbered_stem`, so the next name Studio shows is the
 * name Rust writes, and the browser preview names its captures the same way.
 */

export const MAX_NAME_CHARS = 60;

/** A typed name made safe for a file name on every system; "" when nothing usable is left. */
export function cleanCaptureName(name: string): string {
  const mapped = Array.from(name)
    .map((c) => {
      const code = c.codePointAt(0) ?? 0;
      const control = code < 0x20 || (code >= 0x7f && code <= 0x9f);
      return control || '/\\:*?"<>|'.includes(c) ? " " : c;
    })
    .join("");
  const collapsed = mapped.split(/\s+/).filter(Boolean).join(" ");
  const trimmed = collapsed.replace(/^[. ]+|[. ]+$/g, "");
  const short = Array.from(trimmed)
    .slice(0, MAX_NAME_CHARS)
    .join("")
    .replace(/[. ]+$/, "");
  const upper = short.toUpperCase();
  const reserved = ["CON", "PRN", "AUX", "NUL"].includes(upper) || /^(COM|LPT)\d$/.test(upper);
  return reserved ? `${short} capture` : short;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** `YYYYMMDDHHMMSS` in local time: the name a capture gets without a capture name. */
export function captureStamp(d: Date): string {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}

/** The stem the next capture gets: "Kitchen 004", or the time when no usable name is set. */
export function nextCaptureStem(
  existing: readonly string[],
  name: string | null,
  now: Date,
): string {
  const clean = cleanCaptureName(name ?? "");
  return clean ? nextNumberedStem(existing, clean) : captureStamp(now);
}

/** "<name> 004": the number after the highest one among `existing` file or folder names. */
export function nextNumberedStem(existing: readonly string[], name: string): string {
  const prefix = `${name} `.toLowerCase();
  let highest = 0;
  for (const file of existing) {
    const f = file.toLowerCase();
    if (!f.startsWith(prefix)) continue;
    const rest = f.slice(prefix.length);
    const digits = /^\d+/.exec(rest)?.[0] ?? "";
    const after = rest.slice(digits.length);
    if (digits && (after === "" || after.startsWith(".") || after.startsWith("-"))) {
      highest = Math.max(highest, Number(digits));
    }
  }
  return `${name} ${String(highest + 1).padStart(3, "0")}`;
}
