/**
 * /api/scripts — user Pine Scripts.
 *
 * GET /manifest is the one read used by the editor list and by Vela's
 * Indicators manifest (with ?include=source). The editor fetches
 * GET /:id after a selection so it always opens the latest save.
 */
import { Hono } from "hono";
import { z } from "zod";
import type { Env } from "../env";
import type { AuthContextVariables } from "../auth/middleware";
import { getDb } from "../db/client";
import {
  createScript,
  deleteScript,
  getScript,
  isNameConflictError,
  listScripts,
  ScriptNameConflictError,
  toManifestEntry,
  toRecord,
  updateScript,
} from "../scripts";

const scriptsRoute = new Hono<{
  Bindings: Env;
  Variables: AuthContextVariables;
}>();

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  source: z.string().min(1),
  language: z.string().trim().min(1).optional(),
  isFavorite: z.boolean().optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  source: z.string().min(1).optional(),
  language: z.string().trim().min(1).optional(),
  isFavorite: z.boolean().optional(),
});

function invalid(c: any, error: z.ZodError): Response {
  return c.json({ ok: false, error: "invalid_request", issues: error.issues }, 400);
}

function unauthorized(c: any): Response {
  return c.json({ ok: false, error: "unauthorized" }, 401);
}

scriptsRoute.get("/manifest", async (c) => {
  const user = c.get("user");
  if (!user?.id) return unauthorized(c);

  const includeSource = c.req.query("include") === "source";
  const rows = await listScripts(getDb(c.env), user.id);
  return c.json(
    { ok: true, data: rows.map((row) => toManifestEntry(row, includeSource)) },
    200,
    { "Cache-Control": "private, no-store" },
  );
});

scriptsRoute.get("/:id", async (c) => {
  const user = c.get("user");
  if (!user?.id) return unauthorized(c);

  const row = await getScript(getDb(c.env), user.id, c.req.param("id"));
  if (!row) return c.json({ ok: false, error: "not_found" }, 404);
  return c.json({ ok: true, data: toRecord(row) }, 200, { "Cache-Control": "private, no-store" });
});

scriptsRoute.post("/", async (c) => {
  const user = c.get("user");
  if (!user?.id) return unauthorized(c);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "invalid_request" }, 400);
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return invalid(c, parsed.error);

  try {
    const row = await createScript(getDb(c.env), user.id, parsed.data);
    return c.json({ ok: true, data: toRecord(row) }, 201);
  } catch (err) {
    if (err instanceof ScriptNameConflictError || isNameConflictError(err)) {
      return c.json({ ok: false, error: "name_conflict" }, 409);
    }
    throw err;
  }
});

scriptsRoute.put("/:id", async (c) => {
  const user = c.get("user");
  if (!user?.id) return unauthorized(c);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: "invalid_request" }, 400);
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return invalid(c, parsed.error);

  try {
    const row = await updateScript(getDb(c.env), user.id, c.req.param("id"), parsed.data);
    if (!row) return c.json({ ok: false, error: "not_found" }, 404);
    return c.json({ ok: true, data: toRecord(row) });
  } catch (err) {
    if (err instanceof ScriptNameConflictError || isNameConflictError(err)) {
      return c.json({ ok: false, error: "name_conflict" }, 409);
    }
    throw err;
  }
});

scriptsRoute.delete("/:id", async (c) => {
  const user = c.get("user");
  if (!user?.id) return unauthorized(c);

  const removed = await deleteScript(getDb(c.env), user.id, c.req.param("id"));
  if (!removed) return c.json({ ok: false, error: "not_found" }, 404);
  return c.json({ ok: true });
});

export default scriptsRoute;
