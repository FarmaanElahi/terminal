import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Atlas } from "../src/Atlas.js";
import { AtlasWorkspace } from "../src/AtlasWorkspace.js";
import type { Bar } from "../src/core/types.js";
import {
  asElement,
  clearFakeDom,
  installFakeDom,
} from "./helpers/fake-dom.js";
import { FakeFeed } from "./helpers/fake-feed.js";
import { FakeRenderer } from "./helpers/fake-renderer.js";

const BARS: readonly Bar[] = [
  { t: 1_700_000_000_000, o: 100, h: 102, l: 99, c: 101, v: 10 },
  { t: 1_700_000_060_000, o: 101, h: 103, l: 100, c: 102, v: 11 },
];

let dom: ReturnType<typeof installFakeDom>;

beforeEach(() => {
  dom = installFakeDom();
});

afterEach(() => {
  clearFakeDom();
});

describe("AtlasWorkspace", () => {
  it("mounts one Atlas cell and exposes the workspace surface", async () => {
    const container = dom.document.createElement("div");
    const renderer = new FakeRenderer();
    const workspace = new AtlasWorkspace(
      asElement(container),
      { data: BARS },
      { renderer, dataFeed: new FakeFeed(BARS) },
    );

    await workspace.ready();

    expect(workspace.cells).toHaveLength(1);
    expect(workspace.atlas).toBeInstanceOf(Atlas);
    expect(renderer.scenes.at(-1)?.bars).toHaveLength(2);
    expect(container.children).toHaveLength(1);
    expect(container.children[0]?.className).toBe("atlas-workspace");
    expect(container.children[0]?.children).toHaveLength(1);
  });

  it("destroys the cell and the root element together", async () => {
    const container = dom.document.createElement("div");
    const renderer = new FakeRenderer();
    const workspace = new AtlasWorkspace(
      asElement(container),
      { data: BARS },
      { renderer, dataFeed: new FakeFeed(BARS) },
    );
    await workspace.ready();

    workspace.destroy();

    expect(renderer.destroys).toBe(1);
    expect(container.children).toHaveLength(0);
  });
});
