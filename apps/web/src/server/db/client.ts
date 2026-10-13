import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";
import type { Env } from "../env";

export function getDb(envOrDb: Env | D1Database | { DB: D1Database }) {
  const d1 = "DB" in envOrDb ? envOrDb.DB : (envOrDb as D1Database);
  return drizzle(d1, { schema });
}

export type Database = ReturnType<typeof getDb>;
export type AppDb = Database;
export { schema };
