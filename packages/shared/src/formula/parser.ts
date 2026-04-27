/**
 * Recursive-descent parser — formula string → AST.
 *
 * Port of terminal-data/src/terminal/formula/parser.py
 *
 * Grammar (lowest → highest precedence):
 *   or_expr     = and_expr ( "OR"  and_expr )*
 *   and_expr    = not_expr ( "AND" not_expr )*
 *   not_expr    = "NOT" not_expr | comparison
 *   comparison  = add_expr ( ( ">" | "<" | ">=" | "<=" | "==" | "!=" ) add_expr )?
 *   add_expr    = mul_expr ( ( "+" | "-" ) mul_expr )*
 *   mul_expr    = unary    ( ( "*" | "/" ) unary )*
 *   unary       = "-" unary | atom
 *   atom        = NUMBER
 *              | IDENT "(" args ")"     — function call
 *              | IDENT ( "." NUMBER )?  — field (with optional shift)
 *              | FUNCFIELD_PERIOD       — shorthand e.g. SMAC126 → SMA(C,126)
 *              | "(" or_expr ")"
 */

import {
  binop,
  field as makeField,
  func as makeFunc,
  num,
  shift as makeShift,
  unary as makeUnary,
  type BinaryOperator,
  type Node,
} from "./ast.js";
import { FormulaError } from "./errors.js";
import {
  fieldHelp,
  getDerivedBuilder,
  isColumnField,
  isDerivedField,
  resolve as resolveField,
  shorthandChars,
} from "./fields.js";
import { getFunc, registeredNames } from "./functions.js";
import { type Token, type TokenType, tokenize } from "./lexer.js";

export interface UserFuncDef {
  /** Expression body (no param lines). */
  readonly body: string;
  /** Default param values keyed by uppercase name. */
  readonly defaults: Readonly<Record<string, number>>;
}

export interface ParseOptions {
  params?: Readonly<Record<string, number>>;
  userFunctions?: Readonly<Record<string, UserFuncDef>>;
}

export function parse(formula: string, options: ParseOptions = {}): Node {
  const tokens = tokenize(formula);
  const parser = new Parser(tokens, formula, options);
  const node = parser.orExpr();
  parser.expect("EOF");
  return node;
}

class Parser {
  private pos = 0;
  private readonly params: Record<string, number>;
  private readonly userFunctions: Record<string, UserFuncDef>;

  constructor(
    private readonly tokens: Token[],
    private readonly formula: string,
    options: ParseOptions,
  ) {
    this.params = { ...(options.params ?? {}) };
    this.userFunctions = { ...(options.userFunctions ?? {}) };
  }

  // --- helpers ---

  private peek(): Token {
    return this.tokens[this.pos]!;
  }

  private advance(): Token {
    return this.tokens[this.pos++]!;
  }

  private match(...types: TokenType[]): Token | null {
    const tok = this.peek();
    if (types.includes(tok.type)) {
      this.pos++;
      return tok;
    }
    return null;
  }

  expect(t: TokenType): Token {
    const tok = this.peek();
    if (tok.type !== t) {
      throw new FormulaError(
        `Expected ${t} but got ${JSON.stringify(tok.value)}`,
        { formula: this.formula, position: tok.pos, expected: t },
      );
    }
    return this.advance();
  }

  // --- grammar ---

  orExpr(): Node {
    let left = this.andExpr();
    while (this.match("KW_OR")) {
      left = binop("OR", left, this.andExpr());
    }
    return left;
  }

  private andExpr(): Node {
    let left = this.notExpr();
    while (this.match("KW_AND")) {
      left = binop("AND", left, this.notExpr());
    }
    return left;
  }

  private notExpr(): Node {
    if (this.match("KW_NOT")) {
      return makeUnary("NOT", this.notExpr());
    }
    return this.comparison();
  }

  private static readonly CMP: Partial<Record<TokenType, BinaryOperator>> = {
    OP_GT: ">",
    OP_LT: "<",
    OP_GE: ">=",
    OP_LE: "<=",
    OP_EQ: "==",
    OP_NE: "!=",
  };

  private comparison(): Node {
    const left = this.addExpr();
    const tok = this.peek();
    const op = Parser.CMP[tok.type];
    if (op !== undefined) {
      this.advance();
      return binop(op, left, this.addExpr());
    }
    return left;
  }

  private addExpr(): Node {
    let left = this.mulExpr();
    for (;;) {
      const tok = this.match("OP_ADD", "OP_SUB");
      if (tok === null) break;
      const op: BinaryOperator = tok.type === "OP_ADD" ? "+" : "-";
      left = binop(op, left, this.mulExpr());
    }
    return left;
  }

  private mulExpr(): Node {
    let left = this.unary();
    for (;;) {
      const tok = this.match("OP_MUL", "OP_DIV");
      if (tok === null) break;
      const op: BinaryOperator = tok.type === "OP_MUL" ? "*" : "/";
      left = binop(op, left, this.unary());
    }
    return left;
  }

  private unary(): Node {
    if (this.match("OP_SUB")) {
      return makeUnary("-", this.unary());
    }
    return this.atom();
  }

  private atom(): Node {
    const tok = this.peek();

    if (tok.type === "NUMBER") {
      this.advance();
      return num(parseFloat(tok.value));
    }

    if (tok.type === "IDENT") {
      this.advance();
      const name = tok.value;

      // Function call: IDENT "(" args ")"
      if (this.peek().type === "LPAREN") {
        const node = this.parseFuncCall(name, tok.pos);
        return this.tryShift(node);
      }

      // Known field reference
      const canonical = resolveField(name);
      if (canonical !== undefined) {
        if (isDerivedField(canonical)) {
          const builder = getDerivedBuilder(canonical)!;
          return this.tryShift(builder());
        }
        return this.parseField(canonical, tok.pos);
      }

      // Shorthand: SMAC126 → SMA(C, 126)
      const shorthand = this.tryParseShorthand(name, tok.pos);
      if (shorthand !== null) return this.tryShift(shorthand);

      // User-defined param
      if (Object.prototype.hasOwnProperty.call(this.params, name)) {
        return num(this.params[name]!);
      }

      // User-defined function
      if (Object.prototype.hasOwnProperty.call(this.userFunctions, name)) {
        return this.tryShift(this.expandUserFunc(name, tok.pos));
      }

      return this.parseField(name, tok.pos);
    }

    if (tok.type === "LPAREN") {
      this.advance();
      const inner = this.orExpr();
      this.expect("RPAREN");
      return this.tryShift(inner);
    }

    throw new FormulaError(`Unexpected token ${JSON.stringify(tok.value)}`, {
      formula: this.formula,
      position: tok.pos,
      expected: "a number, field name, function call, or '('",
    });
  }

  private tryShift(node: Node): Node {
    if (this.peek().type !== "DOT") return node;
    this.advance();
    const numTok = this.peek();
    if (numTok.type !== "NUMBER") {
      throw new FormulaError(
        'Shift value must be a positive integer after "."',
        { formula: this.formula, position: numTok.pos },
      );
    }
    this.advance();
    const periods = Math.trunc(parseFloat(numTok.value));
    if (periods === 0) {
      throw new FormulaError(
        "Shift of 0 means the current bar — remove the .0 suffix",
        { formula: this.formula, position: numTok.pos },
      );
    }
    if (periods < 0) {
      throw new FormulaError("Shift value must be a positive integer.", {
        formula: this.formula,
        position: numTok.pos,
      });
    }
    return makeShift(node, periods);
  }

  private parseField(name: string, pos: number): Node {
    const canonical = resolveField(name);
    if (canonical === undefined || !isColumnField(canonical)) {
      throw new FormulaError(
        `"${name}" is not a recognised field. Valid fields: ${fieldHelp()}`,
        { formula: this.formula, position: pos },
      );
    }
    let node: Node = makeField(canonical);
    if (this.peek().type === "DOT") {
      this.advance();
      const numTok = this.peek();
      if (numTok.type !== "NUMBER") {
        throw new FormulaError(
          `Shift value must be a positive integer. "${name}.${numTok.value}" is not valid — try C.1, C.21, C.252, etc.`,
          { formula: this.formula, position: numTok.pos },
        );
      }
      this.advance();
      const periods = Math.trunc(parseFloat(numTok.value));
      if (periods === 0) {
        throw new FormulaError(
          `Shift of 0 means the current bar — just write ${canonical} instead of ${canonical}.0`,
          { formula: this.formula, position: numTok.pos },
        );
      }
      if (periods < 0) {
        throw new FormulaError("Shift value must be a positive integer.", {
          formula: this.formula,
          position: numTok.pos,
        });
      }
      node = makeShift(node, periods);
    }
    return node;
  }

  private parseFuncCall(name: string, pos: number): Node {
    const funcDef = getFunc(name, { formula: this.formula, position: pos });
    this.expect("LPAREN");
    const args: Node[] = [];
    if (this.peek().type !== "RPAREN") {
      args.push(this.orExpr());
      while (this.match("COMMA")) {
        args.push(this.orExpr());
      }
    }
    this.expect("RPAREN");
    if (args.length !== funcDef.nArgs) {
      const sig = `${name}(${Array.from({ length: funcDef.nArgs }, (_, i) => `arg${i + 1}`).join(", ")})`;
      throw new FormulaError(
        `${name} requires ${funcDef.nArgs} arguments. Expected ${sig}. Got ${args.length}.`,
        { formula: this.formula, position: pos },
      );
    }
    return makeFunc(name.toUpperCase(), args);
  }

  private tryParseShorthand(name: string, pos: number): Node | null {
    const funcNames = registeredNames();
    const shorthands = shorthandChars();
    // Try longest match first so that e.g. HIGHEST vs H doesn't shadow a real HIGHEST() call.
    // (Our registry doesn't have overlapping prefixes, but keep stable ordering — longest first.)
    const sorted = [...funcNames].sort((a, b) => b.length - a.length);
    for (const fn of sorted) {
      if (!name.startsWith(fn)) continue;
      const rest = name.slice(fn.length);
      if (rest.length === 0) continue;
      const fieldChar = rest[0]!;
      if (!shorthands.has(fieldChar)) continue;
      const periodStr = rest.slice(1);
      if (periodStr.length === 0) {
        throw new FormulaError(
          `"${name}" looks like shorthand for ${fn}(${fieldChar}, ??) but is missing the period number. Try ${fn}${fieldChar}20 or ${fn}(${fieldChar}, 20).`,
          {
            formula: this.formula,
            position: pos,
            hint: `${fn}${fieldChar}20`,
          },
        );
      }
      if (!/^\d+$/.test(periodStr)) continue;
      const period = parseInt(periodStr, 10);
      if (period === 0) {
        throw new FormulaError(
          `Period must be a positive integer. "${name}" has period 0.`,
          { formula: this.formula, position: pos },
        );
      }
      const funcDef = getFunc(fn, { formula: this.formula, position: pos });
      if (funcDef.nArgs !== 2) continue;
      return makeFunc(fn, [makeField(fieldChar), num(period)]);
    }
    return null;
  }

  private expandUserFunc(funcId: string, _pos: number): Node {
    const udf = this.userFunctions[funcId]!;
    const overrides: Record<string, number> = {};

    while (this.peek().type === "HASH") {
      this.advance(); // consume '#'
      const nameTok = this.peek();
      if (nameTok.type !== "IDENT") {
        throw new FormulaError("Expected parameter name after '#'", {
          formula: this.formula,
          position: nameTok.pos,
        });
      }
      this.advance();
      const paramName = nameTok.value;

      if (this.peek().type !== "HASH") {
        throw new FormulaError(
          `Expected "#" and a value after parameter name "${paramName}"`,
          { formula: this.formula, position: this.peek().pos },
        );
      }
      this.advance();
      const valTok = this.peek();
      if (valTok.type !== "NUMBER") {
        throw new FormulaError(
          `Expected a number value for parameter "${paramName}"`,
          { formula: this.formula, position: valTok.pos },
        );
      }
      this.advance();
      if (!Object.prototype.hasOwnProperty.call(udf.defaults, paramName)) {
        const avail = Object.keys(udf.defaults).sort().join(", ");
        throw new FormulaError(
          `"${paramName}" is not a parameter of this formula. Available parameters: ${avail}`,
          { formula: this.formula, position: nameTok.pos },
        );
      }
      overrides[paramName] = parseFloat(valTok.value);
    }

    const merged = { ...udf.defaults, ...overrides };
    return parse(udf.body, {
      params: merged,
      userFunctions: this.userFunctions,
    });
  }
}
