import type { StudyRun, StrategyState } from "./types.js";
import {
  checkLimit,
  mergeLimits,
  readArray,
  readBoolean,
  readEnum,
  readInteger,
  readNumber,
  readRecord,
  readString,
  scanForbiddenValue,
  cloneForValidation,
  validateLimitConfig,
  ValidationContext,
  type StudyValidationResult,
  type ValidateRunOptions,
} from "./validation.js";
import { validateOutput } from "./validate-output.js";

const RUN_CAUSES = [
  "initial",
  "backfill",
  "append",
  "tick",
  "barClose",
  "correction",
  "inputs",
  "props",
  "viewport",
  "market",
  "replay",
  "resume",
] as const;

const DIAGNOSTIC_SCOPES = [
  "study",
  "series",
  "marker",
  "overlay",
  "drawing",
  "trade",
  "profile",
  "data",
  "worker",
] as const;

const STRATEGY_KEYS: ReadonlyArray<keyof StrategyState> = [
  "position",
  "avgPrice",
  "equity",
  "openPnl",
  "netPnl",
  "grossProfit",
  "grossLoss",
  "wins",
  "losses",
  "even",
  "maxDrawdown",
  "maxRunup",
  "initialCapital",
];

export function validateRun(
  input: unknown,
  options: ValidateRunOptions = {},
): StudyValidationResult<StudyRun> {
  const context = new ValidationContext();
  const run = readRecord(input, "run", context, "study");

  if (run === null) {
    return { ok: false, value: null, diagnostics: context.diagnostics };
  }

  try {
    return validateRunRecord(run, options, context);
  } catch {
    context.error("study", "non-serializable", "Run could not be inspected", "run");
    return { ok: false, value: null, diagnostics: context.diagnostics };
  }
}

function validateRunRecord(
  run: Record<string, unknown>,
  options: ValidateRunOptions,
  context: ValidationContext,
): StudyValidationResult<StudyRun> {
  validateLimitConfig(options.limits, context);
  const limits = mergeLimits(options.limits);
  scanForbiddenValue(run, "run", context, { topLevel: true, allowRunSidecars: true });
  const outputResult = validateOutput(run.output, {
    limits: options.limits,
    barTimes: options.barTimes,
  });
  context.diagnostics.push(...outputResult.diagnostics);

  readString(run, "runId", "run.runId", context, "study");
  readString(run, "instanceId", "run.instanceId", context, "study");
  const sequence = readInteger(run, "sequence", "run.sequence", context, "study");
  if (sequence !== null && sequence < 0) {
    context.error("study", "invalid-range", "run.sequence must be >= 0", "run.sequence");
  }
  readEnum(run, "cause", RUN_CAUSES, "run.cause", context, "study");
  readEnum(run, "mode", ["static", "live"] as const, "run.mode", context, "study");
  readString(run, "dataRevision", "run.dataRevision", context, "study");
  optionalString(run, "definitionVersion", "run", context);
  optionalString(run, "sourceHash", "run", context);
  const startedAt = readNumber(run, "startedAt", "run.startedAt", context, "study");
  const durationMs = optionalNumber(run, "durationMs", "run", context);
  if (startedAt !== null) {
    // Nothing further: the run timestamp is diagnostic identity.
    void startedAt;
  }
  if (durationMs !== null && durationMs < 0) {
    context.error("study", "invalid-range", "run.durationMs must be >= 0", "run.durationMs");
  }

  if (outputResult.value !== null) {
    const output = outputResult.value;
    const runId = typeof run.runId === "string" ? run.runId : null;
    const instanceId = typeof run.instanceId === "string" ? run.instanceId : null;
    const dataRevision = typeof run.dataRevision === "string" ? run.dataRevision : null;

    if (runId !== null && output.revision.runId !== runId) {
      context.error("study", "identity-mismatch", "run.runId does not match output.revision.runId", "run.runId");
    }
    if (instanceId !== null && output.instanceId !== instanceId) {
      context.error("study", "identity-mismatch", "run.instanceId does not match output.instanceId", "run.instanceId");
    }
    if (sequence !== null && output.revision.sequence !== sequence) {
      context.error(
        "study",
        "identity-mismatch",
        "run.sequence does not match output.revision.sequence",
        "run.sequence",
      );
    }
    if (dataRevision !== null && output.revision.dataRevision !== dataRevision) {
      context.error(
        "study",
        "identity-mismatch",
        "run.dataRevision does not match output.revision.dataRevision",
        "run.dataRevision",
      );
    }
  }

  validateAlerts(run, outputResult.value, options, context, limits);
  validateWarnings(run, context);
  validateDiagnostics(run, context);
  validateLogs(run, context);
  validateStrategy(run, context);
  validateRoundedTrades(run, context);
  validateDataTrace(run, context, limits);
  validateEngine(run, context, limits, durationMs);

  if (!context.ok) {
    return { ok: false, value: null, diagnostics: context.diagnostics };
  }

  const value = cloneForValidation<StudyRun>(run, context, "run");
  if (value === null) {
    return { ok: false, value: null, diagnostics: context.diagnostics };
  }

  return {
    ok: true,
    value,
    diagnostics: context.diagnostics,
  };
}

function validateAlerts(
  run: Record<string, unknown>,
  output: StudyRun["output"] | null,
  options: ValidateRunOptions,
  context: ValidationContext,
  limits: ReturnType<typeof mergeLimits>,
): void {
  const alerts = readArray(run.alerts, "run.alerts", context, "study");
  if (alerts === null) {
    return;
  }

  const seriesIds = new Set(output === null ? [] : output.series.map((series) => series.id));
  const declaredAlertIds = options.declaredAlertIds;

  alerts.forEach((entry, index) => {
    const alert = readRecord(entry, `run.alerts[${index}]`, context, "study");
    if (alert === null) {
      return;
    }
    const path = `run.alerts[${index}]`;
    readString(alert, "id", path, context, "study");
    readString(alert, "message", path, context, "study");
    const time = readNumber(alert, "time", path, context, "study");
    if (time !== null && time <= 0) {
      context.error("study", "invalid-range", "Alert time must be a positive bar open time", `${path}.time`);
    }
    optionalInteger(alert, "barIndex", path, context);
    optionalNumber(alert, "value", path, context);
    optionalEnum(alert, "cause", ["live", "replay"] as const, path, context);
    optionalString(alert, "title", path, context);
    optionalString(alert, "freq", path, context);

    const seriesId = optionalString(alert, "seriesId", path, context);
    const declarationId = optionalString(alert, "declarationId", path, context);

    if (seriesId === null && declarationId === null) {
      context.error("study", "invalid-alert", "Alert must reference a series or declaration", path);
    }

    if (seriesId !== null && output !== null && !seriesIds.has(seriesId)) {
      context.error("study", "unresolved-alert-series", `Unknown alert series '${seriesId}'`, `${path}.seriesId`);
    }

    if (declarationId !== null && declaredAlertIds !== undefined && !declaredAlertIds.includes(declarationId)) {
      context.error(
        "study",
        "unresolved-alert-declaration",
        `Unknown alert declaration '${declarationId}'`,
        `${path}.declarationId`,
      );
    }
  });

  checkLimit(context, "run.alerts", "Alerts", alerts.length, limits.maxAlertsPerRun);
}

function validateWarnings(run: Record<string, unknown>, context: ValidationContext): void {
  const warnings = readArray(run.warnings, "run.warnings", context, "study");
  if (warnings === null) {
    return;
  }
  warnings.forEach((entry, index) => {
    const warning = readRecord(entry, `run.warnings[${index}]`, context, "study");
    if (warning === null) {
      return;
    }
    const path = `run.warnings[${index}]`;
    readString(warning, "message", path, context, "study");
    optionalString(warning, "code", path, context);
    optionalString(warning, "method", path, context);
    optionalNumber(warning, "time", path, context);
    optionalInteger(warning, "barIndex", path, context);
  });
}

function validateDiagnostics(run: Record<string, unknown>, context: ValidationContext): void {
  const diagnostics = readArray(run.diagnostics, "run.diagnostics", context, "study");
  if (diagnostics === null) {
    return;
  }
  diagnostics.forEach((entry, index) => {
    const diagnostic = readRecord(entry, `run.diagnostics[${index}]`, context, "study");
    if (diagnostic === null) {
      return;
    }
    const path = `run.diagnostics[${index}]`;
    readEnum(diagnostic, "scope", DIAGNOSTIC_SCOPES, path, context, "study");
    readEnum(diagnostic, "severity", ["info", "warning", "error"] as const, path, context, "study");
    readString(diagnostic, "code", path, context, "study");
    readString(diagnostic, "message", path, context, "study");
    optionalString(diagnostic, "elementId", path, context);
  });
}

function validateLogs(run: Record<string, unknown>, context: ValidationContext): void {
  if (run.logs === undefined) {
    return;
  }
  const logs = readArray(run.logs, "run.logs", context, "study");
  if (logs === null) {
    return;
  }
  logs.forEach((entry, index) => {
    const log = readRecord(entry, `run.logs[${index}]`, context, "study");
    if (log === null) {
      return;
    }
    const path = `run.logs[${index}]`;
    readEnum(log, "level", ["info", "warning", "error"] as const, path, context, "study");
    readString(log, "message", path, context, "study");
    optionalString(log, "code", path, context);
    optionalNumber(log, "time", path, context);
    optionalInteger(log, "barIndex", path, context);
  });
}

function validateStrategy(run: Record<string, unknown>, context: ValidationContext): void {
  if (run.strategy === undefined) {
    return;
  }
  const strategy = readRecord(run.strategy, "run.strategy", context, "study");
  if (strategy === null) {
    return;
  }
  for (const key of STRATEGY_KEYS) {
    readNumber(strategy, key, "run.strategy", context, "study");
  }
}

function validateRoundedTrades(run: Record<string, unknown>, context: ValidationContext): void {
  if (run.roundedTrades === undefined) {
    return;
  }
  const trades = readArray(run.roundedTrades, "run.roundedTrades", context, "study");
  if (trades === null) {
    return;
  }
  const ids = new Set<string>();

  trades.forEach((entry, index) => {
    const trade = readRecord(entry, `run.roundedTrades[${index}]`, context, "study");
    if (trade === null) {
      return;
    }
    const path = `run.roundedTrades[${index}]`;
    const id = readString(trade, "id", path, context, "study");
    if (id !== null) {
      if (ids.has(id)) {
        context.error("study", "duplicate-id", `Rounded trade id '${id}' is duplicated`, `${path}.id`);
      }
      ids.add(id);
    }
    readEnum(trade, "side", ["long", "short"] as const, path, context, "study");
    const qty = readNumber(trade, "qty", path, context, "study");
    if (qty !== null && qty <= 0) {
      context.error("study", "invalid-range", "Rounded trade qty must be > 0", `${path}.qty`);
    }
    const open = readBoolean(trade, "open", path, context, "study");

    const entryFill = readRecord(trade.entry, `${path}.entry`, context, "study");
    if (entryFill !== null) {
      validateStrategyFill(entryFill, `${path}.entry`, context);
    }
    if (trade.exit !== undefined) {
      const exitFill = readRecord(trade.exit, `${path}.exit`, context, "study");
      if (exitFill !== null) {
        validateStrategyFill(exitFill, `${path}.exit`, context);
      }
    }
    if (open === true && trade.exit !== undefined) {
      context.error("study", "invalid-trade", "An open round trip must not have an exit fill", path);
    }
    if (open === false && trade.exit === undefined) {
      context.error("study", "invalid-trade", "A closed round trip must have an exit fill", path);
    }
    optionalNumber(trade, "pnl", path, context);
    optionalNumber(trade, "commission", path, context);
    optionalNumber(trade, "maxDrawdown", path, context);
    optionalNumber(trade, "maxRunup", path, context);
  });
}

function validateStrategyFill(
  fill: Record<string, unknown>,
  path: string,
  context: ValidationContext,
): void {
  readString(fill, "id", path, context, "study");
  readNumber(fill, "time", path, context, "study");
  readNumber(fill, "price", path, context, "study");
  optionalString(fill, "comment", path, context);
}

function validateDataTrace(
  run: Record<string, unknown>,
  context: ValidationContext,
  limits: ReturnType<typeof mergeLimits>,
): void {
  if (run.dataTrace === undefined) {
    return;
  }
  const trace = readArray(run.dataTrace, "run.dataTrace", context, "study");
  if (trace === null) {
    return;
  }
  trace.forEach((entry, index) => {
    const record = readRecord(entry, `run.dataTrace[${index}]`, context, "data");
    if (record === null) {
      return;
    }
    const path = `run.dataTrace[${index}]`;
    readString(record, "id", path, context, "data");
    readEnum(record, "kind", ["series", "lowerTimeframe", "footprint"] as const, path, context, "data");
    readEnum(record, "mode", ["prefetch", "lazy"] as const, path, context, "data");
    readEnum(record, "status", ["ready", "partial", "error", "pending"] as const, path, context, "data");
    optionalString(record, "symbol", path, context);
    optionalString(record, "timeframe", path, context);
    optionalString(record, "session", path, context);
    optionalEnum(record, "adjustments", ["raw", "split", "dividend"] as const, path, context);
    optionalString(record, "alignment", path, context);
    optionalString(record, "computationTimeframe", path, context);
    optionalBoolean(record, "waitForClose", path, context);
    optionalString(record, "purpose", path, context);
    optionalString(record, "revision", path, context);
    optionalString(record, "error", path, context);
    const barCount = optionalInteger(record, "barCount", path, context);
    if (barCount !== null && barCount < 0) {
      context.error("data", "invalid-range", "Data trace barCount must be >= 0", `${path}.barCount`);
    }

    if (record.range !== undefined) {
      const range = readRecord(record.range, `${path}.range`, context, "data");
      if (range !== null) {
        optionalNumber(range, "from", `${path}.range`, context);
        optionalNumber(range, "to", `${path}.range`, context);
        optionalInteger(range, "limit", `${path}.range`, context);
      }
    }

    if (record.fields !== undefined) {
      const fields = readArray(record.fields, `${path}.fields`, context, "data");
      if (fields !== null) {
        fields.forEach((field, fieldIndex) => {
          if (typeof field !== "string" || field.length === 0) {
            context.error("data", "invalid-field", "Data field must be a non-empty string", `${path}.fields[${fieldIndex}]`);
          }
        });
      }
    }
  });

  checkLimit(context, "run.dataTrace", "Data requests", trace.length, limits.maxDataRequestsPerRun);
}

function validateEngine(
  run: Record<string, unknown>,
  context: ValidationContext,
  limits: ReturnType<typeof mergeLimits>,
  durationMs: number | null,
): void {
  if (run.engine === undefined) {
    if (durationMs !== null) {
      checkLimit(context, "run.durationMs", "Run duration", durationMs, limits.maxComputeMs);
    }
    return;
  }
  const engine = readRecord(run.engine, "run.engine", context, "study");
  if (engine === null) {
    return;
  }
  readString(engine, "language", "run.engine", context, "study");
  optionalString(engine, "engineVersion", "run.engine", context);
  optionalString(engine, "runtimeVersion", "run.engine", context);
  const computeMs = optionalNumber(engine, "computeMs", "run.engine", context);
  const peakMemoryBytes = optionalNumber(engine, "peakMemoryBytes", "run.engine", context);
  if (computeMs !== null) {
    if (computeMs < 0) {
      context.error("study", "invalid-range", "Engine computeMs must be >= 0", "run.engine.computeMs");
    }
    checkLimit(context, "run.engine.computeMs", "Compute time", computeMs, limits.maxComputeMs);
  } else if (durationMs !== null) {
    checkLimit(context, "run.durationMs", "Run duration", durationMs, limits.maxComputeMs);
  }
  if (peakMemoryBytes !== null && peakMemoryBytes < 0) {
    context.error(
      "study",
      "invalid-range",
      "Engine peakMemoryBytes must be >= 0",
      "run.engine.peakMemoryBytes",
    );
  }
}

function optionalString(
  record: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
): string | null {
  if (record[key] === undefined) {
    return null;
  }
  return readString(record, key, `${path}.${key}`, context, "study", false);
}

function optionalNumber(
  record: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
): number | null {
  if (record[key] === undefined) {
    return null;
  }
  return readNumber(record, key, `${path}.${key}`, context, "study", false);
}

function optionalInteger(
  record: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
): number | null {
  if (record[key] === undefined) {
    return null;
  }
  return readInteger(record, key, `${path}.${key}`, context, "study", false);
}

function optionalBoolean(
  record: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
): void {
  if (record[key] !== undefined) {
    readBoolean(record, key, `${path}.${key}`, context, "study", false);
  }
}

function optionalEnum<T extends string>(
  record: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  path: string,
  context: ValidationContext,
): void {
  if (record[key] !== undefined) {
    readEnum(record, key, allowed, `${path}.${key}`, context, "study", false);
  }
}
