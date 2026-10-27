import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasWorkspace } from "../../src/workspace/index.js";
import type { AtlasWorkspaceOptions } from "../../src/workspace/index.js";
import { createHost, FakeElement, installFakeDom } from "../helpers/fake-dom.js";

let host: FakeElement;

beforeEach(() => {
  installFakeDom();
  host = createHost() as unknown as FakeElement;
});

afterEach(() => {
  vi.restoreAllMocks();
});

function onlyChild(element: FakeElement): FakeElement {
  const child = element.children[0];
  if (!child) throw new Error("Expected a child element.");
  return child;
}

function findByAttribute(root: FakeElement, attribute: string): FakeElement | undefined {
  return root.children.find((child) => child.hasAttribute(attribute));
}

function createWorkspace(options: AtlasWorkspaceOptions = {}): AtlasWorkspace {
  return new AtlasWorkspace(host as unknown as HTMLElement, options);
}

describe("AtlasWorkspace lifecycle", () => {
  it("renders a loading shell and replaces it when ready", async () => {
    const workspace = createWorkspace();

    expect(host.children).toHaveLength(1);
    const root = onlyChild(host);
    expect(root.getAttribute("data-atlas-workspace")).toBe("");
    expect(root.getAttribute("data-atlas-workspace-state")).toBe("loading");
    expect(root.getAttribute("aria-busy")).toBe("true");
    expect(root.getAttribute("role")).toBe("region");

    const loading = onlyChild(root);
    expect(loading.getAttribute("data-atlas-workspace-loading")).toBe("");
    expect(loading.getAttribute("role")).toBe("status");
    expect(loading.getAttribute("aria-live")).toBe("polite");

    expect(workspace.ready).toBe(false);
    await workspace.whenReady();

    expect(workspace.ready).toBe(true);
    expect(root.getAttribute("data-atlas-workspace-state")).toBe("ready");
    expect(root.getAttribute("aria-busy")).toBe("false");
    expect(findByAttribute(root, "data-atlas-workspace-loading")).toBeUndefined();
    expect(findByAttribute(root, "data-atlas-workspace-body")).toBeDefined();

    workspace.destroy();
    expect(host.children).toHaveLength(0);
  });

  it("emits ready once and resolves the same readiness promise", async () => {
    const workspace = createWorkspace();
    const seen: AtlasWorkspace[] = [];
    workspace.on("ready", ({ workspace: readyWorkspace }) => {
      seen.push(readyWorkspace);
    });

    const first = workspace.whenReady();
    const second = workspace.whenReady();
    expect(second).toBe(first);
    await first;

    expect(seen).toEqual([workspace]);
    await workspace.whenReady();
    expect(seen).toHaveLength(1);
    workspace.destroy();
  });

  it("removes listeners through the returned unsubscribe function", async () => {
    const workspace = createWorkspace();
    let calls = 0;
    const unsubscribe = workspace.on("ready", () => {
      calls += 1;
    });
    unsubscribe();

    await workspace.whenReady();
    expect(calls).toBe(0);
    expect(() => unsubscribe()).not.toThrow();
    workspace.destroy();
  });

  it("is idempotent on destroy and rejects new listeners afterwards", async () => {
    const workspace = createWorkspace();
    await workspace.whenReady();

    workspace.destroy();
    expect(() => workspace.destroy()).not.toThrow();
    expect(host.children).toHaveLength(0);
    expect(workspace.ready).toBe(false);
    expect(() => workspace.on("ready", () => {})).toThrow(/destroyed/i);
  });

  it("clears listeners and skips readiness when destroyed before settling", async () => {
    const workspace = createWorkspace({
      providers: {
        broken: () => {
          throw new Error("provider boom");
        },
      },
    });
    let errors = 0;
    workspace.on("error", () => {
      errors += 1;
    });

    workspace.destroy();
    await workspace.whenReady();

    expect(errors).toBe(0);
    expect(workspace.ready).toBe(false);
    expect(host.children).toHaveLength(0);
  });

  it("keeps the construction theme and fails clearly for later-phase surfaces", () => {
    const workspace = createWorkspace({ theme: "light" });
    expect(workspace.getTheme()).toBe("light");
    workspace.setTheme("dark");
    expect(workspace.getTheme()).toBe("dark");
    expect(workspace.getState().version).toBe(1);
    expect(workspace.keymap.bindings().length).toBeGreaterThan(0);
    expect(() => workspace.replay.state()).toThrow(/Phase 8/);
    workspace.destroy();
  });

  it("emits error and rejects when provider setup fails", async () => {
    const workspace = createWorkspace({
      providers: {
        broken: () => {
          throw new Error("provider boom");
        },
      },
    });
    const errors: Error[] = [];
    workspace.on("error", ({ error }) => {
      errors.push(error);
    });

    await expect(workspace.whenReady()).rejects.toThrow("provider boom");
    expect(errors.map((error) => error.message)).toEqual(["provider boom"]);
    expect(workspace.ready).toBe(false);

    const root = onlyChild(host);
    expect(root.getAttribute("data-atlas-workspace-state")).toBe("error");
    expect(root.getAttribute("aria-busy")).toBe("false");
    const failure = onlyChild(root);
    expect(failure.getAttribute("data-atlas-workspace-error")).toBe("");
    expect(failure.getAttribute("role")).toBe("alert");

    workspace.destroy();
  });
});
