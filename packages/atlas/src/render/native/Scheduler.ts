/** One-frame rAF scheduler. Coalesces any number of requests into one paint. */
export class Scheduler {
  private handle = 0;
  private pending = false;

  constructor(private readonly callback: () => void) {}

  get scheduled(): boolean {
    return this.pending;
  }

  schedule(): void {
    if (this.pending) return;
    this.pending = true;
    this.handle = requestFrame(() => {
      this.pending = false;
      this.handle = 0;
      this.callback();
    });
  }

  cancel(): void {
    if (!this.pending) return;
    cancelFrame(this.handle);
    this.pending = false;
    this.handle = 0;
  }
}

function requestFrame(callback: () => void): number {
  if (typeof requestAnimationFrame === "function") {
    return requestAnimationFrame(() => callback());
  }
  return setTimeout(callback, 16) as unknown as number;
}

function cancelFrame(id: number): void {
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
  else clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
}
