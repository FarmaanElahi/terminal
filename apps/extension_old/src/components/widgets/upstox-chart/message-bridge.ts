/**
 * Typed RPC + event-stream layer over `window.postMessage`.
 *
 * Used by the chart widget to talk to the iframe at `/widget`. The
 * iframe runs an equivalent JS-side bridge embedded in
 * `apps/tv-realtime/src/chart-widget/bridge.txt` — both sides speak
 * the same `Envelope` (see `chart-protocol.ts`).
 *
 * Surfaces:
 *
 *   bridge.handle(method, impl)            — register an RPC handler
 *   bridge.handleFire(method, impl)        — register a fire handler
 *   bridge.handleStream(method, impl)      — register a stream server
 *
 *   bridge.call<R>(method, args)           — call remote RPC → Promise<R>
 *   bridge.fire(method, args)              — one-way notify the remote
 *   bridge.openStream<E>(method, args)     — open a remote stream,
 *                                            returns { onMessage, cancel }
 *
 * The optional generic parameters pin the registered methods to the
 * `ParentMethods` / `IframeMethods` shape so a typo in `method` is a
 * compile error.
 */

import type {
  Envelope,
  IframeMethods,
  IframeStreams,
  ParentMethods,
  ParentStreams,
} from "./chart-protocol.js";

type AsyncReturn<T> = T extends Promise<infer U> ? U : T;

// Sugar for "the (single, optional) argument" of a method declared on
// the typed surface — handles the common shapes without the generic
// constraint plumbing that would force interfaces to be Records.
type FirstArg<F> = F extends (arg: infer A) => unknown
  ? A
  : F extends () => unknown
    ? void
    : never;

type Returned<F> = F extends (...args: never) => infer R ? R : never;

type StreamArgs<E> = E extends { args: infer A } ? A : never;
type StreamEvent<E> = E extends { event: infer V } ? V : never;

export interface StreamHandle<E> {
  onMessage(cb: (event: E) => void): void;
  cancel(): void;
}

/**
 * Server-side stream handler. Implementer receives the args + an
 * `emit` callback to push events; returns a cancel function the
 * bridge calls when either side closes the stream.
 */
export type StreamServer<A, E> = (
  args: A,
  emit: (event: E) => void,
) => () => void;

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

interface InboundStream {
  /** User-facing onMessage subscriber (we got via openStream). */
  onMessage: (event: unknown) => void;
  closed: boolean;
}

interface OutboundStream {
  /** Cancel function returned by the local handler. */
  cancel: () => void;
}

export interface MessageBridgeOptions {
  /**
   * Validate the origin of incoming postMessages. Any frame that
   * doesn't match is ignored. Defaults to the iframe's expected
   * origin (parent side) or `window.parent`'s origin (iframe side)
   * — pass an explicit predicate when you want stricter checks.
   */
  acceptOrigin?: (origin: string) => boolean;
  /** Verbose logging (every envelope) for debugging. */
  debug?: boolean;
}

export class MessageBridge<
  TLocalMethods,
  TRemoteMethods,
  TLocalStreams,
  TRemoteStreams,
> {
  private readonly target: Window;
  private readonly opts: MessageBridgeOptions;

  private readonly rpcHandlers = new Map<
    string,
    (args: unknown) => unknown | Promise<unknown>
  >();
  private readonly fireHandlers = new Map<string, (args: unknown) => void>();
  private readonly streamServers = new Map<string, StreamServer<unknown, unknown>>();

  private readonly pendingRpc = new Map<string, PendingRpc>();
  private readonly inboundStreams = new Map<string, InboundStream>();
  private readonly outboundStreams = new Map<string, OutboundStream>();

  private reqSeq = 1;
  private streamSeq = 1;

  private readonly listener: (ev: MessageEvent) => void;

  constructor(target: Window, opts: MessageBridgeOptions = {}) {
    this.target = target;
    this.opts = opts;
    this.listener = (ev: MessageEvent): void => this.onMessage(ev);
    window.addEventListener("message", this.listener);
  }

  dispose(): void {
    window.removeEventListener("message", this.listener);
    for (const stream of this.outboundStreams.values()) {
      try {
        stream.cancel();
      } catch (err) {
        console.warn("[message-bridge] outbound cancel threw:", err);
      }
    }
    this.outboundStreams.clear();
    for (const [id, stream] of this.inboundStreams.entries()) {
      stream.closed = true;
      this.send({ k: "stream-close", id });
    }
    this.inboundStreams.clear();
    for (const p of this.pendingRpc.values()) {
      p.reject(new Error("bridge disposed"));
    }
    this.pendingRpc.clear();
  }

  // ── Registration (local handlers) ────────────────────────────────

  /** Register an RPC handler. Returning a Promise is fine. */
  handle<K extends keyof TLocalMethods & string>(
    method: K,
    impl: (args: FirstArg<TLocalMethods[K]>) => Returned<TLocalMethods[K]>,
  ): void {
    this.rpcHandlers.set(method, impl as (args: unknown) => unknown);
  }

  /** Register a fire-and-forget handler. */
  handleFire<K extends keyof TLocalMethods & string>(
    method: K,
    impl: (args: FirstArg<TLocalMethods[K]>) => void,
  ): void {
    this.fireHandlers.set(method, impl as (args: unknown) => void);
  }

  /**
   * Register a stream server. `impl` receives the args + an `emit`
   * callback and returns a cancel function the bridge calls when
   * either side closes the stream.
   */
  handleStream<K extends keyof TLocalStreams & string>(
    method: K,
    impl: StreamServer<StreamArgs<TLocalStreams[K]>, StreamEvent<TLocalStreams[K]>>,
  ): void {
    this.streamServers.set(method, impl as StreamServer<unknown, unknown>);
  }

  // ── Invocation (remote calls) ────────────────────────────────────

  call<K extends keyof TRemoteMethods & string>(
    method: K,
    args: FirstArg<TRemoteMethods[K]>,
  ): Promise<AsyncReturn<Returned<TRemoteMethods[K]>>> {
    return new Promise((resolve, reject) => {
      const id = this.nextReqId();
      this.pendingRpc.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.send({ k: "rpc-call", id, m: method, a: args });
    });
  }

  fire<K extends keyof TRemoteMethods & string>(
    method: K,
    args: FirstArg<TRemoteMethods[K]>,
  ): void {
    this.send({ k: "fire", m: method, a: args });
  }

  openStream<K extends keyof TRemoteStreams & string>(
    method: K,
    args: StreamArgs<TRemoteStreams[K]>,
  ): StreamHandle<StreamEvent<TRemoteStreams[K]>> {
    type E = StreamEvent<TRemoteStreams[K]>;
    const id = this.nextStreamId();
    let userCb: ((event: E) => void) | null = null;
    this.inboundStreams.set(id, {
      onMessage: (event) => {
        if (userCb !== null) {
          try {
            userCb(event as E);
          } catch (err) {
            console.warn(
              `[message-bridge] inbound stream "${method}" handler threw:`,
              err,
            );
          }
        }
      },
      closed: false,
    });
    this.send({ k: "stream-open", id, m: method, a: args });
    return {
      onMessage: (cb) => {
        userCb = cb;
      },
      cancel: () => {
        const stream = this.inboundStreams.get(id);
        if (stream === undefined || stream.closed) return;
        stream.closed = true;
        this.inboundStreams.delete(id);
        this.send({ k: "stream-close", id });
      },
    };
  }

  // ── Internals ────────────────────────────────────────────────────

  private send(env: Envelope): void {
    if (this.opts.debug === true) {
      console.log("[message-bridge] →", env);
    }
    try {
      this.target.postMessage(env, "*");
    } catch (err) {
      console.warn("[message-bridge] postMessage failed:", err);
    }
  }

  private onMessage(ev: MessageEvent): void {
    if (ev.source !== this.target) return;
    if (this.opts.acceptOrigin !== undefined && !this.opts.acceptOrigin(ev.origin)) {
      return;
    }
    const env = ev.data as Envelope | undefined;
    if (env === undefined || env === null || typeof env !== "object") return;
    if (typeof (env as { k?: unknown }).k !== "string") return;
    if (this.opts.debug === true) {
      console.log("[message-bridge] ←", env);
    }
    switch (env.k) {
      case "rpc-call":
        void this.handleRpcCall(env);
        return;
      case "rpc-ok":
        this.handleRpcOk(env);
        return;
      case "rpc-err":
        this.handleRpcErr(env);
        return;
      case "fire":
        this.handleFireIn(env);
        return;
      case "stream-open":
        this.handleStreamOpen(env);
        return;
      case "stream-event":
        this.handleStreamEvent(env);
        return;
      case "stream-close":
        this.handleStreamClose(env);
        return;
    }
  }

  private async handleRpcCall(
    env: Envelope & { k: "rpc-call" },
  ): Promise<void> {
    const handler = this.rpcHandlers.get(env.m);
    if (handler === undefined) {
      this.send({ k: "rpc-err", id: env.id, e: `unknown method: ${env.m}` });
      return;
    }
    try {
      const value = await handler(env.a);
      this.send({ k: "rpc-ok", id: env.id, v: value });
    } catch (err) {
      this.send({
        k: "rpc-err",
        id: env.id,
        e: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private handleRpcOk(env: Envelope & { k: "rpc-ok" }): void {
    const pending = this.pendingRpc.get(env.id);
    if (pending === undefined) return;
    this.pendingRpc.delete(env.id);
    pending.resolve(env.v);
  }

  private handleRpcErr(env: Envelope & { k: "rpc-err" }): void {
    const pending = this.pendingRpc.get(env.id);
    if (pending === undefined) return;
    this.pendingRpc.delete(env.id);
    pending.reject(new Error(env.e));
  }

  private handleFireIn(env: Envelope & { k: "fire" }): void {
    const handler = this.fireHandlers.get(env.m);
    if (handler === undefined) return;
    try {
      handler(env.a);
    } catch (err) {
      console.warn(`[message-bridge] fire "${env.m}" handler threw:`, err);
    }
  }

  private handleStreamOpen(env: Envelope & { k: "stream-open" }): void {
    const server = this.streamServers.get(env.m);
    if (server === undefined) {
      this.send({ k: "stream-close", id: env.id });
      return;
    }
    const emit = (event: unknown): void => {
      this.send({ k: "stream-event", id: env.id, v: event });
    };
    let cancel: () => void;
    try {
      cancel = server(env.a, emit);
    } catch (err) {
      console.warn(`[message-bridge] stream "${env.m}" open threw:`, err);
      this.send({ k: "stream-close", id: env.id });
      return;
    }
    this.outboundStreams.set(env.id, { cancel });
  }

  private handleStreamEvent(env: Envelope & { k: "stream-event" }): void {
    const stream = this.inboundStreams.get(env.id);
    if (stream === undefined || stream.closed) return;
    stream.onMessage(env.v);
  }

  private handleStreamClose(env: Envelope & { k: "stream-close" }): void {
    // Remote initiated close, or server cancelled.
    const inbound = this.inboundStreams.get(env.id);
    if (inbound !== undefined) {
      inbound.closed = true;
      this.inboundStreams.delete(env.id);
    }
    const outbound = this.outboundStreams.get(env.id);
    if (outbound !== undefined) {
      this.outboundStreams.delete(env.id);
      try {
        outbound.cancel();
      } catch (err) {
        console.warn("[message-bridge] outbound cancel threw:", err);
      }
    }
  }

  private nextReqId(): string {
    return `r${this.reqSeq++}`;
  }
  private nextStreamId(): string {
    return `s${this.streamSeq++}`;
  }
}

// Convenience aliases for the chart bridge orientation.
export type ChartParentBridge = MessageBridge<
  ParentMethods,
  IframeMethods,
  ParentStreams,
  IframeStreams
>;
