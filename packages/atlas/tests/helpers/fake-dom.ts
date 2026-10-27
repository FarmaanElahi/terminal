/**
 * Minimal DOM for entry and workspace tests. The native canvas renderer is
 * replaced by a fake renderer in tests, so no 2D context is needed here.
 */

export class FakeElement {
  readonly children: FakeElement[] = [];
  readonly style: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  className = "";
  id = "";
  clientWidth = 800;
  clientHeight = 600;
  private parent: FakeElement | null = null;

  constructor(
    readonly tagName: string,
    readonly ownerDocument: FakeDocument,
  ) {}

  appendChild(child: FakeElement): FakeElement {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (!this.parent) return;
    const index = this.parent.children.indexOf(this);
    if (index >= 0) this.parent.children.splice(index, 1);
    this.parent = null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
}

export class FakeDocument {
  readonly elements: FakeElement[] = [];
  readonly body = new FakeElement("body", this);

  createElement(tagName: string): FakeElement {
    const element = new FakeElement(tagName, this);
    this.elements.push(element);
    return element;
  }

  querySelector(selector: string): FakeElement | null {
    if (!selector.startsWith("#")) return null;
    const id = selector.slice(1);
    return this.elements.find((element) => element.id === id) ?? null;
  }
}

export interface FakeDom {
  document: FakeDocument;
  window: { devicePixelRatio: number };
}

export function installFakeDom(): FakeDom {
  const document = new FakeDocument();
  const window = { devicePixelRatio: 2 };
  (globalThis as unknown as { document?: FakeDocument }).document = document;
  (globalThis as unknown as { window?: { devicePixelRatio: number } }).window = window;
  return { document, window };
}

export function clearFakeDom(): void {
  delete (globalThis as unknown as { document?: FakeDocument }).document;
  delete (globalThis as unknown as { window?: { devicePixelRatio: number } }).window;
}

export function asElement(element: FakeElement): HTMLElement {
  return element as unknown as HTMLElement;
}
