/** Deterministic replay cursor. Playback timing is owned by the shell, not the chart. */

import type { Bar } from "./types.js";

export interface ReplaySnapshot {
  cursor: number;
  length: number;
  playing: boolean;
  speed: number;
  time: number | null;
  atEnd: boolean;
}

export class ReplayController {
  readonly sourceBars: readonly Bar[];
  cursor: number;
  playing = false;
  speed = 1;

  constructor(bars: readonly Bar[], cursor?: number) {
    this.sourceBars = bars;
    this.cursor = Math.max(0, Math.min(cursor ?? bars.length - 1, Math.max(0, bars.length - 1)));
  }

  get length(): number {
    return this.sourceBars.length;
  }

  get bars(): Bar[] {
    if (!this.sourceBars.length) return [];
    return this.sourceBars.slice(0, this.cursor + 1);
  }

  get current(): Bar | null {
    return this.sourceBars[this.cursor] ?? null;
  }

  get atEnd(): boolean {
    return this.cursor >= this.sourceBars.length - 1;
  }

  seek(index: number): ReplaySnapshot {
    this.cursor = Math.max(0, Math.min(Math.floor(index), Math.max(0, this.sourceBars.length - 1)));
    if (this.atEnd) this.playing = false;
    return this.snapshot();
  }

  seekToTime(time: number): ReplaySnapshot {
    let best = 0;
    for (let index = 0; index < this.sourceBars.length; index += 1) {
      const bar = this.sourceBars[index];
      if (!bar) continue;
      if (bar.t <= time) best = index;
      else break;
    }
    return this.seek(best);
  }

  step(delta = 1): ReplaySnapshot {
    return this.seek(this.cursor + delta);
  }

  setPlaying(playing: boolean): ReplaySnapshot {
    this.playing = playing && !this.atEnd;
    return this.snapshot();
  }

  setSpeed(speed: number): ReplaySnapshot {
    this.speed = Math.max(0.1, Math.min(16, Number.isFinite(speed) ? speed : 1));
    return this.snapshot();
  }

  snapshot(): ReplaySnapshot {
    return {
      cursor: this.cursor,
      length: this.sourceBars.length,
      playing: this.playing,
      speed: this.speed,
      time: this.current?.t ?? null,
      atEnd: this.atEnd,
    };
  }
}
