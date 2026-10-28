import type { MessageLike } from "./types.js";

/** Atlas keeps indicator titles as plain strings for now. */
export function msg(_id: string, defaultMessage: string): MessageLike {
  return defaultMessage;
}

export function withValues(message: MessageLike, _values: Readonly<Record<string, unknown>>): MessageLike {
  return message;
}
