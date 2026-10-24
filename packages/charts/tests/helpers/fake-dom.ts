/**
 * Minimal DOM/canvas harness for AtlasChart lifecycle tests.
 *
 * Vitest runs in the node environment in this package. This helper provides only
 * the browser surface the chart actually touches (elements, canvas 2D context,
 * ResizeObserver, rAF, storage, window listeners). It is intentionally not a
 * general DOM implementation.
 */

type Listener = (event: FakeEvent) => void;

export interface FakeEvent {
  type: string;
  detail?: unknown;
  target?: FakeElement | null;
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

export class FakeCustomEvent implements FakeEvent {
  readonly type: string;
  readonly detail?: unknown;
  target: FakeElement | null = null;

  constructor(type: string, init: { detail?: unknown } = {}) {
    this.type = type;
    this.detail = init.detail;
  }
}

class FakeStyle {
  cssText = "";
  cursor = "";
  width = "";
  height = "";
  position = "";
  inset = "";
  pointerEvents = "";
  touchAction = "";
  overflow = "";
  display = "";
}

class FakeHTMLElement {
  readonly tagName: string;
  readonly style = new FakeStyle();
  readonly children: FakeElement[] = [];
  parentNode: FakeElement | null = null;
  className = "";
  id = "";
  textContent = "";
  isContentEditable = false;
  private readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  get tabIndex(): number {
    const value = this.attributes.get("tabindex");
    return value == null ? 0 : Number(value);
  }

  set tabIndex(value: number) {
    this.attributes.set("tabindex", String(value));
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  appendChild<T extends FakeElement>(child: T): T {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this as unknown as FakeElement;
    this.children.push(child);
    return child;
  }

  removeChild<T extends FakeElement>(child: T): T {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: FakeEvent): boolean {
    event.target = this as unknown as FakeElement;
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) {
      listener(event);
    }
    return true;
  }

  listenerCount(type?: string): number {
    if (type) return this.listeners.get(type)?.size ?? 0;
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }

  getBoundingClientRect(): DOMRect {
    const width = 800;
    const height = 600;
    return {
      x: 0,
      y: 0,
      width,
      height,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      toJSON: () => ({}),
    } as DOMRect;
  }

  setPointerCapture(): void {}
  releasePointerCapture(): void {}
  focus(): void {}
  getRootNode(): unknown {
    return this;
  }
}

export class FakeElement extends FakeHTMLElement {}

function createContext(canvas: FakeCanvas): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  const context = new Proxy(
    {},
    {
      get: (_target, property: string) => {
        if (property === "canvas") return canvas;
        if (property === "measureText") {
          return (text: string) => ({ width: String(text).length * 7 });
        }
        if (property === "createLinearGradient" || property === "createRadialGradient") {
          return () => gradient;
        }
        if (property === "createPattern") return () => ({});
        if (property === "getTransform") {
          return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        }
        if (property === "getImageData") {
          return () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 });
        }
        return () => {};
      },
      set: () => true,
    },
  );
  return context as unknown as CanvasRenderingContext2D;
}

export class FakeCanvas extends FakeElement {
  width = 0;
  height = 0;
  private context: CanvasRenderingContext2D | null = null;

  constructor() {
    super("canvas");
  }

  getContext(): CanvasRenderingContext2D {
    this.context ??= createContext(this);
    return this.context;
  }
}

export class FakeStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, String(value));
  }
}

class FakeResizeObserver {
  disconnected = false;
  constructor(_callback: () => void) {}
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {
    this.disconnected = true;
  }
}

const frameQueue = new Map<number, FrameRequestCallback>();
let nextFrameId = 1;

function fakeRequestAnimationFrame(callback: FrameRequestCallback): number {
  const id = nextFrameId++;
  frameQueue.set(id, callback);
  return id;
}

function fakeCancelAnimationFrame(id: number): void {
  frameQueue.delete(id);
}

/** Run all queued rAF callbacks; callbacks scheduled during a flush run next. */
export function flushAnimationFrames(limit = 20): void {
  let passes = 0;
  while (frameQueue.size > 0 && passes < limit) {
    const batch = [...frameQueue.entries()];
    frameQueue.clear();
    for (const [, callback] of batch) callback(performance.now());
    passes += 1;
  }
}

export interface FakeWindow {
  devicePixelRatio: number;
  localStorage: Storage;
  readonly listeners: Map<string, Set<Listener>>;
  addEventListener(type: string, listener: Listener): void;
  removeEventListener(type: string, listener: Listener): void;
  matchMedia(query: string): { matches: boolean; addEventListener(): void; removeEventListener(): void };
  listenerCount(type?: string): number;
}

export interface FakeDom {
  window: FakeWindow;
  document: { createElement(tagName: string): FakeElement; body: FakeElement };
}

export function installFakeDom(): FakeDom {
  frameQueue.clear();
  nextFrameId = 1;

  const windowListeners = new Map<string, Set<Listener>>();
  const windowObject: FakeWindow = {
    devicePixelRatio: 1,
    localStorage: new FakeStorage(),
    listeners: windowListeners,
    addEventListener(type, listener) {
      let set = windowListeners.get(type);
      if (!set) {
        set = new Set();
        windowListeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      windowListeners.get(type)?.delete(listener);
    },
    matchMedia() {
      return { matches: false, addEventListener: () => {}, removeEventListener: () => {} };
    },
    listenerCount(type) {
      if (type) return windowListeners.get(type)?.size ?? 0;
      let total = 0;
      for (const set of windowListeners.values()) total += set.size;
      return total;
    },
  };

  const body = new FakeElement("body");
  const documentObject = {
    body,
    createElement(tagName: string): FakeElement {
      return tagName === "canvas" ? new FakeCanvas() : new FakeElement(tagName);
    },
  };

  const globals = globalThis as unknown as Record<string, unknown>;
  globals.window = windowObject;
  globals.document = documentObject;
  globals.HTMLElement = FakeHTMLElement;
  globals.CustomEvent = FakeCustomEvent;
  globals.ResizeObserver = FakeResizeObserver;
  globals.requestAnimationFrame = fakeRequestAnimationFrame;
  globals.cancelAnimationFrame = fakeCancelAnimationFrame;
  (windowObject as unknown as Record<string, unknown>).window = windowObject;

  return { window: windowObject, document: documentObject };
}

/** Type-friendly helper for tests that need a host element. */
export function createHost(): HTMLElement {
  return new FakeElement("div") as unknown as HTMLElement;
}

export function canvasesIn(host: HTMLElement): FakeCanvas[] {
  return (host as unknown as FakeElement).children.filter(
    (child): child is FakeCanvas => child instanceof FakeCanvas,
  );
}

export function listenerCountIn(element: HTMLElement, type?: string): number {
  return (element as unknown as FakeElement).listenerCount(type);
}
