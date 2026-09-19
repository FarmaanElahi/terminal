/**
 * Typed RPC and Event bridge between Host window and Chart container.
 */

export interface ChartBridgeOptions {
  target?: Window;
  origin?: string;
}

export type RpcHandler<T = any, R = any> = (args: T) => Promise<R> | R;
export type EventHandler<T = any> = (data: T) => void;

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

export class ChartBridge {
  private readonly target: Window;
  private readonly origin: string;
  private readonly rpcHandlers = new Map<string, RpcHandler>();
  private readonly eventListeners = new Map<string, Set<EventHandler>>();
  private readonly pendingRpc = new Map<
    string,
    { resolve: (v: any) => void; reject: (err: any) => void }
  >();
  private reqSeq = 1;

  constructor(opts?: ChartBridgeOptions) {
    this.target = opts?.target ?? (typeof window !== "undefined" ? window.parent : ({} as Window));
    this.origin = opts?.origin ?? "*";

    if (typeof window !== "undefined") {
      window.addEventListener("message", (e) => this.handleMessage(e));
    }
  }

  /** Register an RPC method callable by the host. */
  registerRpc<T, R>(method: string, handler: RpcHandler<T, R>): void {
    this.rpcHandlers.set(method, handler);
  }

  /** Register an event listener. */
  on<T>(event: string, handler: EventHandler<T>): () => void {
    let set = this.eventListeners.get(event);
    if (!set) {
      set = new Set();
      this.eventListeners.set(event, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }

  /** Fire an event to the host window. */
  emit(event: string, data?: any): void {
    const env: EventEnvelope = {
      type: "terminal:chart:event",
      event,
      data,
    };
    try {
      this.target.postMessage(env, this.origin);
    } catch (err) {
      console.warn("[ChartBridge] emit postMessage failed:", err);
    }
  }

  /** Call an RPC method on the target window and await response. */
  call<T = any, R = any>(method: string, args?: T): Promise<R> {
    const id = `rpc_${this.reqSeq++}_${Date.now()}`;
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

  private handleMessage(event: MessageEvent): void {
    const data = event.data as BridgeEnvelope;
    if (!data || typeof data !== "object" || !("type" in data)) return;

    if (data.type === "terminal:chart:rpc-req") {
      const handler = this.rpcHandlers.get(data.method);
      if (!handler) {
        this.sendRpcResponse(data.id, false, undefined, `Unknown method: ${data.method}`);
        return;
      }

      Promise.resolve()
        .then(() => handler(data.args))
        .then((val) => this.sendRpcResponse(data.id, true, val))
        .catch((err) =>
          this.sendRpcResponse(
            data.id,
            false,
            undefined,
            err instanceof Error ? err.message : String(err),
          ),
        );
      return;
    }

    if (data.type === "terminal:chart:rpc-res") {
      const pending = this.pendingRpc.get(data.id);
      if (pending) {
        this.pendingRpc.delete(data.id);
        if (data.ok) {
          pending.resolve(data.value);
        } else {
          pending.reject(new Error(data.error || "RPC call failed"));
        }
      }
      return;
    }

    if (data.type === "terminal:chart:event") {
      const listeners = this.eventListeners.get(data.event);
      if (listeners) {
        for (const fn of listeners) {
          try {
            fn(data.data);
          } catch (err) {
            console.warn(`[ChartBridge] listener for ${data.event} failed:`, err);
          }
        }
      }
    }
  }

  private sendRpcResponse(
    id: string,
    ok: boolean,
    value?: any,
    error?: string,
  ): void {
    const env: RpcResponseEnvelope = {
      type: "terminal:chart:rpc-res",
      id,
      ok,
      value,
      error,
    };
    try {
      this.target.postMessage(env, this.origin);
    } catch (err) {
      console.warn("[ChartBridge] sendRpcResponse failed:", err);
    }
  }
}
