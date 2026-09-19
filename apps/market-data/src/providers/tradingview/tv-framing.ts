const PREFIX = "~m~";

export type DecodedFrame =
  | { kind: "message"; data: Record<string, unknown> }
  | { kind: "heartbeat"; raw: string };

export function encode(message: unknown | unknown[]): string {
  const items = Array.isArray(message) ? message : [message];
  let out = "";
  for (const item of items) {
    const s = typeof item === "string" ? item : JSON.stringify(item);
    out += `${PREFIX}${s.length}${PREFIX}${s}`;
  }
  return out;
}

export function encodeHeartbeatEcho(raw: string): string {
  return `${PREFIX}${raw.length}${PREFIX}${raw}`;
}

export function* decode(buffer: string): Generator<DecodedFrame> {
  let i = 0;
  while (i < buffer.length) {
    if (buffer.slice(i, i + PREFIX.length) !== PREFIX) {
      return;
    }
    i += PREFIX.length;
    const sep = buffer.indexOf(PREFIX, i);
    if (sep < 0) return;
    const lengthStr = buffer.slice(i, sep);
    const length = Number.parseInt(lengthStr, 10);
    if (!Number.isFinite(length)) return;
    i = sep + PREFIX.length;
    const content = buffer.slice(i, i + length);
    i += length;
    if (content.startsWith("~h~")) {
      yield { kind: "heartbeat", raw: content };
    } else if (content.startsWith("{") || content.startsWith("[")) {
      try {
        yield { kind: "message", data: JSON.parse(content) };
      } catch {
        // ignore unparseable frame
      }
    }
  }
}
