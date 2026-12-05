/**
 * The alarm's "Play a sound": two short beeps made with WebAudio, so no sound file ships.
 * Fails quietly where audio is unavailable.
 */

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  const Ctor =
    globalThis.AudioContext ??
    (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return ctx;
}

/**
 * Opens the audio output during a click (saving a sound alarm), since web views only let a page
 * start sound after the person interacted with it.
 */
export function primeAlarmTone(): void {
  try {
    context();
  } catch {
    // No audio here; the alarm still logs and shows.
  }
}

export function playAlarmTone(): void {
  try {
    const ctx = context();
    if (!ctx) return;
    const start = ctx.currentTime + 0.01;
    for (const [at, freq] of [
      [0, 880],
      [0.18, 1175],
    ] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start + at);
      gain.gain.exponentialRampToValueAtTime(0.25, start + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.15);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start + at);
      osc.stop(start + at + 0.16);
    }
  } catch {
    // No audio device or a blocked context: the alarm still logs and shows.
  }
}
