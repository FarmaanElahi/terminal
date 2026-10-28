/**
 * /api/scripts client. One manifest read for the editor list, one
 * selection read for the latest source, three writes.
 */
import type { ScriptEntry, ScriptRecord } from "./types";

export class ScriptApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ScriptApiError";
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init });
  const body = (await res.json().catch(() => null)) as
    | { ok?: boolean; data?: T; error?: string }
    | null;
  if (!res.ok || !body?.ok) {
    const code = body?.error;
    throw new ScriptApiError(
      code === "name_conflict" ? "A script with this name already exists." : code === "not_found" ? "Script not found." : "Request failed.",
      res.status,
      code,
    );
  }
  return body.data as T;
}

export function loadManifest(): Promise<ScriptEntry[]> {
  return request<ScriptEntry[]>("/api/scripts/manifest");
}

export function fetchScript(id: string): Promise<ScriptRecord> {
  return request<ScriptRecord>(`/api/scripts/${encodeURIComponent(id)}`);
}

export function createScript(input: { name: string; source: string }): Promise<ScriptRecord> {
  return request<ScriptRecord>("/api/scripts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function updateScript(
  id: string,
  input: { name?: string; source?: string; isFavorite?: boolean },
): Promise<ScriptRecord> {
  return request<ScriptRecord>(`/api/scripts/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function deleteScript(id: string): Promise<unknown> {
  return request(`/api/scripts/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Vela's manifest needs source; the editor's list does not. */
export async function loadVelaIndicators(): Promise<
  Array<{ name: string; script: string; language: string; enabled: boolean; category: string }>
> {
  const res = await fetch("/api/scripts/manifest?include=source", { credentials: "include" });
  const body = (await res.json().catch(() => null)) as
    | { ok?: boolean; data?: ScriptEntry[]; error?: string }
    | null;
  if (!res.ok || !body?.ok) throw new ScriptApiError("Manifest unavailable.", res.status, body?.error);
  const entries = body.data ?? [];
  return entries
    .filter((entry) => entry.addable && entry.script)
    .map((entry) => ({
      name: entry.name,
      script: entry.script ?? "",
      language: entry.language,
      enabled: false,
      category: "My Scripts",
    }));
}
