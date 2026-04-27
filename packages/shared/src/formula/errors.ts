/**
 * FormulaError — user-facing error with position, expected tokens, and hint.
 *
 * Port of terminal-data/src/terminal/formula/errors.py
 */

export interface FormulaErrorOptions {
  formula?: string;
  position?: number;
  expected?: string;
  hint?: string;
}

export class FormulaError extends Error {
  public readonly userMessage: string;
  public readonly formula: string;
  public readonly position: number | undefined;
  public readonly expected: string | undefined;
  public readonly hint: string | undefined;

  constructor(message: string, options: FormulaErrorOptions = {}) {
    const { formula = "", position, expected, hint } = options;
    const parts: string[] = [`FormulaError: ${message}`];
    if (formula) {
      parts.push(`  Formula:  ${formula}`);
      if (position !== undefined) {
        parts.push(`  Position: ${" ".repeat(position)}^`);
      }
    }
    if (expected) parts.push(`  Expected: ${expected}`);
    if (hint) parts.push(`  Hint:     ${hint}`);
    super(parts.join("\n"));
    this.name = "FormulaError";
    this.userMessage = message;
    this.formula = formula;
    this.position = position;
    this.expected = expected;
    this.hint = hint;
  }
}
