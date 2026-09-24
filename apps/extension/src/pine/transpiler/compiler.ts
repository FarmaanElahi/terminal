/**
 * Pine Script Transpiler & Language Validator Service
 *
 * Transpiles Pine Script (v5/v6) into TradingView Charting Library PineJS objects
 * and provides language server syntax validation.
 */

import { transpileToPineJS } from "@opus-aether-ai/pine-transpiler";
import type {
  CustomStudy,
  PineJSRuntime,
  ValidationError,
  ValidationResult,
} from "../types.js";

/**
 * Extract indicator or study title from source text.
 */
export function extractIndicatorName(source: string, fallback = "Custom Indicator"): string {
  if (!source) return fallback;
  const match = source.match(/(?:indicator|study)\s*\(\s*["']([^"']+)["']/i);
  return match?.[1]?.trim() || fallback;
}

/**
 * Sanitize name into a valid indicator ID.
 */
export function sanitizeIndicatorId(name: string): string {
  const sanitized = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");
  return sanitized || "custom_ind_" + Date.now();
}

/**
 * Parse line and column from an error string if available.
 */
export function parseErrorPosition(
  message: string,
  explicitLine?: number,
  explicitCol?: number
): { line?: number; column?: number } {
  if (typeof explicitLine === "number" && !isNaN(explicitLine)) {
    return { line: explicitLine, column: explicitCol };
  }

  const atMatch = message.match(/at\s+(\d+):(\d+)/i);
  if (atMatch && atMatch[1] && atMatch[2]) {
    return { line: parseInt(atMatch[1], 10), column: parseInt(atMatch[2], 10) };
  }

  const lineColMatch = message.match(/line\s+(\d+)(?:,\s*col(?:umn)?\s+(\d+))?/i);
  if (lineColMatch && lineColMatch[1]) {
    return {
      line: parseInt(lineColMatch[1], 10),
      column: lineColMatch[2] ? parseInt(lineColMatch[2], 10) : undefined,
    };
  }

  const colonMatch = message.match(/(\d+):(\d+)/);
  if (colonMatch && colonMatch[1] && colonMatch[2]) {
    return { line: parseInt(colonMatch[1], 10), column: parseInt(colonMatch[2], 10) };
  }

  return { line: explicitLine, column: explicitCol };
}

/**
 * Validate and compile a Pine Script string.
 */
export function validateAndCompilePineScript(source: string): ValidationResult {
  const trimmed = (source || "").trim();
  const name = extractIndicatorName(trimmed, "Custom Indicator");
  const id = sanitizeIndicatorId(name);

  if (!trimmed) {
    return {
      valid: false,
      id,
      name,
      errors: [{ message: "Pine Script source code is empty.", line: 1, column: 1 }],
    };
  }

  // Basic check for indicator() or study() declaration
  if (!/(?:indicator|study)\s*\(/.test(trimmed)) {
    return {
      valid: false,
      id,
      name,
      errors: [
        {
          message: 'Pine Script must contain an indicator("Title", overlay=...) declaration.',
          line: 1,
          column: 1,
        },
      ],
    };
  }

  try {
    const result = transpileToPineJS(trimmed, id, name);

    if (!result.success || !result.indicatorFactory) {
      const errorMsg = result.error || "Syntax error in Pine Script";
      const { line, column } = parseErrorPosition(errorMsg, result.errorLine, result.errorColumn);
      return {
        valid: false,
        id,
        name,
        errors: [{ message: errorMsg, line, column }],
      };
    }

    const originalFactory = result.indicatorFactory;
    const compiledJs = (originalFactory as unknown as { __pineJsBody?: string }).__pineJsBody;

    // Wrap factory with TradingView v3.6.31 metainfo compatibility
    const compatibleFactory = (PineJS: PineJSRuntime): CustomStudy => {
      const study = originalFactory(PineJS as any) as unknown as CustomStudy;
      if (study && study.metainfo) {
        if (!study.metainfo.format) {
          study.metainfo.format = { type: "inherit" };
        }
        if (study.metainfo.precision === undefined) {
          study.metainfo.precision = 2;
        }
      }
      return study;
    };

    return {
      valid: true,
      id,
      name,
      errors: [],
      compiledJs,
      indicatorFactory: compatibleFactory,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const { line, column } = parseErrorPosition(msg);
    return {
      valid: false,
      id,
      name,
      errors: [{ message: msg, line, column }],
    };
  }
}
