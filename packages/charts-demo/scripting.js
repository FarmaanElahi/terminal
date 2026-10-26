import { PineSourceLibrary, PineWorkerEngine } from "@terminal/charts-pinets";
import { createWorkerFromSource } from "./workers.js";

const STORAGE_KEY = "meridian:pine-sources:v1";

function readSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeSaved(entries) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Private mode / quota: the in-memory library still works for this session.
  }
}

/**
 * Demo-only host adapter. Script source lives in the local source library, not
 * in the chart document. The chart persists only the returned ScriptReference.
 */
export function createPineScripting() {
  const saved = readSaved();
  const library = new PineSourceLibrary();
  const entries = {};
  let revision = 0;

  for (const [scriptId, entry] of Object.entries(saved)) {
    if (!entry || typeof entry.source !== "string") continue;
    const sourceRevision = typeof entry.revision === "string" ? entry.revision : "1";
    entries[scriptId] = { source: entry.source, revision: sourceRevision, name: entry.name };
    library.set(scriptId, entry.source, { revision: sourceRevision });
    revision = Math.max(revision, Number(sourceRevision) || 0);
  }

  return {
    engine: "pine",
    label: "Pine",
    createEngine() {
      const worker = createWorkerFromSource(globalThis.__ATLAS_PINE_WORKER_SOURCE__);
      if (!worker) {
        throw new Error("Pine worker bootstrap is unavailable in this environment.");
      }
      return new PineWorkerEngine({
        sourceResolver: library.resolve,
        createWorker: () => worker,
      });
    },
    async registerSource({ scriptId, name, source }) {
      revision += 1;
      const nextRevision = String(revision);
      entries[scriptId] = { source, revision: nextRevision, name };
      library.set(scriptId, source, { revision: nextRevision });
      writeSaved(entries);
      return { revision: nextRevision };
    },
    newScriptId({ name }) {
      const slug = String(name || "pine")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "pine";
      return `${slug}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    },
  };
}
