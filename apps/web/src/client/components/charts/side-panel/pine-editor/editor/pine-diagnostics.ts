/** Static Pine checks + PineTS error position mapping. */
import type { Diagnostic } from "@codemirror/lint";

export interface PineErrorPosition {
  line: number;
  column?: number;
}

export function versionOf(source: string): number | null {
  const match = source.match(/^\s*\/\/\s*@version\s*=\s*(\d+)/m);
  return match?.[1] ? Number(match[1]) : null;
}

export function declarationTitle(source: string): string | null {
  const match = source.match(/(?:indicator|strategy)\s*\(\s*["']([^"']+)["']/);
  return match?.[1]?.trim() || null;
}

export function hasDeclaration(source: string): boolean {
  return /^\s*(indicator|strategy|library)\s*\(/m.test(source);
}

function offsetOf(lines: string[], line: number, column = 1): number {
  let offset = 0;
  for (let i = 0; i < Math.max(0, line - 1) && i < lines.length; i++) {
    offset += (lines[i]?.length ?? 0) + 1;
  }
  return Math.min(offset + Math.max(0, column - 1), lines.join("\n").length);
}

function lineLength(lines: string[], line: number): number {
  return lines[Math.max(0, line - 1)]?.length ?? 0;
}

export function parsePineErrorPosition(message: string, error?: unknown): PineErrorPosition | null {
  const anyError = error as { lineNumber?: number; line?: number; column?: number; columnNumber?: number } | undefined;
  if (typeof anyError?.lineNumber === "number") {
    return { line: anyError.lineNumber, column: anyError.columnNumber ?? anyError.column };
  }
  if (typeof anyError?.line === "number") {
    return { line: anyError.line, column: anyError.column };
  }

  const patterns = [
    /line\s+(\d+)\s*,?\s*(?:column|col)\s*(\d+)/i,
    /(?:at|on)\s+(\d+):(\d+)/i,
    /\((\d+):(\d+)\)/,
    /line\s+(\d+)/i,
    /(\d+):(\d+)/,
  ];
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match?.[1]) {
      return { line: Number(match[1]), column: match[2] ? Number(match[2]) : undefined };
    }
  }
  return null;
}

export function lintPineSource(source: string): Diagnostic[] {
  const lines = source.split("\n");
  const diagnostics: Diagnostic[] = [];

  if (!source.trim()) {
    diagnostics.push({
      from: 0,
      to: 0,
      severity: "error",
      message: "Script is empty.",
      source: "Pine",
    });
    return diagnostics;
  }

  const version = versionOf(source);
  if (version === null) {
    diagnostics.push({
      from: 0,
      to: Math.min(lines[0]?.length ?? 0, 40),
      severity: "warning",
      message: "Missing //@version=6 directive.",
      source: "Pine",
    });
  } else if (version !== 5 && version !== 6) {
    diagnostics.push({
      from: 0,
      to: Math.min(lines[0]?.length ?? 0, 40),
      severity: "warning",
      message: `Pine v${version} is not supported by PineTS. Use v5 or v6.`,
      source: "Pine",
    });
  }

  if (!hasDeclaration(source)) {
    diagnostics.push({
      from: 0,
      to: Math.min(lines[0]?.length ?? 0, 60),
      severity: "error",
      message: "Script must declare indicator(), strategy(), or library().",
      source: "Pine",
    });
  }

  lines.forEach((line, index) => {
    const code = line.replace(/\/\/.*$/, "");
    const quotes = (code.match(/(^|[^\\])["']/g) ?? []).length;
    if (quotes % 2 !== 0) {
      const column = Math.max(0, line.search(/["']/));
      diagnostics.push({
        from: offsetOf(lines, index + 1, column + 1),
        to: offsetOf(lines, index + 1, lineLength(lines, index + 1) + 1),
        severity: "error",
        message: "Unclosed string literal.",
        source: "Pine",
      });
    }
  });

  return diagnostics;
}

export function errorDiagnostic(source: string, error: Error): Diagnostic {
  const lines = source.split("\n");
  const position = parsePineErrorPosition(error.message, error);
  const from = position ? offsetOf(lines, position.line, position.column ?? 1) : 0;
  const to = position
    ? Math.min(from + Math.max(1, lineLength(lines, position.line)), source.length)
    : Math.min(source.length, 1);
  return {
    from: Math.min(from, source.length),
    to: Math.min(Math.max(to, from + 1), source.length),
    severity: "error",
    message: error.message,
    source: "PineTS",
  };
}
