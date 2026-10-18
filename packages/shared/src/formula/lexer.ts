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
  | "STRING"
  | "IDENT"
  | "DOT"
  | "LPAREN"
  | "RPAREN"
  | "LBRACKET"
  | "RBRACKET"
  | "COMMA"
  | "QUESTION"
  | "COLON"
  | "SEMICOLON"
  | "NEWLINE"
  | "OP_ASSIGN"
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

const OTHER_SINGLE_CHAR_OPS: Record<string, TokenType> = {
  "+": "OP_ADD",
  "-": "OP_SUB",
  "*": "OP_MUL",
  "/": "OP_DIV",
  ">": "OP_GT",
  "<": "OP_LT",
  ",": "COMMA",
  ".": "DOT",
  "#": "HASH",
};

const LINE_CONTINUATION_TYPES = new Set<TokenType>([
  "KW_AND",
  "KW_OR",
  "KW_NOT",
  "OP_ADD",
  "OP_SUB",
  "OP_MUL",
  "OP_DIV",
  "OP_GT",
  "OP_LT",
  "OP_GE",
  "OP_LE",
  "OP_EQ",
  "OP_NE",
  "OP_ASSIGN",
  "COMMA",
  "QUESTION",
  "COLON",
  "LPAREN",
  "LBRACKET",
]);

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
  let parenDepth = 0;

  while (i < n) {
    const ch = formula[i];
    if (ch === undefined) break;

    // Single-line comment: // ...
    if (ch === "/" && i + 1 < n && formula[i + 1] === "/") {
      i += 2;
      while (i < n && formula[i] !== "\n") {
        i++;
      }
      continue;
    }

    // Multi-line comment: /* ... */
    if (ch === "/" && i + 1 < n && formula[i + 1] === "*") {
      i += 2;
      while (i + 1 < n && !(formula[i] === "*" && formula[i + 1] === "/")) {
        i++;
      }
      if (i + 1 < n) {
        i += 2;
      } else {
        i = n;
      }
      continue;
    }

    // Newlines: emit NEWLINE only outside parentheses / brackets and when not trailing an operator
    if (ch === "\n") {
      if (parenDepth === 0) {
        const lastTok = tokens.length > 0 ? tokens[tokens.length - 1] : undefined;
        if (
          lastTok !== undefined &&
          lastTok.type !== "NEWLINE" &&
          !LINE_CONTINUATION_TYPES.has(lastTok.type)
        ) {
          tokens.push({ type: "NEWLINE", value: "\n", pos: i });
        }
      }
      i++;
      continue;
    }

    // Skip horizontal whitespace and carriage return
    if (ch === " " || ch === "\t" || ch === "\r") {
      i++;
      continue;
    }

    // String literals: "..." and '...'
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i++;
      let val = "";
      while (i < n && formula[i] !== quote) {
        if (formula[i] === "\\") {
          i++;
          if (i >= n) {
            throw new FormulaError("Unterminated escape sequence in string", {
              formula,
              position: i,
            });
          }
          const esc = formula[i];
          if (esc === "n") val += "\n";
          else if (esc === "t") val += "\t";
          else if (esc === "r") val += "\r";
          else if (esc === "\\") val += "\\";
          else if (esc === quote) val += quote;
          else if (esc !== undefined) val += esc;
          i++;
        } else {
          const char = formula[i];
          if (char !== undefined) val += char;
          i++;
        }
      }
      if (i >= n) {
        throw new FormulaError("Unterminated string literal", {
          formula,
          position: start,
        });
      }
      i++; // consume closing quote
      tokens.push({ type: "STRING", value: val, pos: start });
      continue;
    }

    // Two-character operators
    const two = formula.slice(i, i + 2);
    if (two === ":=") {
      tokens.push({ type: "OP_ASSIGN", value: ":=", pos: i });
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

    // Single-character statement / structural operators
    if (ch === "=") {
      tokens.push({ type: "OP_ASSIGN", value: "=", pos: i });
      i++;
      continue;
    }
    if (ch === "?") {
      tokens.push({ type: "QUESTION", value: "?", pos: i });
      i++;
      continue;
    }
    if (ch === ":") {
      tokens.push({ type: "COLON", value: ":", pos: i });
      i++;
      continue;
    }
    if (ch === ";") {
      tokens.push({ type: "SEMICOLON", value: ";", pos: i });
      i++;
      continue;
    }
    if (ch === "[") {
      tokens.push({ type: "LBRACKET", value: "[", pos: i });
      parenDepth++;
      i++;
      continue;
    }
    if (ch === "]") {
      tokens.push({ type: "RBRACKET", value: "]", pos: i });
      if (parenDepth > 0) parenDepth--;
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "LPAREN", value: "(", pos: i });
      parenDepth++;
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "RPAREN", value: ")", pos: i });
      if (parenDepth > 0) parenDepth--;
      i++;
      continue;
    }

    // Single-char operators / punctuation
    const opType = OTHER_SINGLE_CHAR_OPS[ch];
    if (opType !== undefined) {
      tokens.push({ type: opType, value: ch, pos: i });
      i++;
      continue;
    }

    // Numbers
    if (isDigit(ch)) {
      const start = i;
      while (i < n) {
        const cur = formula[i];
        if (cur !== undefined && isDigit(cur)) {
          i++;
        } else {
          break;
        }
      }
      if (i < n && formula[i] === ".") {
        const nextChar = formula[i + 1];
        if (nextChar !== undefined && isDigit(nextChar)) {
          i++; // consume '.'
          while (i < n) {
            const cur = formula[i];
            if (cur !== undefined && isDigit(cur)) {
              i++;
            } else {
              break;
            }
          }
        }
      }
      tokens.push({ type: "NUMBER", value: formula.slice(start, i), pos: start });
      continue;
    }

    // Identifiers / keywords / dotted identifiers (ta.sma, math.round)
    if (isAlpha(ch)) {
      const start = i;
      while (i < n) {
        const cur = formula[i];
        if (cur !== undefined && isAlphaNum(cur)) {
          i++;
        } else {
          break;
        }
      }
      while (i < n && formula[i] === ".") {
        const nextChar = formula[i + 1];
        if (nextChar !== undefined && isAlpha(nextChar)) {
          i++; // consume '.'
          while (i < n) {
            const cur = formula[i];
            if (cur !== undefined && isAlphaNum(cur)) {
              i++;
            } else {
              break;
            }
          }
        } else {
          break;
        }
      }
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
