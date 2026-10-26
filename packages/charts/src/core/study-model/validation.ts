import type {
  BarSpace,
  StudyDiagnostic,
  StudyLimits,
} from "./types.js";

export interface StudyValidationDiagnostic extends StudyDiagnostic {
  /** JSON-style path inside the validated value. */
  path: string;
}

export interface StudyValidationResult<T> {
  ok: boolean;
  value: T | null;
  diagnostics: StudyValidationDiagnostic[];
}

export interface ValidateOutputOptions {
  limits?: StudyLimits;
  /**
   * Host primary timeline, oldest first. When supplied, bar-aligned times must
   * be exact members and bar-space start/end indices must agree with it.
   */
  barTimes?: readonly number[];
}

export interface ValidateRunOptions extends ValidateOutputOptions {
  /** Alert declaration ids known to the host, when available. */
  declaredAlertIds?: readonly string[];
}

export const DEFAULT_STUDY_LIMITS: Required<StudyLimits> = {
  maxValueSeries: 64,
  maxCandleSeries: 16,
  maxMarkerOutputs: 64,
  maxMarkerPoints: 20_000,
  maxFills: 64,
  maxBands: 64,
  maxBackgroundRuns: 4_096,
  maxPriceLines: 64,
  maxDrawings: 3_000,
  maxLines: 500,
  maxBoxes: 500,
  maxLabels: 500,
  maxLinefills: 500,
  maxPolylines: 100,
  maxTables: 9,
  maxTableCells: 10_000,
  maxTrades: 20_000,
  maxProfiles: 8,
  maxAlertsPerRun: 1_000,
  maxDataRequestsPerRun: 64,
  maxOutputBytes: 32 * 1024 * 1024,
  maxComputeMs: 20_000,
};

export type DiagnosticScope = StudyDiagnostic["scope"];

export class ValidationContext {
  readonly diagnostics: StudyValidationDiagnostic[] = [];

  get ok(): boolean {
    return !this.diagnostics.some((diagnostic) => diagnostic.severity === "error");
  }

  add(
    scope: DiagnosticScope,
    code: string,
    message: string,
    path: string,
    severity: StudyDiagnostic["severity"] = "error",
    elementId?: string,
  ): void {
    const diagnostic: StudyValidationDiagnostic = {
      scope,
      severity,
      code,
      message,
      path,
    };
    if (elementId !== undefined) {
      diagnostic.elementId = elementId;
    }
    this.diagnostics.push(diagnostic);
  }

  error(
    scope: DiagnosticScope,
    code: string,
    message: string,
    path: string,
    elementId?: string,
  ): void {
    this.add(scope, code, message, path, "error", elementId);
  }

  warning(
    scope: DiagnosticScope,
    code: string,
    message: string,
    path: string,
    elementId?: string,
  ): void {
    this.add(scope, code, message, path, "warning", elementId);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function readRecord(
  value: unknown,
  path: string,
  context: ValidationContext,
  scope: DiagnosticScope,
): Record<string, unknown> | null {
  if (!isRecord(value)) {
    context.error(scope, "invalid-type", "Expected an object", path);
    return null;
  }
  return value;
}

export function readArray(
  value: unknown,
  path: string,
  context: ValidationContext,
  scope: DiagnosticScope,
): unknown[] | null {
  if (!Array.isArray(value)) {
    context.error(scope, "invalid-type", "Expected an array", path);
    return null;
  }
  return value;
}

export function readString(
  object: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
  scope: DiagnosticScope,
  required = true,
): string | null {
  const value = object[key];

  if (value === undefined || value === null) {
    if (required) {
      context.error(scope, "missing-field", `Missing required field '${key}'`, path);
    }
    return null;
  }

  if (typeof value !== "string" || value.length === 0) {
    context.error(scope, "invalid-field", `Field '${key}' must be a non-empty string`, path);
    return null;
  }

  return value;
}

export function readNumber(
  object: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
  scope: DiagnosticScope,
  required = true,
): number | null {
  const value = object[key];

  if (value === undefined || value === null) {
    if (required) {
      context.error(scope, "missing-field", `Missing required field '${key}'`, path);
    }
    return null;
  }

  if (typeof value !== "number" || !Number.isFinite(value)) {
    context.error(scope, "non-finite", `Field '${key}' must be a finite number`, path);
    return null;
  }

  return value;
}

export function readInteger(
  object: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
  scope: DiagnosticScope,
  required = true,
): number | null {
  const value = readNumber(object, key, path, context, scope, required);
  if (value === null) {
    return null;
  }
  if (!Number.isInteger(value)) {
    context.error(scope, "invalid-field", `Field '${key}' must be an integer`, path);
    return null;
  }
  return value;
}

export function readBoolean(
  object: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
  scope: DiagnosticScope,
  required = true,
): boolean | null {
  const value = object[key];

  if (value === undefined || value === null) {
    if (required) {
      context.error(scope, "missing-field", `Missing required field '${key}'`, path);
    }
    return null;
  }

  if (typeof value !== "boolean") {
    context.error(scope, "invalid-field", `Field '${key}' must be a boolean`, path);
    return null;
  }

  return value;
}

export function readEnum<T extends string>(
  object: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  path: string,
  context: ValidationContext,
  scope: DiagnosticScope,
  required = true,
): T | null {
  const value = readString(object, key, path, context, scope, required);
  if (value === null) {
    return null;
  }
  if (!allowed.includes(value as T)) {
    context.error(
      scope,
      "invalid-value",
      `Field '${key}' must be one of: ${allowed.join(", ")}`,
      path,
    );
    return null;
  }
  return value as T;
}

export interface BarGeometry {
  startIndex: number;
  endIndex: number;
  chartBarCount: number;
  intervalMs: number;
  minTime: number;
  lastChartTime: number;
  maxTime: number;
  maxFutureBars: number;
  /** First time in the run's own primary window. */
  runStartTime: number;
  /** Last time in the run's own primary window. */
  runEndTime: number;
  times?: ReadonlySet<number>;
}

export function buildBarGeometry(
  barSpace: Record<string, unknown>,
  path: string,
  context: ValidationContext,
  barTimes?: readonly number[],
): BarGeometry | null {
  const startIndex = readInteger(barSpace, "startIndex", `${path}.startIndex`, context, "study");
  const endIndex = readInteger(barSpace, "endIndex", `${path}.endIndex`, context, "study");
  const chartBarCount = readInteger(
    barSpace,
    "chartBarCount",
    `${path}.chartBarCount`,
    context,
    "study",
  );
  const startTime = readNumber(barSpace, "startTime", `${path}.startTime`, context, "study");
  const endTime = readNumber(barSpace, "endTime", `${path}.endTime`, context, "study");
  const intervalMs = readNumber(barSpace, "intervalMs", `${path}.intervalMs`, context, "study");
  const maxFutureBars =
    readInteger(barSpace, "maxFutureBars", `${path}.maxFutureBars`, context, "study", false) ?? 500;

  if (
    startIndex === null ||
    endIndex === null ||
    chartBarCount === null ||
    startTime === null ||
    endTime === null ||
    intervalMs === null
  ) {
    return null;
  }

  if (startIndex < 0) {
    context.error("study", "invalid-range", "barSpace.startIndex must be >= 0", path);
    return null;
  }
  if (endIndex < startIndex) {
    context.error("study", "invalid-range", "barSpace.endIndex must be >= startIndex", path);
    return null;
  }
  if (chartBarCount <= 0) {
    context.error("study", "invalid-range", "barSpace.chartBarCount must be > 0", path);
    return null;
  }
  if (endIndex >= chartBarCount) {
    context.error(
      "study",
      "invalid-range",
      "barSpace.endIndex must be inside chartBarCount",
      path,
    );
    return null;
  }
  if (endTime < startTime) {
    context.error("study", "invalid-range", "barSpace.endTime must be >= startTime", path);
    return null;
  }
  if (intervalMs <= 0) {
    context.error("study", "invalid-range", "barSpace.intervalMs must be > 0", path);
    return null;
  }
  if (maxFutureBars < 0) {
    context.error("study", "invalid-range", "barSpace.maxFutureBars must be >= 0", path);
    return null;
  }

  if (barTimes === undefined) {
    const expectedEndTime = startTime + (endIndex - startIndex) * intervalMs;
    if (endTime !== expectedEndTime) {
      context.error(
        "study",
        "bar-space-mismatch",
        "barSpace.endTime must match startTime/endIndex/intervalMs when barTimes is absent",
        path,
      );
    }
  }

  const chartStartTime = startTime - startIndex * intervalMs;
  const lastChartTime = chartStartTime + (chartBarCount - 1) * intervalMs;
  let times: ReadonlySet<number> | undefined;

  let resolvedMinTime = chartStartTime;
  if (barTimes !== undefined) {
    if (barTimes.length < chartBarCount) {
      context.error(
        "study",
        "bar-space-mismatch",
        "barTimes must cover chartBarCount",
        path,
      );
    }
    const startAt = barTimes[startIndex];
    const endAt = barTimes[endIndex];
    if (startAt !== startTime) {
      context.error(
        "study",
        "bar-space-mismatch",
        "barTimes[startIndex] must equal barSpace.startTime",
        path,
      );
    }
    if (endAt !== endTime) {
      context.error(
        "study",
        "bar-space-mismatch",
        "barTimes[endIndex] must equal barSpace.endTime",
        path,
      );
    }
    times = new Set(barTimes);
    resolvedMinTime = barTimes[0] ?? chartStartTime;
  }

  const lastActualTime = barTimes?.[chartBarCount - 1] ?? lastChartTime;
  return {
    startIndex,
    endIndex,
    chartBarCount,
    intervalMs,
    minTime: resolvedMinTime,
    lastChartTime: lastActualTime,
    maxTime: lastActualTime + maxFutureBars * intervalMs,
    maxFutureBars,
    runStartTime: startTime,
    runEndTime: endTime,
    times,
  };
}

export function validateTime(
  time: number | null,
  geometry: BarGeometry | null,
  path: string,
  context: ValidationContext,
  scope: DiagnosticScope,
  elementId?: string,
  allowExclusiveRunEnd = false,
  allowFuture = false,
): boolean {
  if (time === null) {
    return false;
  }

  if (geometry === null) {
    return true;
  }

  if (time < geometry.minTime || time > geometry.maxTime) {
    context.error(
      scope,
      "outside-bar-space",
      "Bar-aligned time is outside the chart history/future window",
      path,
      elementId,
    );
    return false;
  }

  const runEnd = allowExclusiveRunEnd
    ? geometry.runEndTime + geometry.intervalMs
    : geometry.runEndTime;
  if (
    scope !== "drawing"
    && (time < geometry.runStartTime || (!allowFuture && time > runEnd))
  ) {
    context.error(
      scope,
      "outside-run-range",
      "Bar-aligned time is outside the run's primary window",
      path,
      elementId,
    );
    return false;
  }

  if (time <= geometry.lastChartTime) {
    if (geometry.times !== undefined) {
      if (!geometry.times.has(time)) {
        context.error(
          scope,
          "off-primary-timeline",
          "Bar-aligned time is not on the primary timeline",
          path,
          elementId,
        );
        return false;
      }
    } else {
      const offset = time - geometry.minTime;
      if (offset % geometry.intervalMs !== 0) {
        context.error(
          scope,
          "off-primary-timeline",
          "Bar-aligned time is not on the nominal primary grid",
          path,
          elementId,
        );
        return false;
      }
    }
  }

  if (time > geometry.lastChartTime) {
    const futureOffset = time - geometry.lastChartTime;
    if (futureOffset % geometry.intervalMs !== 0) {
      context.error(
        scope,
        "off-primary-timeline",
        "Future bar time is not an interval slot",
        path,
        elementId,
      );
      return false;
    }
  }

  return true;
}

export function validateBarIndex(
  index: number | null,
  geometry: BarGeometry | null,
  path: string,
  context: ValidationContext,
  scope: DiagnosticScope,
  elementId?: string,
  allowExclusiveRunEnd = false,
): boolean {
  if (index === null) {
    return false;
  }

  if (!Number.isInteger(index)) {
    context.error(
      scope,
      "invalid-bar-index",
      "Drawing bar index must be an integer",
      path,
      elementId,
    );
    return false;
  }

  if (geometry === null) {
    return true;
  }

  const chartIndex = resolveBarIndex(geometry, index);
  const maxIndex = geometry.chartBarCount - 1 + geometry.maxFutureBars;

  // Drawings are explicitly positioned. Negative run-local indices are valid
  // for suffix runs and can be clipped by the renderer; only the future limit
  // needs rejection here.
  if (chartIndex > maxIndex) {
    context.error(
      scope,
      "outside-bar-space",
      "Drawing bar index resolves outside the chart future window",
      path,
      elementId,
    );
    return false;
  }

  return true;
}

export function resolveBarIndex(
  space: Pick<BarGeometry, "startIndex">,
  runLocalIndex: number,
): number {
  return space.startIndex + runLocalIndex;
}

export class IdRegistry {
  private readonly ids = new Map<string, string>();

  register(
    id: string | null,
    path: string,
    context: ValidationContext,
    scope: DiagnosticScope,
  ): void {
    if (id === null) {
      return;
    }

    const previous = this.ids.get(id);
    if (previous !== undefined) {
      context.error(
        scope,
        "duplicate-id",
        `Element id '${id}' is already used at ${previous}`,
        path,
      );
      return;
    }

    this.ids.set(id, path);
  }
}

export function checkLimit(
  context: ValidationContext,
  path: string,
  label: string,
  count: number,
  max: number,
): void {
  if (count > max) {
    context.error(
      "study",
      "limit-exceeded",
      `${label} exceeds the configured limit of ${max}`,
      path,
    );
  }
}

const FORBIDDEN_KEYS = new Set([
  "plots",
  "valueShape",
  "inputSchema",
  "inputSchemas",
  "inputValues",
  "propValues",
  "inputs",
  "props",
  "native",
  "ast",
  "context",
  "runtime",
  "runtimeContext",
  "compiled",
  "paneId",
  "ownScale",
  "anchorTime",
  "_compareSeries",
  "_injectCompareResults",
  "compareRestoreMode",
  "token",
  "result",
  "colors",
  "texts",
  "dashes",
  "bodyColors",
  "wickColors",
  "borderColors",
]);

const OUTPUT_ONLY_FORBIDDEN_KEYS = new Set(["session"]);

const OUTPUT_SIDECAR_KEYS = new Set([
  "alerts",
  "warnings",
  "diagnostics",
  "logs",
  "strategy",
  "roundedTrades",
  "dataTrace",
  "engine",
]);

const TOP_LEVEL_LEGACY_KEYS = ["levels", "bands"] as const;

interface ScanOptions {
  topLevel?: boolean;
  allowRunSidecars?: boolean;
}

function isArrayIndexKey(key: string): boolean {
  const index = Number(key);
  return (
    Number.isInteger(index) &&
    index >= 0 &&
    index < 4_294_967_295 &&
    String(index) === key
  );
}

function isDataTraceSessionPath(path: string): boolean {
  return /^run\.dataTrace\[\d+\]\.session$/.test(path);
}

/**
 * Reject deleted fields, run sidecars inside the scene, and non-serializable
 * values before schema checks. Never throws on cyclic or class-instance input.
 */
export function scanForbiddenValue(
  value: unknown,
  path: string,
  context: ValidationContext,
  options: ScanOptions = {},
  seen: WeakSet<object> = new WeakSet<object>(),
): void {
  if (typeof value === "function") {
    context.error("study", "non-serializable", "Functions are not allowed in output", path);
    return;
  }

  if (typeof value === "symbol" || typeof value === "bigint") {
    context.error(
      "study",
      "non-serializable",
      "Symbols and bigints are not allowed in output",
      path,
    );
    return;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      context.error("study", "non-finite", "NaN and Infinity are not valid output numbers", path);
    }
    return;
  }

  if (value === null || typeof value !== "object") {
    return;
  }

  if (seen.has(value)) {
    context.error("study", "non-serializable", "Cyclic object reference is not allowed", path);
    return;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    let prototype: object | null;
    try {
      prototype = Object.getPrototypeOf(value);
    } catch {
      seen.delete(value);
      context.error("study", "non-serializable", "Array prototype could not be read", path);
      return;
    }

    if (prototype !== Array.prototype) {
      seen.delete(value);
      context.error(
        "study",
        "non-serializable",
        "Array subclasses are not allowed in output",
        path,
      );
      return;
    }

    let symbolKeys: symbol[];
    try {
      symbolKeys = Object.getOwnPropertySymbols(value);
    } catch {
      seen.delete(value);
      context.error("study", "non-serializable", "Array symbols could not be read", path);
      return;
    }
    if (symbolKeys.length > 0) {
      context.error("study", "non-serializable", "Symbol keys are not allowed in output", path);
    }

    let names: string[];
    try {
      names = Object.getOwnPropertyNames(value);
    } catch {
      seen.delete(value);
      context.error("study", "non-serializable", "Array entries could not be read", path);
      return;
    }

    for (const key of names) {
      if (key === "length") {
        continue;
      }

      if (!isArrayIndexKey(key)) {
        context.error(
          "study",
          "non-serializable",
          "Arrays must not carry non-index properties",
          `${path}.${key}`,
        );
      }

      let descriptor: PropertyDescriptor | undefined;
      try {
        descriptor = Object.getOwnPropertyDescriptor(value, key);
      } catch {
        context.error("study", "non-serializable", "Array entry could not be read", `${path}.${key}`);
        continue;
      }

      if (descriptor === undefined) {
        continue;
      }

      if (descriptor.get !== undefined || descriptor.set !== undefined) {
        context.error(
          "study",
          "non-serializable",
          "Accessor properties are not allowed in output",
          `${path}[${key}]`,
        );
        continue;
      }

      scanForbiddenValue(
        descriptor.value,
        `${path}[${key}]`,
        context,
        { ...options, topLevel: false },
        seen,
      );
    }

    seen.delete(value);
    return;
  }

  let prototype: object | null;
  try {
    prototype = Object.getPrototypeOf(value);
  } catch {
    seen.delete(value);
    context.error("study", "non-serializable", "Object prototype could not be read", path);
    return;
  }

  if (prototype !== Object.prototype && prototype !== null) {
    seen.delete(value);
    context.error(
      "study",
      "non-serializable",
      "Only plain objects and arrays are allowed in output",
      path,
    );
    return;
  }

  const record = value as Record<string, unknown>;
  let symbolKeys: symbol[];
  try {
    symbolKeys = Object.getOwnPropertySymbols(record);
  } catch {
    seen.delete(value);
    context.error("study", "non-serializable", "Object symbols could not be read", path);
    return;
  }
  if (symbolKeys.length > 0) {
    context.error("study", "non-serializable", "Symbol keys are not allowed in output", path);
  }

  let descriptors: PropertyDescriptorMap;
  try {
    descriptors = Object.getOwnPropertyDescriptors(record);
  } catch {
    seen.delete(value);
    context.error("study", "non-serializable", "Object entries could not be read", path);
    return;
  }

  for (const [key, descriptor] of Object.entries(descriptors)) {
    const entryPath = `${path}.${key}`;

    if (descriptor.get !== undefined || descriptor.set !== undefined) {
      context.error(
        "study",
        "non-serializable",
        "Accessor properties are not allowed in output",
        entryPath,
      );
      continue;
    }

    const entry = descriptor.value;

    if (FORBIDDEN_KEYS.has(key)) {
      context.error("study", "legacy-field", `Deleted output field '${key}' is not allowed`, entryPath);
    }

    if (!options.allowRunSidecars && OUTPUT_ONLY_FORBIDDEN_KEYS.has(key)) {
      context.error("study", "legacy-field", `Scene field '${key}' is not allowed`, entryPath);
    }

    if (key === "session" && !isDataTraceSessionPath(entryPath)) {
      context.error("study", "legacy-field", "Session handles are not allowed in the run", entryPath);
    }

    if (!options.allowRunSidecars && OUTPUT_SIDECAR_KEYS.has(key)) {
      context.error("study", "legacy-field", `Run sidecar '${key}' must not be inside the scene`, entryPath);
    }

    if (options.topLevel && (TOP_LEVEL_LEGACY_KEYS as readonly string[]).includes(key)) {
      context.error("study", "legacy-field", `Deleted output field '${key}' is not allowed`, entryPath);
    }

    scanForbiddenValue(entry, entryPath, context, { ...options, topLevel: false }, seen);
  }

  seen.delete(value);
}

export function cloneForValidation<T>(
  value: unknown,
  context: ValidationContext,
  path: string,
): T | null {
  try {
    return structuredClone(value) as T;
  } catch {
    context.error(
      "study",
      "non-serializable",
      "Value could not be structured-cloned",
      path,
    );
    return null;
  }
}

export function validateLimitConfig(
  limits: StudyLimits | undefined,
  context: ValidationContext,
): void {
  if (limits === undefined) {
    return;
  }

  let entries: Array<[string, unknown]>;
  try {
    entries = Object.entries(limits);
  } catch {
    context.error("study", "invalid-limit", "Limits could not be read", "limits");
    return;
  }

  for (const [key, value] of entries) {
    if (value === undefined) {
      continue;
    }
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      context.error(
        "study",
        "invalid-limit",
        `Limit '${key}' must be a finite non-negative number`,
        "limits",
      );
    }
  }
}

export function mergeLimits(limits: StudyLimits | undefined): Required<StudyLimits> {
  const merged: Required<StudyLimits> = { ...DEFAULT_STUDY_LIMITS };
  if (limits === undefined) {
    return merged;
  }

  for (const key of Object.keys(limits) as Array<keyof StudyLimits>) {
    const value = limits[key];
    if (value !== undefined) {
      merged[key] = value;
    }
  }

  return merged;
}
