/**
 * Tokenizer for the formula language.
 *
 * Port of terminal-data/src/terminal/formula/lexer.py
 * Produces a flat list of Token objects from a plain-text formula string.
 * All identifiers are normalised to uppercase.
 */

import { FormulaError } from "./errors.js";

export type TokenType =
  | "NUMBER"
  | "IDENT"
  | "DOT"
  | "LPAREN"
  | "RPAREN"
  | "COMMA"
  | "OP_ADD"
  | "OP_SUB"
  | "OP_MUL"
  | "OP_DIV"
  | "OP_GT"
  | "OP_LT"
  | "OP_GE"
  | "OP_LE"
  | "OP_EQ"
  | "OP_NE"
  | "KW_AND"
  | "KW_OR"
  | "KW_NOT"
  | "HASH"
  | "EOF";

export interface Token {
  readonly type: TokenType;
  readonly value: string;
  readonly pos: number;
}

const KEYWORDS: Record<string, TokenType> = {
  AND: "KW_AND",
  OR: "KW_OR",
  NOT: "KW_NOT",
};

const SINGLE_CHAR_OPS: Record<string, TokenType> = {
  "+": "OP_ADD",
  "-": "OP_SUB",
  "*": "OP_MUL",
  "/": "OP_DIV",
  ">": "OP_GT",
  "<": "OP_LT",
  "(": "LPAREN",
  ")": "RPAREN",
  ",": "COMMA",
  ".": "DOT",
  "#": "HASH",
};

const isDigit = (ch: string): boolean => ch >= "0" && ch <= "9";
const isAlpha = (ch: string): boolean =>
  (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
const isAlphaNum = (ch: string): boolean => isAlpha(ch) || isDigit(ch);

export function tokenize(formula: string): Token[] {
  if (!formula || formula.trim().length === 0) {
    throw new FormulaError("Formula cannot be empty", {
      formula,
      position: 0,
    });
  }

  const tokens: Token[] = [];
  let i = 0;
  const n = formula.length;

  while (i < n) {
    const ch = formula[i]!;

    // Skip whitespace
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      i++;
      continue;
    }

    // Two-character operators
    const two = formula.slice(i, i + 2);
    if (two === ">=") {
      tokens.push({ type: "OP_GE", value: ">=", pos: i });
      i += 2;
      continue;
    }
    if (two === "<=") {
      tokens.push({ type: "OP_LE", value: "<=", pos: i });
      i += 2;
      continue;
    }
    if (two === "==") {
      tokens.push({ type: "OP_EQ", value: "==", pos: i });
      i += 2;
      continue;
    }
    if (two === "!=") {
      tokens.push({ type: "OP_NE", value: "!=", pos: i });
      i += 2;
      continue;
    }

    // Single-char operators / punctuation
    const opType = SINGLE_CHAR_OPS[ch];
    if (opType !== undefined) {
      tokens.push({ type: opType, value: ch, pos: i });
      i++;
      continue;
    }

    // Numbers
    if (isDigit(ch)) {
      const start = i;
      while (i < n && isDigit(formula[i]!)) i++;
      if (i < n && formula[i] === ".") {
        // Only consume the dot if it's followed by a digit (otherwise it's a shift).
        if (i + 1 < n && isDigit(formula[i + 1]!)) {
          i++;
          while (i < n && isDigit(formula[i]!)) i++;
        }
      }
      tokens.push({ type: "NUMBER", value: formula.slice(start, i), pos: start });
      continue;
    }

    // Identifiers / keywords
    if (isAlpha(ch)) {
      const start = i;
      while (i < n && isAlphaNum(formula[i]!)) i++;
      const word = formula.slice(start, i).toUpperCase();
      const kw = KEYWORDS[word];
      tokens.push({ type: kw ?? "IDENT", value: word, pos: start });
      continue;
    }

    throw new FormulaError(`Unexpected character "${ch}"`, {
      formula,
      position: i,
      expected: "a number, field name, operator, or parenthesis",
    });
  }

  tokens.push({ type: "EOF", value: "", pos: n });
  return tokens;
}
