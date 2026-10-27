/** One-frame scheduler that coalesces render requests into one callback. */
export class Scheduler {
  private handle = 0;
  private scheduled = false;

  constructor(private readonly callback: () => void) {}

  schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    this.handle = requestFrame(() => {
      this.scheduled = false;
      this.handle = 0;
      this.callback();
    });
  }

  /** Run the scheduled frame immediately. */
  flush(): void {
    if (!this.scheduled) return;
    cancelFrame(this.handle);
    this.scheduled = false;
    this.handle = 0;
    this.callback();
  }

  cancel(): void {
    if (this.scheduled) cancelFrame(this.handle);
    this.scheduled = false;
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
