/**
 * AST node types produced by the formula parser.
 *
 * Port of terminal-data/src/terminal/formula/ast_nodes.py
 */

export type Node =
  | NumberLit
  | StringLit
  | FieldRef
  | VariableRef
  | Shift
  | Unary
  | BinOp
  | FuncCall
  | Assignment
  | Ternary
  | AlertCall
  | ScriptNode;

export interface NumberLit {
  readonly kind: "num";
  readonly value: number;
}

export interface StringLit {
  readonly kind: "str";
  readonly value: string;
}

export interface FieldRef {
  readonly kind: "field";
  /** Canonical short form: "C" | "O" | "H" | "L" | "V" | "T" | ... */
  readonly name: string;
}

export interface VariableRef {
  readonly kind: "var";
  readonly name: string;
}

export interface Shift {
  readonly kind: "shift";
  readonly expr: Node;
  readonly periods: number;
}

export type UnaryOperator = "-" | "NOT";

export interface Unary {
  readonly kind: "unary";
  readonly op: UnaryOperator;
  readonly operand: Node;
}

export type BinaryOperator =
  | "+"
  | "-"
  | "*"
  | "/"
  | ">"
  | "<"
  | ">="
  | "<="
  | "=="
  | "!="
  | "AND"
  | "OR";

export interface BinOp {
  readonly kind: "binop";
  readonly op: BinaryOperator;
  readonly left: Node;
  readonly right: Node;
}

export interface FuncCall {
  readonly kind: "func";
  readonly name: string;
  readonly args: readonly Node[];
}

export interface Assignment {
  readonly kind: "assign";
  readonly name: string;
  readonly expr: Node;
  readonly isReassign?: boolean;
}

export interface Ternary {
  readonly kind: "ternary";
  readonly cond: Node;
  readonly trueExpr: Node;
  readonly falseExpr: Node;
}

export interface AlertCall {
  readonly kind: "alert";
  readonly condition?: Node;
  readonly title?: string;
  readonly message: string;
  readonly freq?: string;
}

/** Backward-compatibility alias for AlertCall */
export type AlertCondition = AlertCall;

export interface ScriptNode {
  readonly kind: "script";
  readonly statements: readonly Node[];
  readonly returns: Node | null;
}

// --- convenience constructors ---

export const num = (value: number): NumberLit => ({ kind: "num", value });
export const str = (value: string): StringLit => ({ kind: "str", value });
export const field = (name: string): FieldRef => ({ kind: "field", name });
export const variable = (name: string): VariableRef => ({ kind: "var", name });
export const shift = (expr: Node, periods: number): Shift => ({
  kind: "shift",
  expr,
  periods,
});
export const unary = (op: UnaryOperator, operand: Node): Unary => ({
  kind: "unary",
  op,
  operand,
});
export const binop = (op: BinaryOperator, left: Node, right: Node): BinOp => ({
  kind: "binop",
  op,
  left,
  right,
});
export const func = (name: string, args: readonly Node[]): FuncCall => ({
  kind: "func",
  name,
  args,
});
export const assign = (
  name: string,
  expr: Node,
  isReassign?: boolean,
): Assignment => ({
  kind: "assign",
  name,
  expr,
  ...(isReassign ? { isReassign: true } : {}),
});
export const ternary = (
  cond: Node,
  trueExpr: Node,
  falseExpr: Node,
): Ternary => ({
  kind: "ternary",
  cond,
  trueExpr,
  falseExpr,
});
export const alertCondition = (
  condition: Node,
  title: string,
  message: string,
  freq?: string,
): AlertCall => ({
  kind: "alert",
  condition,
  title,
  message,
  ...(freq !== undefined ? { freq } : {}),
});
export const alertCall = (
  messageOrCondition: string | Node,
  messageOrFreq?: string,
  freq?: string,
): AlertCall => {
  if (typeof messageOrCondition === "string") {
    return {
      kind: "alert",
      message: messageOrCondition,
      ...(messageOrFreq !== undefined ? { freq: messageOrFreq } : {}),
    };
  }
  return {
    kind: "alert",
    condition: messageOrCondition,
    message: messageOrFreq ?? "Alert condition triggered",
    ...(freq !== undefined ? { freq } : {}),
  };
};
export const script = (
  statements: readonly Node[],
  returns: Node | null = null,
): ScriptNode => ({
  kind: "script",
  statements,
  returns,
});
