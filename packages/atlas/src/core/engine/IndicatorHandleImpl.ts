import { AtlasEmitter } from "../util/events.js";
import type { IndicatorStatus } from "../ports/IChartRenderer.js";
import type { InputSchema, InputValue } from "../indicator/model/inputs.js";

export interface IndicatorEventMap {
  ready: Record<string, never>;
  inputs: { values: Record<string, InputValue> };
  status: { status: IndicatorStatus };
  removed: Record<string, never>;
  error: { error: Error };
}

/** Public control surface for one indicator instance. */
export interface IndicatorHandle {
  readonly id: string;
  readonly title: string;
  readonly nativeType: string;
  readonly inputs: readonly InputSchema[];
  readonly visible: boolean;
  inputValues(): Record<string, InputValue>;
  setInput(key: string, value: InputValue): void;
  setInputs(values: Record<string, InputValue>): void;
  setVisible(visible: boolean): void;
  remove(): void;
  on<K extends keyof IndicatorEventMap>(
    event: K,
    handler: (payload: IndicatorEventMap[K]) => void,
  ): () => void;
}

/** Engine operations the handle delegates back to. */
export interface IndicatorController {
  inputValuesOf(id: string): Record<string, InputValue>;
  applyInputs(id: string, values: Record<string, InputValue>): void;
  setVisible(id: string, visible: boolean): void;
  removeIndicator(id: string): void;
}

export class IndicatorHandleImpl implements IndicatorHandle {
  title: string;
  readonly nativeType: string;
  private schema: InputSchema[] = [];
  private visibleState = true;
  private readonly events = new AtlasEmitter<IndicatorEventMap>();

  constructor(
    readonly id: string,
    title: string,
    nativeType: string,
    private readonly controller: IndicatorController,
  ) {
    this.title = title;
    this.nativeType = nativeType;
  }

  get inputs(): readonly InputSchema[] {
    return this.schema;
  }

  get visible(): boolean {
    return this.visibleState;
  }

  inputValues(): Record<string, InputValue> {
    return this.controller.inputValuesOf(this.id);
  }

  setInput(key: string, value: InputValue): void {
    this.controller.applyInputs(this.id, { [key]: value });
  }

  setInputs(values: Record<string, InputValue>): void {
    this.controller.applyInputs(this.id, values);
  }

  setVisible(visible: boolean): void {
    this.controller.setVisible(this.id, visible);
  }

  remove(): void {
    this.controller.removeIndicator(this.id);
  }

  on<K extends keyof IndicatorEventMap>(
    event: K,
    handler: (payload: IndicatorEventMap[K]) => void,
  ): () => void {
    return this.events.on(event, handler);
  }

  /** Engine-only: install the descriptor schema. */
  setSchema(schema: readonly InputSchema[]): void {
    this.schema = [...schema];
  }

  /** Engine-only: keep the visible getter in sync. */
  setVisibleState(visible: boolean): void {
    this.visibleState = visible;
  }

  /** Engine-only: forward lifecycle events. */
  emit<K extends keyof IndicatorEventMap>(
    event: K,
    payload: IndicatorEventMap[K],
  ): void {
    this.events.emit(event, payload);
  }
}
