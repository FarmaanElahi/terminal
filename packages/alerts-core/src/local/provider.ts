import type {
  AlertCreateInput,
  AlertDefinition,
  AlertDefinitionPatch,
  AlertEvent,
  AlertHistoryQuery,
  AlertProvider,
  AlertProviderChange,
  AlertQuery,
  AlertUnsubscribe,
} from "../types.js";
import type { LocalAlertProviderOptions } from "./contracts.js";
import { LocalLeaderElection } from "./leader.js";
import { LocalAlertRuntime } from "./runtime.js";
import { LocalAlertStore } from "./store.js";
import type { StudyBinding } from "../evaluator.js";
import {
  ALERT_STORAGE_NAMESPACE,
  createMemoryStorage,
  defaultChannel,
  defaultStorage,
  makeId,
} from "./support.js";

const sharedProviders = new Map<string, LocalAlertProvider>();

/**
 * Host-level local alerts. Definitions/history persist in localStorage and one
 * elected tab evaluates them. Charts and widgets share this provider, so an
 * alert fires once even when several charts display the same symbol.
 */
export class LocalAlertProvider implements AlertProvider {
  readonly id: string;
  readonly kind = "local";
  readonly namespace: string;
  private readonly store: LocalAlertStore;
  private readonly runtime: LocalAlertRuntime;
  private readonly leader: LocalLeaderElection;
  private readonly channel: ReturnType<typeof defaultChannel>;
  private readonly ownChannel: boolean;
  private started = false;
  private destroyed = false;
  private readonly changeListeners = new Set<(change: AlertProviderChange) => void>();
  private readonly eventListeners = new Set<(event: AlertEvent) => void>();
  private readonly unsubscribeStore: () => void;
  private readonly unsubscribeStoreEvents: () => void;
  private readonly onChannelMessage = (event: { data: unknown }) => {
    this.store.handleWireMessage(event.data);
  };
  private readonly onPageHide = () => this.stop();

  constructor(options: LocalAlertProviderOptions) {
    this.namespace = options.namespace ?? ALERT_STORAGE_NAMESPACE;
    const tabId = options.tabId ?? makeId("tab");
    this.id = `${this.namespace}:${tabId}`;
    const storage = options.storage === undefined ? defaultStorage() : options.storage;
    this.channel = options.channel === undefined ? defaultChannel(this.namespace) : options.channel;
    this.ownChannel = options.channel === undefined;
    const now = options.now ?? Date.now;
    this.store = new LocalAlertStore({
      storage,
      channel: this.channel,
      namespace: this.namespace,
      sender: tabId,
      now,
      maxHistory: options.maxHistory ?? 200,
    });
    this.runtime = new LocalAlertRuntime({
      store: this.store,
      dataSource: options.dataSource,
      ...(options.resolveStudyPlot ? { resolveStudyPlot: options.resolveStudyPlot } : {}),
      now,
      priceTimeframe: options.priceTimeframe ?? "1m",
      pollMs: options.pollMs ?? 2_000,
    });
    this.leader = new LocalLeaderElection({
      storage: storage ?? createMemoryStorage(),
      channel: this.channel,
      owner: tabId,
      key: `${this.namespace}:leader`,
      now,
      leaseMs: options.leaseMs ?? 8_000,
      onLeader: () => this.runtime.start(),
      onFollower: () => this.runtime.stop(),
      onMessage: (message) => {
        if (message.type === "definitions" || message.type === "sync" || message.type === "event") {
          this.maybeEvaluate();
        }
      },
    });
    this.channel?.addEventListener("message", this.onChannelMessage);
    if (typeof window !== "undefined") window.addEventListener("pagehide", this.onPageHide);
    this.unsubscribeStore = this.store.subscribe((change) => this.forwardChange(change));
    this.unsubscribeStoreEvents = this.store.subscribeEvents((event) => {
      for (const listener of this.eventListeners) listener(event);
    });
    if (options.autoStart !== false) this.start();
  }

  private forwardChange(change: AlertProviderChange): void {
    if (this.destroyed) return;
    if (change.reason === "create" || change.reason === "update" || change.reason === "delete") {
      this.maybeEvaluate();
    }
    for (const listener of this.changeListeners) listener(change);
  }

  private maybeEvaluate(): void {
    if (!this.started || this.destroyed) return;
    if (!this.leader.isLeader()) return;
    void this.runtime.evaluateNow();
  }

  start(): void {
    if (this.destroyed || this.started) return;
    this.started = true;
    this.leader.start();
    if (!this.channel) this.runtime.start();
  }

  stop(): void {
    this.started = false;
    this.leader.stop();
    this.runtime.stop();
  }

  isLeader(): boolean {
    return this.leader.isLeader();
  }

  list(query?: AlertQuery): readonly AlertDefinition[] {
    return this.store.list(query);
  }

  get(id: string): AlertDefinition | null {
    return this.store.get(id);
  }

  async create(input: AlertCreateInput): Promise<AlertDefinition> {
    return this.store.create(input);
  }

  async update(id: string, patch: AlertDefinitionPatch): Promise<AlertDefinition | null> {
    return this.store.update(id, patch);
  }

  async delete(id: string): Promise<boolean> {
    return this.store.delete(id);
  }

  async rearm(id: string): Promise<AlertDefinition | null> {
    return this.store.rearm(id);
  }

  /** Host reconciliation for changed indicator inputs. */
  async reconcileStudies(bindings: readonly StudyBinding[]): Promise<AlertDefinition[]> {
    return this.store.reconcileStudies(bindings);
  }

  /** Explicit evaluation nudge (host live-feed adapter and deterministic tests). */
  async evaluateNow(): Promise<AlertEvent[]> {
    return this.runtime.evaluateNow();
  }

  subscribe(listener: (change: AlertProviderChange) => void): AlertUnsubscribe {
    this.changeListeners.add(listener);
    listener({ reason: "initial", definitions: this.store.list() });
    return () => this.changeListeners.delete(listener);
  }

  subscribeEvents(listener: (event: AlertEvent) => void): AlertUnsubscribe {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  history(query?: AlertHistoryQuery): readonly AlertEvent[] {
    return this.store.history(query);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stop();
    this.unsubscribeStore();
    this.unsubscribeStoreEvents();
    this.channel?.removeEventListener("message", this.onChannelMessage);
    if (typeof window !== "undefined") window.removeEventListener("pagehide", this.onPageHide);
    if (this.ownChannel) this.channel?.close?.();
    this.changeListeners.clear();
    this.eventListeners.clear();
    this.store.destroy();
    if (sharedProviders.get(this.namespace) === this) sharedProviders.delete(this.namespace);
  }
}

/** One provider per origin/namespace; call once from the host shell. */
export function getSharedLocalAlertProvider(options: LocalAlertProviderOptions): LocalAlertProvider {
  const namespace = options.namespace ?? ALERT_STORAGE_NAMESPACE;
  const existing = sharedProviders.get(namespace);
  if (existing) return existing;
  const provider = new LocalAlertProvider(options);
  sharedProviders.set(namespace, provider);
  return provider;
}

export function resetSharedLocalAlertProviders(): void {
  for (const provider of sharedProviders.values()) provider.destroy();
  sharedProviders.clear();
}
