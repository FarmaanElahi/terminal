/**
 * Pine Script Validation and Compilation Service
 *
 * Bridges the user's Pine Script code with @opus-aether-ai/pine-transpiler.
 */

import {
  canTranspilePineScript,
  extractMetadata,
  transpileToPineJS,
  type TranspileResult,
} from "@opus-aether-ai/pine-transpiler";
import type { ValidationResult } from "../types.js";

/**
 * Validate Pine Script code and optionally compile to PineJS indicator factory.
 */
export function validatePineScript(
  code: string,
  scriptId: string = "user_script",
  scriptName: string = "User Indicator"
): ValidationResult {
  const trimmed = code.trim();
  if (!trimmed) {
    return {
      valid: false,
      id: scriptId,
      name: scriptName,
      errors: [{ message: "Pine Script code is empty." }],
    };
  }

  // 1. Check transpiler compatibility
  const check = canTranspilePineScript(trimmed);
  if (!check.transpilable) {
    return {
      valid: false,
      id: scriptId,
      name: scriptName,
      errors: [
        {
          message: check.reason || "Script uses unsupported Pine Script features or constructs.",
        },
      ],
    };
  }

  // 2. Extract metadata
  try {
    const meta = extractMetadata(trimmed);
    const resolvedName = meta.title || scriptName;

    // 3. Transpile to PineJS
    const transpileRes: TranspileResult = transpileToPineJS(trimmed, scriptId, resolvedName);

    if (!transpileRes.success) {
      return {
        valid: false,
        id: scriptId,
        name: resolvedName,
        errors: [
          {
            message: transpileRes.error?.message || "Failed to transpile Pine Script to PineJS.",
            line: (transpileRes.error as { line?: number })?.line,
            column: (transpileRes.error as { column?: number })?.column,
          },
        ],
      };
    }

    return {
      valid: true,
      id: scriptId,
      name: resolvedName,
      errors: [],
      indicatorFactory: transpileRes.indicatorFactory as unknown as ValidationResult["indicatorFactory"],
    };
  } catch (err) {
    return {
      valid: false,
      id: scriptId,
      name: scriptName,
      errors: [
        {
          message: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }
}
