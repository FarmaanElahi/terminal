/**
 * `@cloudflare/workers-types` declares the `Element` members used by HTMLRewriter
 * (`append`, `prepend`, `before`, `after`, `replace`, ...). Those declarations merge
 * into lib.dom's `Element` and SHADOW the inherited ParentNode/ChildNode signatures,
 * so ordinary DOM code stops type-checking: `element.append(span)` only matches
 * `append(string | Response | ReadableStream)`.
 *
 * The app never used those DOM methods before, so the collision went unnoticed.
 * Vela's renderer does — these overloads put the standard DOM signatures back.
 * They are additive: the HTMLRewriter forms stay available.
 */

export {};

declare global {
  interface Element {
    append(...nodes: (Node | string)[]): void;
    prepend(...nodes: (Node | string)[]): void;
    before(...nodes: (Node | string)[]): void;
    after(...nodes: (Node | string)[]): void;
    replaceWith(...nodes: (Node | string)[]): void;
    replaceChildren(...nodes: (Node | string)[]): void;
    appendChild<T extends Node>(node: T): T;
  }
}
