/**
 * Recursive-descent parser — formula string → AST.
 *
 * Port of terminal-data/src/terminal/formula/parser.py
 *
 * Grammar (lowest → highest precedence):
 *   script      = ( statement ( ( "\n" | ";" ) statement )* )?
 *   statement   = assignment | alertcondition | alert | expr
 *   assignment  = IDENT ( "=" | ":=" ) expr
 *   expr        = ternary
 *   ternary     = or_expr ( "?" expr ":" expr )?
 *   or_expr     = and_expr ( "OR"  and_expr )*
 *   and_expr    = not_expr ( "AND" not_expr )*
 *   not_expr    = "NOT" not_expr | comparison
 *   comparison  = add_expr ( ( ">" | "<" | ">=" | "<=" | "==" | "!=" ) add_expr )?
 *   add_expr    = mul_expr ( ( "+" | "-" ) mul_expr )*
 *   mul_expr    = unary    ( ( "*" | "/" ) unary )*
 *   unary       = "-" unary | atom
 *   atom        = NUMBER
 *              | STRING
 *              | IDENT "(" args ")"     — function call
 *              | IDENT ( "." NUMBER )?  — field / var (with optional shift)
 *              | FUNCFIELD_PERIOD       — shorthand e.g. SMAC126 → SMA(C,126)
 *              | "(" expr ")"
 */

import {
  alertCall,
  alertCondition,
  assign,
  binop,
  field as makeField,
  func as makeFunc,
  num,
  script,
  shift as makeShift,
  str,
  ternary,
  unary as makeUnary,
  variable,
  type AlertCall,
  type AlertCondition,
  type Assignment,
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
import { evaluate, type OhlcvView } from "./evaluator.js";

export interface UserFuncDef {
  /** Expression body (no param lines). */
  readonly body: string;
  /** Default param values keyed by uppercase name. */
  readonly defaults: Readonly<Record<string, number>>;
}

export interface ParseOptions {
  params?: Readonly<Record<string, number>>;
  userFunctions?: Readonly<Record<string, UserFuncDef>>;
  variables?: ReadonlySet<string> | readonly string[];
}

export function parse(formula: string, options: ParseOptions = {}): Node {
  const tokens = tokenize(formula);
  const parser = new Parser(tokens, formula, options);
  return parser.parseTopLevel();
}

export interface AlertEventDef {
  readonly title: string;
  readonly message: string;
  readonly freq?: string;
}

export interface ValidatedAlertFormula {
  readonly ast: Node;
  readonly events: readonly AlertEventDef[];
}

export function validateScreenerFormula(
  formula: string,
  options: ParseOptions = {},
): Node {
  const ast = parse(formula, options);

  if (hasAlertNodes(ast)) {
    throw new FormulaError(
      "alertcondition() and alert() cannot be used in screener filters or columns",
      { formula },
    );
  }

  if (ast.kind === "script" && ast.returns === null) {
    throw new FormulaError(
      "Screener formula has no return expression (only assignments found)",
      { formula },
    );
  }

  return ast;
}

export function validateAlertFormula(
  formula: string,
  options: ParseOptions = {},
): ValidatedAlertFormula {
  const ast = parse(formula, options);

  const events: AlertEventDef[] = [];
  collectAlertEvents(ast, events);

  if (events.length === 0) {
    if (ast.kind === "script" && ast.returns === null) {
      throw new FormulaError("Alert formula has no condition to trigger on", {
        formula,
      });
    }
    events.push({
      title: "Alert",
      message: "Alert condition triggered",
    });
  }

  return { ast, events };
}

export function validateScriptAlertFormula(
  formula: string,
  options: ParseOptions = {},
): ValidatedAlertFormula {
  const ast = parse(formula, options);

  const events: AlertEventDef[] = [];
  collectAlertEvents(ast, events);

  if (events.length === 0) {
    throw new FormulaError("Script alert must contain at least one alert() call", {
      formula,
    });
  }

  return { ast, events };
}

export function validatePlotFormula(
  formula: string,
  options: ParseOptions = {},
): Node {
  const ast = parse(formula, options);

  if (hasAlertNodes(ast)) {
    throw new FormulaError("alert() cannot be used in plot formula", {
      formula,
    });
  }

  if (ast.kind === "script" && ast.returns === null) {
    throw new FormulaError(
      "Plot formula has no return expression (only assignments found)",
      { formula },
    );
  }

  // Create synthetic 50-bar OHLCV buffer to verify return type is numeric
  const len = 50;
  const open = new Float64Array(len);
  const high = new Float64Array(len);
  const low = new Float64Array(len);
  const close = new Float64Array(len);
  const volume = new Float64Array(len);
  const timestamp = new Float64Array(len);
  const baseTime = 1700000000000;

  for (let i = 0; i < len; i++) {
    const p = 100 + i * 0.5 + Math.sin(i / 5) * 2;
    open[i] = p - 0.2;
    high[i] = p + 1.0;
    low[i] = p - 1.0;
    close[i] = p;
    volume[i] = 1000 + i * 10;
    timestamp[i] = baseTime + i * 60000;
  }

  const dummyOhlcv: OhlcvView = {
    length: len,
    open,
    high,
    low,
    close,
    volume,
    timestamp,
  };

  function isBooleanExpression(node: Node): boolean {
    if (node.kind === "binop") {
      const op = node.op;
      if (
        op === ">" ||
        op === "<" ||
        op === ">=" ||
        op === "<=" ||
        op === "==" ||
        op === "!=" ||
        op === "AND" ||
        op === "OR"
      ) {
        return true;
      }
    }
    if (node.kind === "unary" && node.op === "NOT") {
      return true;
    }
    if (node.kind === "func") {
      const name = node.name.toUpperCase();
      if (name === "CROSSOVER" || name === "CROSSUNDER" || name === "CROSS") {
        return true;
      }
    }
    if (node.kind === "script") {
      if (node.returns !== null) {
        return isBooleanExpression(node.returns);
      }
    }
    return false;
  }

  if (isBooleanExpression(ast)) {
    throw new FormulaError(
      "Plot formula must return a numeric value, not a boolean condition",
      { formula },
    );
  }

  const evalResult = evaluate(ast, dummyOhlcv);
  if (evalResult.dtype === "bool") {
    throw new FormulaError(
      "Plot formula must return a numeric value, not a boolean condition",
      { formula },
    );
  }

  return ast;
}

function hasAlertNodes(node: Node): boolean {
  if (node.kind === "alert") return true;
  if (node.kind === "script") {
    for (const stmt of node.statements) {
      if (hasAlertNodes(stmt)) return true;
    }
    if (node.returns !== null && hasAlertNodes(node.returns)) return true;
  }
  if (node.kind === "assign") {
    return hasAlertNodes(node.expr);
  }
  if (node.kind === "ternary") {
    return (
      hasAlertNodes(node.cond) ||
      hasAlertNodes(node.trueExpr) ||
      hasAlertNodes(node.falseExpr)
    );
  }
  if (node.kind === "binop") {
    return hasAlertNodes(node.left) || hasAlertNodes(node.right);
  }
  if (node.kind === "unary") {
    return hasAlertNodes(node.operand);
  }
  if (node.kind === "shift") {
    return hasAlertNodes(node.expr);
  }
  if (node.kind === "func") {
    for (const arg of node.args) {
      if (hasAlertNodes(arg)) return true;
    }
  }
  return false;
}

function collectAlertEvents(node: Node, events: AlertEventDef[]): void {
  if (node.kind === "alert") {
    events.push({
      title: node.title ?? "Alert",
      message: node.message,
      freq: node.freq,
    });
  } else if (node.kind === "script") {
    for (const stmt of node.statements) {
      collectAlertEvents(stmt, events);
    }
    if (node.returns !== null) {
      collectAlertEvents(node.returns, events);
    }
  }
}

class Parser {
  private pos = 0;
  private readonly params: Record<string, number>;
  private readonly userFunctions: Record<string, UserFuncDef>;
  private readonly declaredVariables = new Set<string>();

  constructor(
    private readonly tokens: Token[],
    private readonly formula: string,
    options: ParseOptions,
  ) {
    this.params = { ...(options.params ?? {}) };
    this.userFunctions = { ...(options.userFunctions ?? {}) };

    if (options.variables) {
      for (const v of options.variables) {
        this.declaredVariables.add(v.toUpperCase());
      }
    }

    // Pre-scan for assignment statements in tokens to identify variables in advance
    for (let i = 0; i < tokens.length - 1; i++) {
      const tok = tokens[i];
      const next = tokens[i + 1];
      if (
        tok !== undefined &&
        tok.type === "IDENT" &&
        next !== undefined &&
        next.type === "OP_ASSIGN"
      ) {
        this.declaredVariables.add(tok.value);
      }
    }
  }

  // --- helpers ---

  private peek(): Token {
    const tok = this.tokens[this.pos];
    if (tok !== undefined) return tok;
    return { type: "EOF", value: "", pos: this.formula.length };
  }

  private advance(): Token {
    const tok = this.peek();
    this.pos++;
    return tok;
  }

  private lookahead(offset: number): Token {
    const idx = this.pos + offset;
    if (idx < this.tokens.length) {
      const tok = this.tokens[idx];
      if (tok !== undefined) return tok;
    }
    return { type: "EOF", value: "", pos: this.formula.length };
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

  private skipSeparators(): void {
    while (this.match("NEWLINE", "SEMICOLON") !== null) {
      // consume all separators
    }
  }

  // --- top-level script parsing ---

  parseTopLevel(): Node {
    this.skipSeparators();
    if (this.peek().type === "EOF") {
      throw new FormulaError("Formula cannot be empty", {
        formula: this.formula,
        position: 0,
      });
    }

    const statements: Node[] = [];
    let returns: Node | null = null;

    while (this.peek().type !== "EOF") {
      this.skipSeparators();
      if (this.peek().type === "EOF") break;

      if (this.isAssignmentStart()) {
        const stmt = this.parseAssignment();
        statements.push(stmt);
      } else if (this.isAlertConditionStart()) {
        const stmt = this.parseAlertCondition();
        statements.push(stmt);
      } else if (this.isAlertStart()) {
        const stmt = this.parseAlert();
        statements.push(stmt);
      } else {
        const expr = this.parseExpression();
        this.skipSeparators();
        if (this.peek().type === "EOF") {
          returns = expr;
          break;
        } else {
          statements.push(expr);
        }
      }
    }

    // 100% backward compatibility: single expression with no statements returns the node directly
    if (statements.length === 0 && returns !== null) {
      return returns;
    }

    return script(statements, returns);
  }

  private isAssignmentStart(): boolean {
    if (this.peek().type !== "IDENT") return false;
    const next = this.lookahead(1);
    return next.type === "OP_ASSIGN";
  }

  private parseAssignment(): Assignment {
    const identTok = this.expect("IDENT");
    const name = identTok.value;
    this.declaredVariables.add(name);
    const assignTok = this.expect("OP_ASSIGN");
    const isReassign = assignTok.value === ":=";
    const expr = this.parseExpression();
    return assign(name, expr, isReassign);
  }

  private isAlertConditionStart(): boolean {
    return (
      this.peek().type === "IDENT" &&
      this.peek().value === "ALERTCONDITION" &&
      this.lookahead(1).type === "LPAREN"
    );
  }

  private isAlertStart(): boolean {
    return (
      this.peek().type === "IDENT" &&
      this.peek().value === "ALERT" &&
      this.lookahead(1).type === "LPAREN"
    );
  }

  private parseAlertCondition(): AlertCall {
    this.expect("IDENT"); // ALERTCONDITION
    this.expect("LPAREN");

    const condition = this.parseExpression();
    let title = "Alert";
    let message = "Condition triggered";
    let freq: string | undefined = undefined;

    let posArg = 1;
    while (this.match("COMMA") !== null) {
      if (
        this.peek().type === "IDENT" &&
        this.lookahead(1).type === "OP_ASSIGN"
      ) {
        const paramName = this.advance().value;
        this.advance(); // consume =
        const val = this.parseStringOrIdentValue();
        if (paramName === "TITLE") title = val;
        else if (paramName === "MESSAGE") message = val;
        else if (paramName === "FREQ") freq = val;
      } else {
        const val = this.parseStringOrIdentValue();
        if (posArg === 1) title = val;
        else if (posArg === 2) message = val;
        else if (posArg === 3) freq = val;
        posArg++;
      }
    }

    this.expect("RPAREN");
    return alertCondition(condition, title, message, freq);
  }

  private parseAlert(): AlertCall {
    this.expect("IDENT"); // ALERT
    this.expect("LPAREN");

    let condition: Node | undefined = undefined;
    let message: string | undefined = undefined;
    let freq: string | undefined = undefined;

    // Check if the first argument is a named parameter: e.g. message=, condition=, freq=
    if (
      this.peek().type === "IDENT" &&
      (this.lookahead(1).type === "OP_ASSIGN" || this.lookahead(1).value === "=")
    ) {
      while (this.peek().type !== "RPAREN") {
        const paramName = this.advance().value;
        this.advance(); // consume =
        if (paramName === "CONDITION") {
          condition = this.parseExpression();
        } else if (paramName === "MESSAGE") {
          message = this.parseStringOrIdentValue();
        } else if (paramName === "FREQ") {
          freq = this.parseStringOrIdentValue();
        } else {
          this.parseExpression();
        }
        if (this.match("COMMA") === null) break;
      }
    } else {
      // Positional arguments:
      // If first token is STRING: alert("Message", [freq])
      if (this.peek().type === "STRING") {
        message = this.advance().value;
        if (this.match("COMMA") !== null) {
          if (
            this.peek().type === "IDENT" &&
            (this.lookahead(1).type === "OP_ASSIGN" || this.lookahead(1).value === "=")
          ) {
            const pName = this.advance().value;
            this.advance();
            const val = this.parseStringOrIdentValue();
            if (pName === "FREQ") freq = val;
          } else if (this.peek().type !== "RPAREN") {
            freq = this.parseStringOrIdentValue();
          }
        }
      } else if (this.peek().type !== "RPAREN") {
        // First argument is condition expression: alert(condition, [message], [freq])
        condition = this.parseExpression();
        if (this.match("COMMA") !== null) {
          if (
            this.peek().type === "IDENT" &&
            (this.lookahead(1).type === "OP_ASSIGN" || this.lookahead(1).value === "=")
          ) {
            while (this.peek().type !== "RPAREN") {
              const pName = this.advance().value;
              this.advance();
              const val = this.parseStringOrIdentValue();
              if (pName === "MESSAGE") message = val;
              else if (pName === "FREQ") freq = val;
              if (this.match("COMMA") === null) break;
            }
          } else if (this.peek().type === "STRING") {
            message = this.advance().value;
            if (this.match("COMMA") !== null) {
              if (
                this.peek().type === "IDENT" &&
                (this.lookahead(1).type === "OP_ASSIGN" || this.lookahead(1).value === "=")
              ) {
                const pName = this.advance().value;
                this.advance();
                const val = this.parseStringOrIdentValue();
                if (pName === "FREQ") freq = val;
              } else if (this.peek().type !== "RPAREN") {
                freq = this.parseStringOrIdentValue();
              }
            }
          } else if (this.peek().type !== "RPAREN") {
            // Could be freq directly: alert(cond, "once_per_bar")
            const val = this.parseStringOrIdentValue();
            if (val === "once" || val.startsWith("once_") || val === "every_time") {
              freq = val;
            } else {
              message = val;
            }
          }
        }
      }
    }

    this.expect("RPAREN");

    if (condition !== undefined) {
      return alertCall(condition, message ?? "Alert condition triggered", freq);
    }
    return alertCall(message ?? "Alert triggered", freq);
  }

  private parseStringOrIdentValue(): string {
    const tok = this.peek();
    if (tok.type === "STRING") {
      this.advance();
      return tok.value;
    }
    if (tok.type === "IDENT") {
      this.advance();
      return tok.value;
    }
    throw new FormulaError(
      `Expected string literal but got ${JSON.stringify(tok.value)}`,
      { formula: this.formula, position: tok.pos },
    );
  }

  // --- expression grammar ---

  parseExpression(): Node {
    return this.ternary();
  }

  private ternary(): Node {
    const cond = this.orExpr();
    if (this.match("QUESTION") !== null) {
      const trueExpr = this.parseExpression();
      this.expect("COLON");
      const falseExpr = this.parseExpression();
      return ternary(cond, trueExpr, falseExpr);
    }
    return cond;
  }

  orExpr(): Node {
    let left = this.andExpr();
    while (this.match("KW_OR") !== null) {
      left = binop("OR", left, this.andExpr());
    }
    return left;
  }

  private andExpr(): Node {
    let left = this.notExpr();
    while (this.match("KW_AND") !== null) {
      left = binop("AND", left, this.notExpr());
    }
    return left;
  }

  private notExpr(): Node {
    if (this.match("KW_NOT") !== null) {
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
    if (this.match("OP_SUB") !== null) {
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

    if (tok.type === "STRING") {
      this.advance();
      return str(tok.value);
    }

    if (tok.type === "IDENT") {
      this.advance();
      const name = tok.value;

      // Special alert functions parsed as AST nodes
      if (name === "ALERTCONDITION" && this.peek().type === "LPAREN") {
        this.pos--; // restore IDENT for parseAlertCondition
        return this.parseAlertCondition();
      }
      if (name === "ALERT" && this.peek().type === "LPAREN") {
        this.pos--; // restore IDENT for parseAlert
        return this.parseAlert();
      }

      // Function call: IDENT "(" args ")"
      if (this.peek().type === "LPAREN") {
        const node = this.parseFuncCall(name, tok.pos);
        return this.tryShift(node);
      }

      // 1. Single-char OHLCV field + integer: /^([COHLV])(\d+)$/ exclusively shifts key OHLCV fields
      const ohlcvMatch = /^([COHLV])(\d+)$/.exec(name);
      if (ohlcvMatch) {
        const fieldChar = ohlcvMatch[1] ?? "";
        const period = parseInt(ohlcvMatch[2] ?? "0", 10);
        if (period === 0) {
          throw new FormulaError(
            `Shift of 0 means the current bar — just write ${fieldChar} instead of ${name}`,
            { formula: this.formula, position: tok.pos },
          );
        }
        const fieldNode = makeField(fieldChar);
        return this.tryShift(makeShift(fieldNode, period));
      }

      // 2. Known field reference (C, CLOSE, HLC3, etc.)
      const canonical = resolveField(name);
      if (canonical !== undefined) {
        if (isDerivedField(canonical)) {
          const builder = getDerivedBuilder(canonical);
          if (builder !== undefined) {
            return this.tryShift(builder());
          }
        }
        return this.parseField(canonical, tok.pos);
      }

      // 3. Shorthand: SMAC126 → SMA(C, 126)
      const shorthand = this.tryParseShorthand(name, tok.pos);
      if (shorthand !== null) return this.tryShift(shorthand);

      // 4. User-defined param
      if (Object.prototype.hasOwnProperty.call(this.params, name)) {
        const pVal = this.params[name] ?? 0;
        return num(pVal);
      }

      // 5. User-defined function
      if (Object.prototype.hasOwnProperty.call(this.userFunctions, name)) {
        return this.tryShift(this.expandUserFunc(name, tok.pos));
      }

      // 6. Registered 0-arg function (e.g. TR or NA) without parens
      if (getFuncSafe(name)?.minArgs === 0) {
        return this.tryShift(makeFunc(getFuncSafe(name)?.name ?? name, []));
      }

      // 7. Series variable defined in script or declared in options
      if (this.declaredVariables.has(name)) {
        return this.tryShift(variable(name));
      }

      // If not recognized, throw unknown field error
      return this.parseField(name, tok.pos);
    }

    if (tok.type === "LPAREN") {
      this.advance();
      const inner = this.parseExpression();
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
    for (;;) {
      if (this.peek().type === "DOT") {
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
        node = makeShift(node, periods);
        continue;
      }
      if (this.peek().type === "LBRACKET") {
        this.advance();
        const numTok = this.peek();
        if (numTok.type !== "NUMBER") {
          throw new FormulaError(
            'Shift index must be a non-negative integer inside "[]"',
            { formula: this.formula, position: numTok.pos },
          );
        }
        this.advance();
        this.expect("RBRACKET");
        const periods = Math.trunc(parseFloat(numTok.value));
        if (periods < 0) {
          throw new FormulaError("Shift index cannot be negative.", {
            formula: this.formula,
            position: numTok.pos,
          });
        }
        if (periods > 0) {
          node = makeShift(node, periods);
        }
        continue;
      }
      break;
    }
    return node;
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
    } else if (this.peek().type === "LBRACKET") {
      this.advance();
      const numTok = this.peek();
      if (numTok.type !== "NUMBER") {
        throw new FormulaError(
          'Shift index must be a non-negative integer inside "[]"',
          { formula: this.formula, position: numTok.pos },
        );
      }
      this.advance();
      this.expect("RBRACKET");
      const periods = Math.trunc(parseFloat(numTok.value));
      if (periods < 0) {
        throw new FormulaError("Shift index cannot be negative.", {
          formula: this.formula,
          position: numTok.pos,
        });
      }
      if (periods > 0) {
        node = makeShift(node, periods);
      }
    }
    return node;
  }

  private parseFuncCall(name: string, pos: number): Node {
    const funcDef = getFunc(name, { formula: this.formula, position: pos });
    this.expect("LPAREN");
    const args: Node[] = [];
    if (this.peek().type !== "RPAREN") {
      args.push(this.parseExpression());
      while (this.match("COMMA") !== null) {
        args.push(this.parseExpression());
      }
    }
    this.expect("RPAREN");

    if (args.length < funcDef.minArgs || args.length > funcDef.maxArgs) {
      const sig = `${funcDef.name}(${Array.from({ length: funcDef.nArgs }, (_, i) => `arg${i + 1}`).join(", ")})`;
      throw new FormulaError(
        `${funcDef.name} requires ${funcDef.nArgs} arguments. Expected ${sig}. Got ${args.length}.`,
        { formula: this.formula, position: pos },
      );
    }

    const normalizedArgs = funcDef.normalizeArgs ? funcDef.normalizeArgs(args) : args;
    return makeFunc(funcDef.name, normalizedArgs);
  }

  private tryParseShorthand(name: string, pos: number): Node | null {
    const funcNames = registeredNames();
    const shorthands = shorthandChars();
    const sorted = [...funcNames].sort((a, b) => b.length - a.length);

    for (const fn of sorted) {
      if (!name.startsWith(fn)) continue;
      const rest = name.slice(fn.length);
      if (rest.length === 0) continue;
      const fieldChar = rest[0];
      if (fieldChar === undefined || !shorthands.has(fieldChar)) continue;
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
      if (funcDef.maxArgs !== 2) continue;
      return makeFunc(fn, [makeField(fieldChar), num(period)]);
    }
    return null;
  }

  private expandUserFunc(funcId: string, _pos: number): Node {
    const udf = this.userFunctions[funcId];
    if (udf === undefined) {
      throw new FormulaError(`User function "${funcId}" not found.`, {
        formula: this.formula,
      });
    }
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

function getFuncSafe(name: string) {
  try {
    return getFunc(name);
  } catch {
    return undefined;
  }
}
