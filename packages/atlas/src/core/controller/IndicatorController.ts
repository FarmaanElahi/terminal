import type { IndicatorHandle } from "../engine/IndicatorHandleImpl.js";
import type { InputValue } from "../indicator/model/inputs.js";
import type { ScriptReference } from "../ports/ScriptingEngine.js";

/** Engine operations the indicator surface drives. */
export interface IndicatorEngineControl {
  addNativeIndicator(
    type: string,
    options?: { inputs?: Record<string, InputValue> },
  ): IndicatorHandle;
  addScriptIndicator(
    language: string,
    reference: ScriptReference,
    options?: { inputs?: Record<string, InputValue> },
  ): Promise<IndicatorHandle>;
  removeIndicator(id: string): void;
  indicatorHandles(): readonly IndicatorHandle[];
}

/** Public indicator surface. */
export class IndicatorController {
  constructor(private readonly engine: IndicatorEngineControl) {}

  add(type: string, inputs?: Record<string, InputValue>): IndicatorHandle {
    return this.engine.addNativeIndicator(type, { inputs });
  }

  async addScript(
    language: string,
    reference: ScriptReference,
    inputs?: Record<string, InputValue>,
  ): Promise<IndicatorHandle> {
    return this.engine.addScriptIndicator(language, reference, { inputs });
  }

  remove(id: string): void {
    this.engine.removeIndicator(id);
  }

  list(): readonly IndicatorHandle[] {
    return this.engine.indicatorHandles();
  }
}
