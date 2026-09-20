/**
 * Synthesised alert sounds — Web Audio API only, no audio files in the
 * extension bundle. Mirrors the four families in terminal-data's
 * `lib/audio.ts` so users moving between the two hear the same beeps.
 *
 * Each `playBeep(...)` call is fire-and-forget. The shared `AudioContext`
 * is created lazily on the first call (autoplay policy: contexts can't
 * exist before a user gesture), then reused.
 */

import type { AlertSound } from "@terminal/shared";

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (sharedCtx !== null) return sharedCtx;
  const Ctx =
    (window as unknown as { AudioContext?: typeof AudioContext })
      .AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (Ctx === undefined) return null;
  try {
    sharedCtx = new Ctx();
  } catch {
    sharedCtx = null;
  }
  return sharedCtx;
}

/**
 * Play one of the synthesised beep families. `none` is a silent no-op so
 * callers don't have to special-case it in the alert-fired handler.
 */
export function playBeep(type: AlertSound | undefined): void {
  if (type === undefined || type === "none") return;
  const ctx = getCtx();
  if (ctx === null) return;
  const now = ctx.currentTime;

  // Resume autoplay-suspended contexts on the user-gesture-driven side
  // (alert preview button); SW-driven plays stay suspended which is fine —
  // the sidepanel gets the message and replays.
  if (ctx.state === "suspended") {
    void ctx.resume();
  }

  switch (type) {
    case "beep":
      tone(ctx, { freq: 880, duration: 0.2, gain: 0.12, type: "sine" });
      return;

    case "buzzer":
      tone(ctx, { freq: 150, duration: 0.5, gain: 0.1, type: "sawtooth" });
      return;

    case "digital":
      // Triple short square-wave beeps spaced ~120 ms apart.
      tone(ctx, { freq: 1320, duration: 0.07, gain: 0.1, type: "square", at: now });
      tone(ctx, { freq: 1320, duration: 0.07, gain: 0.1, type: "square", at: now + 0.12 });
      tone(ctx, { freq: 1320, duration: 0.07, gain: 0.1, type: "square", at: now + 0.24 });
      return;

    case "chime": {
      // Harmonic stack — fundamentals + overtones, gentle bell-like decay.
      const harmonics = [440, 880, 1320, 1760];
      for (const f of harmonics) {
        tone(ctx, {
          freq: f,
          duration: 0.55,
          gain: 0.06,
          type: "sine",
          at: now,
        });
      }
      return;
    }
  }
}

/** Single oscillator + gain envelope. Helper for the families above. */
function tone(
  ctx: AudioContext,
  opts: {
    freq: number;
    duration: number;
    gain: number;
    type: OscillatorType;
    /** Absolute audio context time. Defaults to `ctx.currentTime`. */
    at?: number;
  },
): void {
  const start = opts.at ?? ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.freq, start);
  gain.gain.setValueAtTime(opts.gain, start);
  // Exponential decay so the tone tapers cleanly instead of clicking.
  gain.gain.exponentialRampToValueAtTime(0.0001, start + opts.duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + opts.duration);
}

/** Friendly labels for the alert-create dialog. */
export const ALERT_SOUND_OPTIONS: ReadonlyArray<{
  value: AlertSound;
  label: string;
}> = [
  { value: "none", label: "Silent" },
  { value: "beep", label: "Beep" },
  { value: "buzzer", label: "Buzzer" },
  { value: "digital", label: "Digital" },
  { value: "chime", label: "Chime" },
];
