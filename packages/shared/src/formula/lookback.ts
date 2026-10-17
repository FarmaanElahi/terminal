/**
 * Static lookback analysis for formula ASTs.
 *
 * Port of terminal-data/src/terminal/formula/lookback.py
 *
 * Given a parsed AST, `computeLookback()` returns the minimum number of rows
 * required for the last output value to be numerically valid. This enables
 * selective slicing of large OHLCV buffers before evaluation.
 */

import type { Node } from "./ast.js";
import { FormulaError } from "./errors.js";
import { getFunc } from "./functions.js";

/** Conservative fallback when lookback cannot be determined statically. */
const FALLBACK = 500;

/** EMA warmup multiplier — after period × 3 bars, initial-condition bias < 1 %. */
const EMA_MULT = 3;

export function computeLookback(node: Node): number {
  return Math.max(1, lb(node));
}

function lb(node: Node): number {
  switch (node.kind) {
    case "num":
    case "str":
    case "field":
    case "var":
      return 1;
    case "alert":
      if (node.condition !== undefined) return lb(node.condition);
      return 1;
    case "unary":
      return lb(node.operand);
    case "binop":
      return Math.max(lb(node.left), lb(node.right));
    case "ternary":
      return Math.max(lb(node.cond), lb(node.trueExpr), lb(node.falseExpr));
    case "assign":
      return lb(node.expr);
    case "script": {
      let maxLb = 1;
      for (const stmt of node.statements) {
        maxLb = Math.max(maxLb, lb(stmt));
      }
      if (node.returns !== null) {
        maxLb = Math.max(maxLb, lb(node.returns));
      }
      return maxLb;
    }
    case "shift":
      return lb(node.expr) + node.periods;
    case "func":
      return funcLb(node);
  }
}

function funcLb(node: Extract<Node, { kind: "func" }>): number {
  let funcDef;
  try {
    funcDef = getFunc(node.name);
  } catch (err) {
    if (err instanceof FormulaError) return FALLBACK;
    throw err;
  }

  if (funcDef.lookback !== null) {
    let sourceLb = 1;
    if (funcDef.seriesArgIndices.size > 0) {
      const lbs: number[] = [];
      for (const i of funcDef.seriesArgIndices) {
        const arg = node.args[i];
        if (arg !== undefined) lbs.push(lb(arg));
      }
      if (lbs.length > 0) sourceLb = Math.max(...lbs);
    }
    const periodArgs: number[] = [];
    for (let i = 0; i < node.args.length; i++) {
      if (funcDef.seriesArgIndices.has(i)) continue;
      const arg = node.args[i];
      if (arg === undefined) continue;
      const v = literalInt(arg);
      if (v === null) return FALLBACK;
      periodArgs.push(v);
    }
    return funcDef.lookback(sourceLb, periodArgs);
  }

  let biggest = 0;
  for (const arg of node.args) {
    const v = literalInt(arg);
    if (v !== null && v > biggest) biggest = v;
  }
  return biggest > 0 ? biggest * EMA_MULT : FALLBACK;
}

function literalInt(node: Node): number | null {
  if (node.kind === "num") return Math.max(1, Math.trunc(node.value));
  return null;
}
