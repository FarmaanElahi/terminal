import type { AlertStudyInputs, AlertStudyPlotOperand } from "./types.js";

/** Stable JSON with sorted keys so equivalent inputs hash identically. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
}

/** FNV-1a 32-bit; deterministic and dependency-free. */
export function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Hash the calculation-relevant study inputs. Hosts should strip presentation
 * values (line color/width) before calling this; the hash is intentionally
 * based on the exact values stored in the alert definition.
 */
export function computeStudyInputsHash(studyType: string, inputs: AlertStudyInputs): string {
  return stableHash(`${studyType}|${stableStringify(inputs)}`);
}

/** Deterministic event identity shared by local tabs and server retries. */
export function computeAlertEventId(
  alertId: string,
  barTime: number,
  direction: string,
  sequence: number,
): string {
  return `ae_${stableHash(`${alertId}|${barTime}|${direction}|${sequence}`)}`;
}

export function studyPlotOperand(
  studyType: string,
  studyName: string,
  plotId: string,
  inputs: AlertStudyInputs,
  inputsHash?: string,
): AlertStudyPlotOperand {
  const snapshot = { ...inputs };
  return {
    kind: "studyPlot",
    studyType,
    studyName,
    plotId,
    inputs: snapshot,
    inputsHash: inputsHash ?? computeStudyInputsHash(studyType, snapshot),
  };
}
