import { decode, encode, encodeHeartbeatEcho } from "./framing";
import type { Config, TvFrame } from "./protocol";

export interface UpstreamHandlers {
  onReady(): void | Promise<void>;
  onFrame(frame: TvFrame): void;
  onDisconnect(): void;
}

type State = "idle" | "connecting" | "ready" | "closed";

export class UpstreamClient {
  private ws: WebSocket | null = null;
  private state: State = "idle";
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readyWaiters: Array<() => void> = [];

  constructor(
    private readonly cfg: Config,
    private readonly handlers: UpstreamHandlers,
  ) {}

  get isReady(): boolean {
    return this.state === "ready";
  }

  get currentState(): State {
    return this.state;
  }

  /** Lazy connect. Safe to call multiple times. */
  connect(): void {
    if (this.stopped) return;
    if (this.state === "connecting" || this.state === "ready") return;
    this.state = "connecting";
    void this.doConnect();
  }

  /**
   * Resolve once the upstream is ready (or reject after timeoutMs).
   * Triggers a lazy connect if the client is idle, and revives a client that
   * was closed during an idle shutdown.
   */
  waitUntilReady(timeoutMs: number): Promise<void> {
    if (this.state === "ready") return Promise.resolve();
    if (this.stopped) {
      this.reopen();
    } else {
      this.connect();
    }
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.readyWaiters.indexOf(onReady);
        if (i >= 0) this.readyWaiters.splice(i, 1);
        reject(new Error("upstream_ready_timeout"));
      }, timeoutMs);
      const onReady = () => {
        clearTimeout(timer);
        resolve();
      };
      this.readyWaiters.push(onReady);
    });
  }

  private async doConnect(): Promise<void> {
    try {
      // fetch() needs http(s) scheme; preserve the path/query from the configured wss URL.
      const fetchUrl = this.cfg.upstreamUrl
        .replace(/^wss:/i, "https:")
        .replace(/^ws:/i, "http:");
      const resp = await fetch(fetchUrl, {
        headers: {
          Upgrade: "websocket",
          Origin: this.cfg.upstreamOrigin,
          "User-Agent": this.cfg.upstreamUserAgent,
        },
      });
      if (resp.status !== 101 || !resp.webSocket) {
        throw new Error(
          `Upstream WS upgrade failed: status=${resp.status} webSocket=${!!resp.webSocket}`,
        );
      }
      const ws = resp.webSocket;
      ws.accept();
      this.ws = ws;

      ws.addEventListener("message", (ev) => this.onMessage(ev.data));
      ws.addEventListener("close", () => this.onClose());
      ws.addEventListener("error", () => this.onClose());

      // Handshake.
      this.rawSend(
        encode([
          { m: "set_auth_token", p: [this.cfg.upstreamAuthToken] },
          { m: "set_locale", p: this.cfg.upstreamLocale },
        ]),
      );

      this.state = "ready";
      this.reconnectAttempt = 0;
      const waiters = this.readyWaiters;
      this.readyWaiters = [];
      for (const fn of waiters) fn();
      await this.handlers.onReady();
    } catch (err) {
      console.error("upstream connect error", err);
      this.state = "idle";
      this.scheduleReconnect();
    }
  }

  /** Send one or many TV messages. No-ops if not ready; caller should buffer/re-send on reconnect. */
  send(msg: unknown | unknown[]): boolean {
    if (!this.ws || this.state !== "ready") return false;
    try {
      this.rawSend(encode(msg));
      return true;
    } catch (err) {
      console.error("upstream send error", err);
      return false;
    }
  }

  close(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, "client_shutdown");
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.state = "closed";
  }

  /**
   * Revives a client that was shut down while idle. Safe to call when the
   * client is already running. Without this, `close()` is one-way and the
   * upstream could never be re-established for the next browser session.
   */
  reopen(): void {
    if (!this.stopped) {
      this.connect();
      return;
    }
    this.stopped = false;
    this.state = "idle";
    this.reconnectAttempt = 0;
    this.connect();
  }

  private rawSend(wire: string): void {
    this.ws?.send(wire);
  }

  private onMessage(data: string | ArrayBuffer): void {
    const text = typeof data === "string" ? data : new TextDecoder().decode(data);
    for (const frame of decode(text)) {
      if (frame.kind === "heartbeat") {
        this.ws?.send(encodeHeartbeatEcho(frame.raw));
        continue;
      }
      this.handlers.onFrame(frame.data as TvFrame);
    }
  }

  private onClose(): void {
    if (this.state === "closed") return;
    this.ws = null;
    this.state = "idle";
    this.handlers.onDisconnect();
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    const attempt = this.reconnectAttempt++;
    const backoff = Math.min(
      this.cfg.reconnectMaxMs,
      this.cfg.reconnectMinMs * 2 ** attempt,
    );
    const jitter = Math.random() * 0.3 * backoff;
    this.reconnectTimer = setTimeout(
      () => {
        this.reconnectTimer = null;
        this.connect();
      },
      backoff + jitter,
    );
  }
}
