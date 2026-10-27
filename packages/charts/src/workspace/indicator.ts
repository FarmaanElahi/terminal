/**
 * Persisted indicator instance shape.
 *
 * Source code, compiled output, and engine handles never enter workspace
 * state. The host owns script resolution; the workspace stores references and
 * instance configuration only.
 */

export interface StoredIndicator {
  id: string;
  kind: "native" | "script";
  /** Native indicator type. */
  type?: string;
  /** Custom script reference. */
  scriptId?: string;
  scriptVersion?: string;
  name: string;
  inputs: Record<string, unknown>;
  visible: boolean;
  paneId: string | null;
  scaleId: string | null;
  plots?: Record<string, unknown>;
  config?: Record<string, unknown>;
}

/**
 * The workspace state document names persisted indicator instances "studies",
 * matching the chart engine. Both names describe the same schema.
 */
export type StoredStudy = StoredIndicator;
