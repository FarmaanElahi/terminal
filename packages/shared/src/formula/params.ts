/**
 * Parameter preprocessor for multi-line formulas.
 *
 * Port of terminal-data/src/terminal/formula/params.py
 *
 * Extracts `param NAME = VALUE` declarations from the top of a formula and
 * returns the expression body + a params dict.
 */

import { FormulaError } from "./errors.js";
import { isKnownField } from "./fields.js";
import { registeredNames } from "./functions.js";

const RESERVED = new Set(["AND", "OR", "NOT", "PARAM"]);

const PARAM_RE =
  /^\s*param\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*$/i;

export function preprocess(
  formula: string,
): { body: string; params: Record<string, number> } {
  const params: Record<string, number> = {};
  const bodyLines: string[] = [];
  const lines = formula.split(/\r?\n/);

  for (let lineno = 0; lineno < lines.length; lineno++) {
    const raw = lines[lineno];
    if (raw === undefined) continue;
    const line = raw.trim();
    if (line === "") continue;

    const lowered = line.toLowerCase();
    if (lowered.startsWith("param ") || lowered.startsWith("param\t")) {
      const m = PARAM_RE.exec(line);
      if (m === null) {
        throw new FormulaError(
          `Invalid param syntax on line ${lineno + 1}. Expected: param NAME = NUMBER (e.g. "param d = 10")`,
          { formula },
        );
      }
      const name = (m[1] ?? "").toUpperCase();
      const value = parseFloat(m[2] ?? "0");

      if (RESERVED.has(name)) {
        throw new FormulaError(
          `"${name}" is a reserved keyword and cannot be used as a parameter name.`,
          { formula },
        );
      }
      if (isKnownField(name)) {
        throw new FormulaError(
          `"${name}" is already a field name and cannot be used as a parameter.`,
          { formula },
        );
      }
      if (registeredNames().includes(name)) {
        throw new FormulaError(
          `"${name}" is already a function name and cannot be used as a parameter.`,
          { formula },
        );
      }
      if (Object.prototype.hasOwnProperty.call(params, name)) {
        throw new FormulaError(
          `Parameter "${name}" is defined more than once.`,
          { formula },
        );
      }
      params[name] = value;
    } else {
      bodyLines.push(line);
    }
  }

  return { body: bodyLines.join("\n"), params };
}
