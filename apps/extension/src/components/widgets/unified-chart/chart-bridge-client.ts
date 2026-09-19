/**
 * Typed RPC and Event bridge client for embedding the standalone Unified Chart iframe.
 */

interface RpcRequestEnvelope {
  type: "terminal:chart:rpc-req";
  id: string;
  method: string;
  args?: any;
}

interface RpcResponseEnvelope {
  type: "terminal:chart:rpc-res";
  id: string;
  ok: boolean;
  value?: any;
  error?: string;
}

interface EventEnvelope {
  type: "terminal:chart:event";
  event: string;
  data?: any;
}

type BridgeEnvelope = RpcRequestEnvelope | RpcResponseEnvelope | EventEnvelope;

export interface ChartBridgeClientOptions {
  target: Window;
  origin?: string;
  onReady?: () => void;
  onSymbolChanged?: (symbol: string) => void;
  onIntervalChanged?: (interval: string) => void;
}

export class ChartBridgeClient {
  private target: Window;
  private readonly origin: string;
  private readonly pendingRpc = new Map<
    string,
    { resolve: (v: any) => void; reject: (err: any) => void }
  >();
  private reqSeq = 1;
  private isDisposed = false;

  private onReady?: () => void;
  private onSymbolChanged?: (symbol: string) => void;
  private onIntervalChanged?: (interval: string) => void;

  constructor(opts: ChartBridgeClientOptions) {
    this.target = opts.target;
    this.origin = opts.origin ?? "*";
    this.onReady = opts.onReady;
    this.onSymbolChanged = opts.onSymbolChanged;
    this.onIntervalChanged = opts.onIntervalChanged;

    this.handleMessage = this.handleMessage.bind(this);
    window.addEventListener("message", this.handleMessage);
  }

  setTarget(target: Window): void {
    this.target = target;
  }

  private handleMessage(e: MessageEvent): void {
    if (this.isDisposed) return;
    const data = e.data as BridgeEnvelope;
    if (!data || typeof data !== "object") return;

    if (data.type === "terminal:chart:rpc-res") {
      const pending = this.pendingRpc.get(data.id);
      if (pending) {
        this.pendingRpc.delete(data.id);
        if (data.ok) {
          pending.resolve(data.value);
        } else {
          pending.reject(new Error(data.error || "RPC error"));
        }
      }
      return;
    }

    if (data.type === "terminal:chart:event") {
      if (data.event === "ready") {
        this.onReady?.();
      } else if (data.event === "symbolChanged" && typeof data.data === "string") {
        this.onSymbolChanged?.(data.data);
      } else if (data.event === "intervalChanged" && typeof data.data === "string") {
        this.onIntervalChanged?.(data.data);
      }
    }
  }

  call<T = any, R = any>(method: string, args?: T): Promise<R> {
    if (this.isDisposed) return Promise.reject(new Error("Bridge disposed"));
    const id = `rpc_host_${this.reqSeq++}_${Date.now()}`;
    const env: RpcRequestEnvelope = {
      type: "terminal:chart:rpc-req",
      id,
      method,
      args,
    };

    return new Promise<R>((resolve, reject) => {
      this.pendingRpc.set(id, { resolve, reject });
      try {
        this.target.postMessage(env, this.origin);
      } catch (err) {
        this.pendingRpc.delete(id);
        reject(err);
      }
    });
  }

  async setSymbol(symbol: string): Promise<void> {
    await this.call("setSymbol", symbol);
  }

  async setResolution(resolution: string): Promise<void> {
    await this.call("setResolution", resolution);
  }

  async setTheme(theme: "dark" | "light"): Promise<void> {
    await this.call("setTheme", theme);
  }

  dispose(): void {
    this.isDisposed = true;
    window.removeEventListener("message", this.handleMessage);
    for (const pending of this.pendingRpc.values()) {
      pending.reject(new Error("Bridge client disposed"));
    }
    this.pendingRpc.clear();
  }
}
