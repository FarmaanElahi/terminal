/**
 * Regression guard: Durable Object code paths must not create setInterval loops.
 * Intervals keep the isolate resident and prevent WebSocket hibernation.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SERVER_ROOT = fileURLToPath(new URL("..", import.meta.url));
const TIMER_FREE_DIRS = ["scanner", "alerts", "chart"];

function listSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listSourceFiles(full));
    } else if (entry.name.endsWith(".ts")) {
      files.push(full);
    }
  }
  return files;
}

function stripComments(source: string): string {
  return source
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*)/.test(line))
    .join("\n");
}

describe("Durable Object timer hygiene", () => {
  it("contains no setInterval calls in DO code paths", () => {
    const offenders = TIMER_FREE_DIRS.flatMap((dir) =>
      listSourceFiles(join(SERVER_ROOT, dir)),
    ).filter((file) => /\bsetInterval\s*\(/.test(stripComments(readFileSync(file, "utf8"))));

    expect(offenders).toEqual([]);
  });
});
