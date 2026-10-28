/** Minimal display-text contract. Atlas currently uses plain strings. */
export type MessageLike = string;

export interface MessageDescriptor {
  readonly id: string;
  readonly defaultMessage: string;
}

export interface Translator {
  t(message: MessageLike): string;
}
