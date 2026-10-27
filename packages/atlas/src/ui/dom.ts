/** UI boundary helpers. DOM resolution never belongs in the engine/core. */
export function resolveElement(container: HTMLElement | string): HTMLElement {
  if (typeof container !== "string") return container;
  const element = globalThis.document?.querySelector(container);
  if (!element) throw new Error(`[atlas] container not found for selector "${container}"`);
  return element as HTMLElement;
}
