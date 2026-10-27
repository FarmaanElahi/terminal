/** One-frame scheduler that coalesces a set of tasks into one callback. */
export class Scheduler<T> {
  private handle = 0;
  private scheduled = false;
  private readonly pending = new Set<T>();

  constructor(private readonly callback: (tasks: ReadonlySet<T>) => void) {}

  schedule(task: T): void {
    this.pending.add(task);
    if (this.scheduled) return;
    this.scheduled = true;
    this.handle = requestFrame(() => {
      this.scheduled = false;
      this.handle = 0;
      this.run();
    });
  }

  /** Run the pending tasks immediately, regardless of the scheduled frame. */
  flush(): void {
    if (!this.scheduled && this.pending.size === 0) return;
    if (this.scheduled) {
      cancelFrame(this.handle);
      this.scheduled = false;
      this.handle = 0;
    }
    this.run();
  }

  cancel(): void {
    if (this.scheduled) cancelFrame(this.handle);
    this.scheduled = false;
    this.handle = 0;
    this.pending.clear();
  }

  private run(): void {
    if (this.pending.size === 0) return;
    const tasks = new Set(this.pending);
    this.pending.clear();
    this.callback(tasks);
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
