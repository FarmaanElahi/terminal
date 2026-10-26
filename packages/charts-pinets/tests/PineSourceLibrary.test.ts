import { describe, expect, it } from "vitest";

import { PineEngine } from "../src/PineEngine.js";
import { PineSourceLibrary } from "../src/PineSourceLibrary.js";

describe("PineSourceLibrary", () => {
  it("resolves source by stable reference and rejects missing scripts", async () => {
    const library = new PineSourceLibrary().set("sma", `//@version=6
indicator("SMA")
plot(ta.sma(close, 3), "SMA")
`, { revision: "7" });
    const engine = new PineEngine({ sourceResolver: library.resolve });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "sma", revision: "7" }, "one");
    expect(prepared.reference.revision).toBe("7");
    await expect(library.resolve({ engine: "pine", scriptId: "missing" })).rejects.toThrow("not registered");
  });
});
