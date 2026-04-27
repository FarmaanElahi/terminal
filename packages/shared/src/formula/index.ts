/** Public API for the formula engine. */

export { FormulaError } from "./errors.js";
export type { FormulaErrorOptions } from "./errors.js";

export type {
  Node,
  NumberLit,
  FieldRef,
  Shift,
  Unary,
  BinOp,
  FuncCall,
  UnaryOperator,
  BinaryOperator,
} from "./ast.js";

export { tokenize } from "./lexer.js";
export type { Token, TokenType } from "./lexer.js";

export {
  OHLCV_INDEX,
  allFieldNames,
  fieldHelp,
  isKnownField,
  resolve as resolveField,
} from "./fields.js";

export { registeredNames, hasFunc } from "./functions.js";

export { parse } from "./parser.js";
export type { ParseOptions, UserFuncDef } from "./parser.js";

export { computeLookback } from "./lookback.js";

export { evaluate, evaluateLast } from "./evaluator.js";
export type { OhlcvView, EvalResult } from "./evaluator.js";

export { preprocess } from "./params.js";
