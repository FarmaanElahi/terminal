import type { MessageLike, Translator } from "./types.js";

export function sourceText(message: MessageLike | null | undefined): string {
  return message ?? "";
}

export function textOf(_translator: Translator | null | undefined, message: MessageLike): string {
  return sourceText(message);
}
