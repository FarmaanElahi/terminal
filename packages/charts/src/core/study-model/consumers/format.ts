import { formatCompact, formatPercent } from "../../utils.js";

export interface StudyFormatting {
  /**
   * Owning-scale/theme formatter. Defaults to `formatStudyModelValue`.
   */
  formatValue?: (
    value: number | null | undefined,
    format: string | undefined,
    precision: number | undefined,
  ) => string;
  /** Resolve a format from the owning scale, element, or study meta. */
  formatFor?: (elementId: string, fallback: string | undefined) => string | undefined;
  /** Resolve precision from the owning scale, element, or study meta. */
  precisionFor?: (elementId: string, fallback: number | undefined) => number | undefined;
}

export interface ResolvedStudyFormatting {
  format: string | undefined;
  precision: number | undefined;
  formatValue: NonNullable<StudyFormatting["formatValue"]>;
}

export function resolveStudyFormatting(
  formatting: StudyFormatting | undefined,
  elementId: string,
  format: string | undefined,
  precision: number | undefined,
): ResolvedStudyFormatting {
  const resolvedPrecision = formatting?.precisionFor?.(elementId, precision) ?? precision;
  return {
    format: formatting?.formatFor?.(elementId, format) ?? format,
    precision: clampPrecision(resolvedPrecision),
    formatValue: formatting?.formatValue ?? formatStudyModelValue,
  };
}

export function formatStudyModelValue(
  value: number | null | undefined,
  format: string | undefined,
  precision: number | undefined,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "";
  }
  const digits = clampPrecision(precision) ?? 2;
  if (format === "percent") {
    return formatPercent(value, digits);
  }
  if (format === "volume") {
    return precision === undefined ? formatCompact(value) : formatCompactWithDigits(value, digits);
  }
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function clampPrecision(precision: number | undefined): number | undefined {
  if (precision === undefined || !Number.isFinite(precision)) {
    return undefined;
  }
  return Math.min(20, Math.max(0, Math.trunc(precision)));
}

function formatCompactWithDigits(value: number, digits: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(digits)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(digits)}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(digits)}K`;
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}
