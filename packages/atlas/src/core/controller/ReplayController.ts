import type { EngineOrchestrator } from "../engine/EngineOrchestrator.js";
import type { ReplayState } from "../types.js";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Replay surface: a cursor over the loaded bars. Playback timing comes later. */
export class ReplayController {
  private active = false;
  private index = 0;

  constructor(private readonly orchestrator: EngineOrchestrator) {}

  start(index = 0): this {
    this.active = true;
    this.index = clamp(Math.trunc(index), 0, this.lastIndex());
    this.changed();
    return this;
  }

  stop(): this {
    if (!this.active) return this;
    this.active = false;
    this.changed();
    return this;
  }

  step(delta = 1): this {
    if (!this.active) return this;
    this.index = clamp(this.index + Math.trunc(delta), 0, this.lastIndex());
    this.changed();
    return this;
  }

  seek(index: number): this {
    this.index = clamp(Math.trunc(index), 0, this.lastIndex());
    this.changed();
    return this;
  }

  state(): ReplayState {
    return { active: this.active, index: this.index };
  }

  private lastIndex(): number {
    return Math.max(0, this.orchestrator.bars.length - 1);
  }

  private changed(): void {
    this.orchestrator.emit("replay:changed", { state: this.state() });
  }
}
