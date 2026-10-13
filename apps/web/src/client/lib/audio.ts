/**
 * Alert sound engine (Web Audio API).
 *
 * Pre-decodes the shipped CC0 sound files into AudioBuffers so playback is
 * instant. Falls back to a soft two-partial bell if an asset can't be loaded.
 * Browsers keep the AudioContext suspended until a user gesture — we hook the
 * first pointer / key event to unlock + preload.
 */

import type { AlertSound } from "../../server/alerts/types.js";
import { usePrefsStore } from "../stores/prefs-store.js";

const SOUND_FILES: Record<Exclude<AlertSound, "none">, string> = {
  glass: "/sounds/glass.mp3",
  bell: "/sounds/bell.mp3",
  chord: "/sounds/chord.mp3",
  pulse: "/sounds/pulse.mp3",
};

const VOLUME_KEY = "terminal:alerts:volume";
const MIN_GAP_MS = 150;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const buffers = new Map<string, AudioBuffer>();
const loading = new Map<string, Promise<AudioBuffer | null>>();
let lastPlayAt = 0;
let unlockInstalled = false;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = getVolume();
    master.connect(ctx.destination);
  }
  return ctx;
}

export function getVolume(): number {
  try {
    const prefVol = usePrefsStore.getState().settings.alertVolume;
    if (typeof prefVol === "number" && Number.isFinite(prefVol)) {
      return Math.min(1, Math.max(0, prefVol));
    }
  } catch {}
  if (typeof localStorage === "undefined") return 0.8;
  const raw = Number(localStorage.getItem(VOLUME_KEY));
  return Number.isFinite(raw) && localStorage.getItem(VOLUME_KEY) !== null
    ? Math.min(1, Math.max(0, raw))
    : 0.8;
}

export function setVolume(v: number): void {
  const clamped = Math.min(1, Math.max(0, v));
  try {
    localStorage.setItem(VOLUME_KEY, String(clamped));
  } catch {
    /* storage unavailable */
  }
  if (master) master.gain.value = clamped;
}

async function loadBuffer(sound: Exclude<AlertSound, "none">): Promise<AudioBuffer | null> {
  const cached = buffers.get(sound);
  if (cached) return cached;
  const inflight = loading.get(sound);
  if (inflight) return inflight;

  const c = getCtx();
  if (!c) return null;
  const p = (async () => {
    try {
      const res = await fetch(SOUND_FILES[sound]);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await c.decodeAudioData(await res.arrayBuffer());
      buffers.set(sound, buf);
      return buf;
    } catch (err) {
      console.warn(`[audio] failed to load "${sound}":`, err);
      return null;
    } finally {
      loading.delete(sound);
    }
  })();
  loading.set(sound, p);
  return p;
}

/** Fetch + decode every sound. Safe to call repeatedly. */
export async function preloadAlertSounds(): Promise<void> {
  await Promise.all(
    (Object.keys(SOUND_FILES) as Array<Exclude<AlertSound, "none">>).map((s) => loadBuffer(s)),
  );
}

/** Unlock audio on the first user gesture and preload assets. */
export function installAudioUnlock(): void {
  if (unlockInstalled || typeof window === "undefined") return;
  unlockInstalled = true;
  const unlock = () => {
    const c = getCtx();
    if (c && c.state === "suspended") void c.resume();
    void preloadAlertSounds();
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
}

/** Soft bell: fundamental + inharmonic partial, exponential decay. */
function synthBell(c: AudioContext, out: AudioNode): void {
  const t0 = c.currentTime;
  const partials: Array<[number, number, number]> = [
    [880, 0.5, 0.9],
    [1318.5, 0.25, 0.7],
    [2217, 0.1, 0.45],
  ];
  for (const [freq, gain, decay] of partials) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
    osc.connect(g).connect(out);
    osc.start(t0);
    osc.stop(t0 + decay + 0.05);
  }
}

export async function playAlertSound(sound: AlertSound): Promise<void> {
  if (sound === "none") return;
  const now = performance.now();
  if (now - lastPlayAt < MIN_GAP_MS) return;
  lastPlayAt = now;

  const c = getCtx();
  if (!c || !master) return;
  if (c.state === "suspended") {
    try {
      await c.resume();
    } catch {
      return; // still locked: no gesture yet
    }
  }
  const buf = buffers.get(sound) ?? (await loadBuffer(sound));
  if (buf) {
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(master);
    src.start();
    return;
  }
  synthBell(c, master);
}

/** Preview helper for the sound picker (ignores the anti-spam gap). */
export function previewAlertSound(sound: AlertSound): void {
  lastPlayAt = 0;
  void playAlertSound(sound);
}
