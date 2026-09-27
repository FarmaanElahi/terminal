/**
 * Pluggable Matching Engine Registry.
 * Allows effortless switching between Weighted Average (wavg), FIFO, and custom matching engines.
 */

import type { MatchingEngine } from "../types";
import { WavgMatchingEngine } from "./wavg-engine";
import { FifoMatchingEngine } from "./fifo-engine";

const engines = new Map<string, MatchingEngine>();

// Register standard built-in engines
const wavg = new WavgMatchingEngine();
const fifo = new FifoMatchingEngine();

engines.set(wavg.id, wavg);
engines.set(fifo.id, fifo);

export function getMatchingEngine(id?: string): MatchingEngine {
  if (!id) return wavg;
  const engine = engines.get(id.toLowerCase());
  return engine || wavg; // fallback to WAVG
}

export function registerMatchingEngine(engine: MatchingEngine): void {
  engines.set(engine.id.toLowerCase(), engine);
}

export function listMatchingEngines(): Array<{ id: string; name: string; description: string }> {
  return Array.from(engines.values()).map((e) => ({
    id: e.id,
    name: e.name,
    description: e.description,
  }));
}
