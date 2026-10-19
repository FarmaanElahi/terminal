/**
 * Per-socket hibernation attachments.
 *
 * Cloudflare keeps WebSocket connections open while a Durable Object is evicted
 * from memory, but in-memory subscription state is lost. Subscriptions are
 * therefore mirrored into the socket attachment so they can be restored on the
 * next cold wake without any client round trip.
 *
 * Zero non-null assertions (!).
 */

import type { ScanRequest } from "./types.js";

export interface SocketAttachment {
  readonly subs: Record<string, ScanRequest>;
  readonly tickSymbols: string[];
}

interface AttachmentCapableSocket {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

export function emptyAttachment(): SocketAttachment {
  return { subs: {}, tickSymbols: [] };
}

export function normalizeAttachment(raw: unknown): SocketAttachment {
  if (!raw || typeof raw !== "object") return emptyAttachment();

  const candidate = raw as { subs?: unknown; tickSymbols?: unknown };

  const subs: Record<string, ScanRequest> = {};
  if (candidate.subs && typeof candidate.subs === "object") {
    for (const [subId, req] of Object.entries(candidate.subs as Record<string, unknown>)) {
      if (subId.length > 0 && req && typeof req === "object") {
        subs[subId] = req as ScanRequest;
      }
    }
  }

  const tickSymbols = Array.isArray(candidate.tickSymbols)
    ? candidate.tickSymbols.filter(
        (sym): sym is string => typeof sym === "string" && sym.length > 0,
      )
    : [];

  return { subs, tickSymbols };
}

function asAttachmentSocket(ws: WebSocket): AttachmentCapableSocket | null {
  const candidate = ws as unknown as Partial<AttachmentCapableSocket>;
  if (typeof candidate.serializeAttachment !== "function") return null;
  if (typeof candidate.deserializeAttachment !== "function") return null;
  return candidate as AttachmentCapableSocket;
}

export function readAttachment(ws: WebSocket): SocketAttachment {
  const socket = asAttachmentSocket(ws);
  if (!socket) return emptyAttachment();
  try {
    return normalizeAttachment(socket.deserializeAttachment());
  } catch {
    return emptyAttachment();
  }
}

export function writeAttachment(ws: WebSocket, attachment: SocketAttachment): void {
  const socket = asAttachmentSocket(ws);
  if (!socket) return;
  try {
    socket.serializeAttachment(attachment);
  } catch {
    // Attachment is an optimisation; a failure must not break delivery.
  }
}

export function upsertSubscription(
  attachment: SocketAttachment,
  subId: string,
  req: ScanRequest,
): SocketAttachment {
  return {
    subs: { ...attachment.subs, [subId]: req },
    tickSymbols: attachment.tickSymbols,
  };
}

export function removeSubscription(
  attachment: SocketAttachment,
  subId: string,
): SocketAttachment {
  if (!(subId in attachment.subs)) return attachment;
  const subs = { ...attachment.subs };
  delete subs[subId];
  return { subs, tickSymbols: attachment.tickSymbols };
}

export function addTickSymbols(
  attachment: SocketAttachment,
  symbols: readonly string[],
): SocketAttachment {
  const next = new Set(attachment.tickSymbols);
  for (const symbol of symbols) {
    if (symbol.length > 0) next.add(symbol);
  }
  return { subs: attachment.subs, tickSymbols: Array.from(next) };
}

export function removeTickSymbols(
  attachment: SocketAttachment,
  symbols: readonly string[],
): SocketAttachment {
  const remove = new Set(symbols);
  return {
    subs: attachment.subs,
    tickSymbols: attachment.tickSymbols.filter((symbol) => !remove.has(symbol)),
  };
}

export function clearTickSymbols(attachment: SocketAttachment): SocketAttachment {
  if (attachment.tickSymbols.length === 0) return attachment;
  return { subs: attachment.subs, tickSymbols: [] };
}
