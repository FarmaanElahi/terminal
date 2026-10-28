/**
 * Regenerate the PineTS completion catalog from the installed pinets types.
 * Run: node src/client/components/charts/side-panel/pine-editor/scripts/generate-builtins.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../../../../../../node_modules/pinets/dist/types/namespaces");
const namespaces = ["ta", "math", "input", "request", "array", "matrix", "strategy", "map"];
const out = ["/** Generated from pinets types. Do not edit by hand. */", "", "export interface PineBuiltin {", "  label: string;", "  detail?: string;", "}", "", "export const PINE_NAMESPACE_BUILTINS: Record<string, PineBuiltin[]> = {"];

for (const ns of namespaces) {
  const dir = path.join(root, ns, "methods");
  if (!fs.existsSync(dir)) continue;
  const names = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".d.ts"))
    .map((file) => file.slice(0, -5))
    .sort();
  out.push(`  ${ns}: [`);
  for (const name of names) out.push(`    { label: ${JSON.stringify(name)} },`);
  out.push("  ],");
}

out.push("};", "");
const target = path.resolve(here, "../editor/pine-builtins.generated.ts");
fs.writeFileSync(target, out.join("\n"));
console.log(`Wrote ${target}`);
