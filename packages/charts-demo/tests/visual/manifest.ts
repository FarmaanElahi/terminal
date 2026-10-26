import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const VISUAL_MANIFEST_SCHEMA_VERSION = 2 as const;

export interface VisualManifestEntry {
  id: string;
  file: string;
  bytes: number;
  baselineSha256: string;
  screenshotSha256: string;
  screenshotAttempts: number;
  masks: string[];
  engine: string;
  engineVersion: string;
  os: string;
  fontHash: string;
  viewport: { width: number; height: number };
  dpr: number;
  theme: string;
  fixture: string;
  buildSha: string;
}

export interface VisualManifest {
  schemaVersion: typeof VISUAL_MANIFEST_SCHEMA_VERSION;
  scenarios: VisualManifestEntry[];
}

export function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hashFile(file: string): string {
  return sha256(readFileSync(file));
}

export function writeVisualManifest(file: string, entries: readonly VisualManifestEntry[]): void {
  const manifest: VisualManifest = {
    schemaVersion: VISUAL_MANIFEST_SCHEMA_VERSION,
    scenarios: [...entries].sort((left, right) => left.id.localeCompare(right.id)),
  };
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
}
