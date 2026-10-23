import type { AlertKeyValueStorage, LocalAlertWireMessage, AlertChannel } from "./contracts.js";

export interface LocalLeaderElectionOptions {
  storage: AlertKeyValueStorage;
  channel?: AlertChannel | null;
  owner: string;
  key?: string;
  leaseMs?: number;
  renewMs?: number;
  now?: () => number;
  onLeader?: () => void;
  onFollower?: () => void;
  /** Called when another tab claims leadership; useful for diagnostics. */
  onMessage?: (message: LocalAlertWireMessage) => void;
}

interface LeaderLock {
  owner: string;
  token: string;
  expiresAt: number;
}

function parseLock(raw: string | null): LeaderLock | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<LeaderLock>;
    if (typeof value.owner !== "string" || typeof value.token !== "string" || typeof value.expiresAt !== "number") {
      return null;
    }
    return { owner: value.owner, token: value.token, expiresAt: value.expiresAt };
  } catch {
    return null;
  }
}

/**
 * Best-effort single-evaluator election over localStorage. Every tab renews a
 * lease; an expired lease can be claimed by another tab and a fencing token
 * makes the newest lease win. Deterministic event ids still protect delivery if
 * two tabs briefly overlap during a claim.
 */
export class LocalLeaderElection {
  readonly owner: string;
  private readonly storage: AlertKeyValueStorage;
  private readonly channel: AlertChannel | null;
  private readonly key: string;
  private readonly leaseMs: number;
  private readonly renewMs: number;
  private readonly now: () => number;
  private readonly onLeader: () => void;
  private readonly onFollower: () => void;
  private readonly onMessage?: (message: LocalAlertWireMessage) => void;
  private timer: ReturnType<typeof setInterval> | null = null;
  private leader = false;
  private stopped = true;
  private readonly onChannelMessage = (event: { data: unknown }) => {
    const message = event.data as LocalAlertWireMessage | null;
    if (!message || typeof message !== "object" || typeof message.type !== "string") return;
    this.onMessage?.(message);
    if (message.type === "leader" && message.sender !== this.owner) {
      const lock = parseLock(this.storage.getItem(this.key));
      if (lock && lock.owner !== this.owner && lock.expiresAt > this.now()) this.setLeader(false);
    }
  };

  constructor(options: LocalLeaderElectionOptions) {
    this.owner = options.owner;
    this.storage = options.storage;
    this.channel = options.channel ?? null;
    this.key = options.key ?? "terminal.alerts.v1.leader";
    this.leaseMs = Math.max(2_000, options.leaseMs ?? 8_000);
    this.renewMs = Math.max(500, options.renewMs ?? Math.floor(this.leaseMs / 3));
    this.now = options.now ?? Date.now;
    this.onLeader = options.onLeader ?? (() => {});
    this.onFollower = options.onFollower ?? (() => {});
    this.onMessage = options.onMessage;
    this.channel?.addEventListener("message", this.onChannelMessage);
  }

  isLeader(): boolean {
    return this.leader;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.tick();
    this.timer = setInterval(() => this.tick(), this.renewMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const lock = parseLock(this.storage.getItem(this.key));
    if (lock?.owner === this.owner) {
      try {
        this.storage.removeItem(this.key);
      } catch {
        // Storage can be unavailable; the lease still expires.
      }
    }
    this.setLeader(false);
    this.channel?.removeEventListener("message", this.onChannelMessage);
  }

  /** One election round. Public so tests do not depend on wall-clock timers. */
  tick(): void {
    if (this.stopped) return;
    const now = this.now();
    const current = parseLock(this.storage.getItem(this.key));
    if (current && current.owner !== this.owner && current.expiresAt > now) {
      this.setLeader(false);
      return;
    }
    const token = `${this.owner}:${now}:${Math.random().toString(36).slice(2, 8)}`;
    try {
      this.storage.setItem(
        this.key,
        JSON.stringify({ owner: this.owner, token, expiresAt: now + this.leaseMs }),
      );
    } catch {
      this.setLeader(false);
      return;
    }
    const verified = parseLock(this.storage.getItem(this.key));
    if (verified?.owner === this.owner) {
      const becameLeader = !this.leader;
      this.setLeader(true);
      if (becameLeader) {
        this.channel?.postMessage({ type: "leader", sender: this.owner });
      }
    } else {
      this.setLeader(false);
    }
  }

  private setLeader(next: boolean): void {
    if (next === this.leader) return;
    this.leader = next;
    if (next) this.onLeader();
    else this.onFollower();
  }
}
