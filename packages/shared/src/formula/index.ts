/** Public API for the formula engine. */

export { FormulaError } from "./errors.js";
export type { FormulaErrorOptions } from "./errors.js";

export type {
  Node,
  NumberLit,
  StringLit,
  FieldRef,
  VariableRef,
  Shift,
  Unary,
  BinOp,
  FuncCall,
  Assignment,
  Ternary,
  AlertCondition,
  AlertCall,
  ScriptNode,
  UnaryOperator,
  BinaryOperator,
} from "./ast.js";

export {
  num,
  str,
  field,
  variable,
  shift,
  unary,
  binop,
  func,
  assign,
  ternary,
  alertCondition,
  alertCall,
  script,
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

export { registeredNames, hasFunc, getFunc, canonicalName } from "./functions.js";

export {
  parse,
  validateScreenerFormula,
  validateAlertFormula,
  validateScriptAlertFormula,
  validatePlotFormula,
} from "./parser.js";
export type {
  ParseOptions,
  UserFuncDef,
  AlertEventDef,
  ValidatedAlertFormula,
} from "./parser.js";

export { computeLookback } from "./lookback.js";

export { evaluate, evaluateScript, evaluateLast } from "./evaluator.js";
export type { OhlcvView, EvalResult, AlertEvent } from "./evaluator.js";

export { preprocess } from "./params.js";
