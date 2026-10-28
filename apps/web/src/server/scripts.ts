/**
 * User Pine Scripts — D1 queries shared by /api/scripts.
 * No provider layer: the route is the only consumer.
 */
import { and, desc, eq } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { scriptVersions, scripts } from "./db/schema";

export interface ScriptRecord {
  id: string;
  name: string;
  source: string;
  language: string;
  version: number;
  isFavorite: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ScriptManifestEntry {
  id: string;
  name: string;
  language: string;
  version: number;
  isFavorite: boolean;
  updatedAt: number;
  addable: boolean;
  script?: string;
}

export interface CreateScriptInput {
  name: string;
  source: string;
  language?: string;
  isFavorite?: boolean;
}

export interface UpdateScriptInput {
  name?: string;
  source?: string;
  language?: string;
  isFavorite?: boolean;
}

export class ScriptNameConflictError extends Error {
  constructor() {
    super("A script with this name already exists.");
    this.name = "ScriptNameConflictError";
  }
}

type ScriptRow = typeof scripts.$inferSelect;

export function nameKeyOf(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Vela can run indicator() and strategy() declarations, not library(). */
export function isAddable(source: string): boolean {
  return /^\s*(indicator|strategy)\s*\(/m.test(source);
}

export function toRecord(row: ScriptRow): ScriptRecord {
  return {
    id: row.id,
    name: row.name,
    source: row.source,
    language: row.language,
    version: row.version,
    isFavorite: row.isFavorite,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

export function toManifestEntry(row: ScriptRow, includeSource: boolean): ScriptManifestEntry {
  const entry: ScriptManifestEntry = {
    id: row.id,
    name: row.name,
    language: row.language,
    version: row.version,
    isFavorite: row.isFavorite,
    updatedAt: row.updatedAt.getTime(),
    addable: isAddable(row.source),
  };
  if (includeSource) entry.script = row.source;
  return entry;
}

export function isUniqueConstraintError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return message.includes("UNIQUE constraint failed") || message.includes("constraint failed");
}

/** Only the per-user name index is a user-facing conflict. */
export function isNameConflictError(err: unknown): boolean {
  if (!isUniqueConstraintError(err)) return false;
  const message = err instanceof Error ? err.message : String(err);
  return message.includes("scripts.userId, scripts.nameKey") || message.includes("scripts_user_name_uidx");
}

function versionRow(row: ScriptRow) {
  return {
    id: crypto.randomUUID(),
    scriptId: row.id,
    userId: row.userId,
    version: row.version,
    name: row.name,
    source: row.source,
    language: row.language,
    createdAt: new Date(),
  };
}

export async function listScripts(db: AppDb, userId: string): Promise<ScriptRow[]> {
  return db
    .select()
    .from(scripts)
    .where(eq(scripts.userId, userId))
    .orderBy(desc(scripts.isFavorite), desc(scripts.updatedAt))
    .all();
}

export async function getScript(db: AppDb, userId: string, id: string): Promise<ScriptRow | null> {
  const row = await db
    .select()
    .from(scripts)
    .where(and(eq(scripts.id, id), eq(scripts.userId, userId)))
    .get();
  return row ?? null;
}

export async function createScript(
  db: AppDb,
  userId: string,
  input: CreateScriptInput,
): Promise<ScriptRow> {
  const now = new Date();
  const name = input.name.trim();
  const row: ScriptRow = {
    id: crypto.randomUUID(),
    userId,
    name,
    nameKey: nameKeyOf(name),
    source: input.source,
    language: input.language?.trim() || "pine",
    version: 1,
    isFavorite: input.isFavorite ?? false,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await db.batch([
      db.insert(scripts).values(row),
      db.insert(scriptVersions).values(versionRow(row)),
    ]);
  } catch (err) {
    if (isNameConflictError(err)) throw new ScriptNameConflictError();
    throw err;
  }
  return row;
}

export async function updateScript(
  db: AppDb,
  userId: string,
  id: string,
  input: UpdateScriptInput,
): Promise<ScriptRow | null> {
  const existing = await getScript(db, userId, id);
  if (!existing) return null;

  const nextName = input.name === undefined ? existing.name : input.name.trim();
  const nextSource = input.source === undefined ? existing.source : input.source;
  const nextLanguage = input.language === undefined
    ? existing.language
    : (input.language.trim() || "pine");
  const nameChanged = nextName !== existing.name;
  const contentChanged = nameChanged || nextSource !== existing.source || nextLanguage !== existing.language;
  const now = new Date();

  const next: ScriptRow = {
    ...existing,
    name: nextName,
    nameKey: nameKeyOf(nextName),
    source: nextSource,
    language: nextLanguage,
    isFavorite: input.isFavorite === undefined ? existing.isFavorite : input.isFavorite,
    version: contentChanged ? existing.version + 1 : existing.version,
    updatedAt: now,
  };

  try {
    if (contentChanged) {
      await db.batch([
        db.insert(scriptVersions).values(versionRow(next)),
        db
          .update(scripts)
          .set({
            name: next.name,
            nameKey: next.nameKey,
            source: next.source,
            language: next.language,
            version: next.version,
            isFavorite: next.isFavorite,
            updatedAt: next.updatedAt,
          })
          .where(and(eq(scripts.id, id), eq(scripts.userId, userId))),
      ]);
    } else {
      await db
        .update(scripts)
        .set({ isFavorite: next.isFavorite, updatedAt: next.updatedAt })
        .where(and(eq(scripts.id, id), eq(scripts.userId, userId)));
    }
  } catch (err) {
    if (isNameConflictError(err)) throw new ScriptNameConflictError();
    throw err;
  }
  return next;
}

export async function deleteScript(db: AppDb, userId: string, id: string): Promise<boolean> {
  const existing = await getScript(db, userId, id);
  if (!existing) return false;
  await db.delete(scripts).where(and(eq(scripts.id, id), eq(scripts.userId, userId))).run();
  return true;
}
