/**
 * AST node types produced by the formula parser.
 *
 * Port of terminal-data/src/terminal/formula/ast_nodes.py
 */

export type Node =
  | NumberLit
  | FieldRef
  | Shift
  | Unary
  | BinOp
  | FuncCall;

export interface NumberLit {
  readonly kind: "num";
  readonly value: number;
}

export interface FieldRef {
  readonly kind: "field";
  /** Canonical short form: "C" | "O" | "H" | "L" | "V" | "T" | ... */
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

// --- convenience constructors (internal) ---

export const num = (value: number): NumberLit => ({ kind: "num", value });
export const field = (name: string): FieldRef => ({ kind: "field", name });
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
