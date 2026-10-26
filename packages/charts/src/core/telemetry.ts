/** Opt-in telemetry hook. The engine never sends data itself. */

export type TelemetryEventType =
  | "chart.ready"
  | "chart.destroy"
  | "chart.symbol"
  | "chart.timeframe"
  | "chart.type"
  | "chart.theme"
  | "chart.error"
  | "interaction.pan"
  | "interaction.zoom"
  | "interaction.drawing"
  | "study.add"
  | "study.warning"
  | "study.error"
  | "study.alert"
  | "alert.triggered"
  | "replay.seek";

export interface TelemetryEvent {
  type: TelemetryEventType;
  timestamp: number;
  durationMs?: number;
  symbol?: string;
  timeframe?: string;
  detail?: string;
}

export interface TelemetrySink {
  record(event: TelemetryEvent): void;
}

export class Telemetry {
  private readonly sink: TelemetrySink | null;
  enabled: boolean;

  constructor(sink: TelemetrySink | null = null, enabled = true) {
    this.sink = sink;
    this.enabled = enabled && sink != null;
  }

  record(type: TelemetryEventType, payload: Omit<TelemetryEvent, "type" | "timestamp"> = {}): void {
    if (!this.enabled || !this.sink) return;
    this.sink.record({ type, timestamp: Date.now(), ...payload });
  }
}
