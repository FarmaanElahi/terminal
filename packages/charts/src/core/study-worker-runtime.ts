/** Worker-side study evaluation runtime. */

import { StudyEngine } from "./study-engine.js";
import type { StudyWorkerRequest, StudyWorkerResponse } from "./study-engine.js";

export interface StudyWorkerScope {
  postMessage(message: StudyWorkerResponse): void;
  addEventListener?(
    type: "message",
    listener: (event: { data: StudyWorkerRequest }) => void,
  ): void;
  removeEventListener?(
    type: "message",
    listener: (event: { data: StudyWorkerRequest }) => void,
  ): void;
  onmessage?: ((event: { data: StudyWorkerRequest }) => void) | null;
}

/**
 * Evaluate one worker request through the normal engine path so worker output
 * receives the same defaults, input validation, normalization, and cache
 * behavior as the native fallback.
 */
export function evaluateStudyWorkerRequest(
  request: StudyWorkerRequest,
  engine: StudyEngine = new StudyEngine(),
): StudyWorkerResponse {
  try {
    const { secondary, ...plainContext } = request.context;
    const evaluation = engine.evaluateOne(
      { id: request.studyId, type: request.type, inputs: request.inputs },
      {
        ...plainContext,
        ...(secondary ? { secondary: new Map(Object.entries(secondary)) } : {}),
      },
    );
    return {
      requestId: request.requestId,
      ...(evaluation.outputDraft ? { outputDraft: evaluation.outputDraft } : {}),
      durationMs: evaluation.durationMs,
      ...(evaluation.error ? { error: evaluation.error } : {}),
      warning: evaluation.warning,
    };
  } catch (error) {
    return {
      requestId: request.requestId,
      error: {
        studyId: request.studyId,
        code: "calculate",
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

/** Install the worker message loop and return an idempotent disposer. */
export function installStudyWorkerRuntime(
  scope: StudyWorkerScope,
  engine: StudyEngine = new StudyEngine(),
): () => void {
  const onMessage = (event: { data: StudyWorkerRequest }): void => {
    scope.postMessage(evaluateStudyWorkerRequest(event.data, engine));
  };
  if (scope.addEventListener) {
    scope.addEventListener("message", onMessage);
    return () => scope.removeEventListener?.("message", onMessage);
  }
  scope.onmessage = onMessage;
  return () => {
    if (scope.onmessage === onMessage) scope.onmessage = null;
  };
}
