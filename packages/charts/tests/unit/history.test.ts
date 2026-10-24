import { describe, expect, it } from "vitest";

import { HistoryPort, type SelectionSnapshot } from "../../src/core/history.js";

function selectionHarness() {
  const state = { ids: [] as string[], revision: 0 };
  const adapter = {
    capture: (): SelectionSnapshot => ({ ids: [...state.ids], revision: state.revision }),
    restore: (snapshot: SelectionSnapshot): void => {
      state.ids = [...snapshot.ids];
      state.revision = snapshot.revision;
    },
  };
  const set = (ids: string[]): void => {
    state.ids = [...ids];
    state.revision += 1;
  };
  return { state, adapter, set };
}

describe("history transactions", () => {
  it("pushes one command per gesture and restores on undo/redo", () => {
    const history = new HistoryPort();
    let value = 0;

    history.beginTransaction({
      owner: "viewport",
      label: "pan",
      capture: () => value,
      restore: (snapshot) => {
        value = snapshot;
      },
    });
    for (let step = 1; step <= 10; step += 1) value = step;
    const command = history.commitTransaction();

    expect(command).not.toBeNull();
    expect(history.undoDepth).toBe(1);
    expect(value).toBe(10);

    expect(history.undo()).toBe(true);
    expect(value).toBe(0);
    expect(history.redo()).toBe(true);
    expect(value).toBe(10);
  });

  it("returns null and pushes nothing when the snapshot did not change", () => {
    const history = new HistoryPort();
    let value = 5;

    history.beginTransaction({
      owner: "viewport",
      label: "noop",
      capture: () => ({ value }),
      restore: (snapshot) => {
        value = snapshot.value;
      },
    });

    expect(history.commitTransaction()).toBeNull();
    expect(history.undoDepth).toBe(0);
    expect(history.canUndo).toBe(false);
  });

  it("aborts by restoring the pre-transaction snapshot", () => {
    const history = new HistoryPort();
    let value = 1;

    history.beginTransaction({
      owner: "viewport",
      label: "price-axis",
      capture: () => value,
      restore: (snapshot) => {
        value = snapshot;
      },
    });
    value = 99;
    history.abortTransaction();

    expect(value).toBe(1);
    expect(history.undoDepth).toBe(0);
    expect(history.activeDepth).toBe(0);
  });

  it("rejects a second transaction for the same owner", () => {
    const history = new HistoryPort();
    let value = 0;
    const spec = {
      owner: "viewport" as const,
      label: "pan",
      capture: () => value,
      restore: (snapshot: number) => {
        value = snapshot;
      },
    };

    history.beginTransaction(spec);
    expect(() => history.beginTransaction(spec)).toThrow(/already active/);
    history.abortTransaction();
  });

  it("folds an inner owner commit into the outer transaction", () => {
    const history = new HistoryPort();
    let value = 0;

    history.beginTransaction({
      owner: "viewport",
      label: "pan",
      capture: () => value,
      restore: (snapshot) => {
        value = snapshot;
      },
    });
    value = 1;

    history.beginTransaction({
      owner: "drawing",
      label: "drawing move",
      capture: () => value,
      restore: (snapshot) => {
        value = snapshot;
      },
    });
    value = 2;

    expect(history.commitTransaction()).toBeNull();
    expect(history.undoDepth).toBe(0);

    expect(history.commitTransaction()).not.toBeNull();
    expect(history.undoDepth).toBe(1);
    history.undo();
    expect(value).toBe(0);
  });

  it("restores only the aborted inner transaction", () => {
    const history = new HistoryPort();
    let value = 0;

    history.beginTransaction({
      owner: "viewport",
      label: "pan",
      capture: () => value,
      restore: (snapshot) => {
        value = snapshot;
      },
    });
    value = 1;

    history.beginTransaction({
      owner: "drawing",
      label: "drawing move",
      capture: () => value,
      restore: (snapshot) => {
        value = snapshot;
      },
    });
    value = 2;
    history.abortTransaction();
    expect(value).toBe(1);

    history.commitTransaction();
    expect(history.undoDepth).toBe(1);
    history.undo();
    expect(value).toBe(0);
  });
});

describe("history merge", () => {
  it("merges same-key commands inside the window and keeps the first before", () => {
    let now = 0;
    const history = new HistoryPort({ now: () => now });
    let value = 0;
    const command = (from: number, to: number) => ({
      do: () => {
        value = to;
      },
      undo: () => {
        value = from;
      },
    });

    history.run(command(0, 1), { mergeKey: "price-scale:pane:right", mergeWindow: 1000 });
    now = 500;
    history.run(command(1, 2), { mergeKey: "price-scale:pane:right", mergeWindow: 1000 });

    expect(history.undoDepth).toBe(1);
    history.undo();
    expect(value).toBe(0);
    history.redo();
    expect(value).toBe(2);
  });

  it("does not merge outside the window", () => {
    let now = 0;
    const history = new HistoryPort({ now: () => now });
    let value = 0;
    const command = (from: number, to: number) => ({
      do: () => {
        value = to;
      },
      undo: () => {
        value = from;
      },
    });

    history.run(command(0, 1), { mergeKey: "k", mergeWindow: 1000 });
    now = 2000;
    history.run(command(1, 2), { mergeKey: "k", mergeWindow: 1000 });

    expect(history.undoDepth).toBe(2);
  });

  it("merges transaction commits with the same key and window", () => {
    let now = 0;
    const history = new HistoryPort({ now: () => now });
    let value = 0;
    const begin = () =>
      history.beginTransaction({
        owner: "viewport",
        label: "price wheel",
        capture: () => value,
        restore: (snapshot) => {
          value = snapshot;
        },
        mergeKey: "price-scale:pane:right",
        mergeWindow: 1000,
      });

    begin();
    value = 1;
    history.commitTransaction();

    now = 500;
    begin();
    value = 2;
    history.commitTransaction();

    expect(history.undoDepth).toBe(1);
    history.undo();
    expect(value).toBe(0);
    history.redo();
    expect(value).toBe(2);
  });
});

describe("history bounds", () => {
  it("drops the oldest entries when the count limit is exceeded", () => {
    const history = new HistoryPort({ limit: 2 });
    let value = 0;
    const command = (from: number, to: number) => ({
      do: () => {
        value = to;
      },
      undo: () => {
        value = from;
      },
    });

    history.run(command(0, 1));
    history.run(command(1, 2));
    history.run(command(2, 3));

    expect(history.undoDepth).toBe(2);
    history.undo();
    expect(value).toBe(2);
    history.undo();
    expect(value).toBe(1);
    expect(history.canUndo).toBe(false);
  });

  it("drops the oldest entries when the byte budget is exceeded", () => {
    const history = new HistoryPort({ maxBytes: 10 });
    let value = 0;
    const command = (from: number, to: number) => ({
      do: () => {
        value = to;
      },
      undo: () => {
        value = from;
      },
    });

    history.run(command(0, 1), { byteSize: 8 });
    history.run(command(1, 2), { byteSize: 8 });

    expect(history.undoDepth).toBe(1);
    history.undo();
    expect(value).toBe(1);
  });
});

describe("history selection snapshots", () => {
  it("restores selection around undo/redo when the revision is unchanged", () => {
    const selection = selectionHarness();
    const history = new HistoryPort({ selection: selection.adapter });
    let value = 0;

    history.beginTransaction({
      owner: "viewport",
      label: "pan",
      capture: () => value,
      restore: (snapshot) => {
        value = snapshot;
      },
    });
    value = 10;
    history.commitTransaction();

    history.undo();
    expect(value).toBe(0);
    expect(selection.state.ids).toEqual([]);

    history.redo();
    expect(value).toBe(10);
    expect(selection.state.ids).toEqual([]);
  });

  it("restores a selection changed during the gesture", () => {
    const selection = selectionHarness();
    const history = new HistoryPort({ selection: selection.adapter });
    let value = 0;

    history.beginTransaction({
      owner: "viewport",
      label: "pan",
      capture: () => value,
      restore: (snapshot) => {
        value = snapshot;
      },
    });
    value = 10;
    selection.set(["drawing-1"]);
    history.commitTransaction();

    history.undo();
    expect(value).toBe(0);
    expect(selection.state.ids).toEqual([]);

    history.redo();
    expect(value).toBe(10);
    expect(selection.state.ids).toEqual(["drawing-1"]);
  });

  it("leaves selection alone when it changed after the commit", () => {
    const selection = selectionHarness();
    const history = new HistoryPort({ selection: selection.adapter });
    let value = 0;

    history.beginTransaction({
      owner: "viewport",
      label: "pan",
      capture: () => value,
      restore: (snapshot) => {
        value = snapshot;
      },
    });
    value = 10;
    history.commitTransaction();

    selection.set(["other"]);
    history.undo();

    expect(value).toBe(0);
    expect(selection.state.ids).toEqual(["other"]);
  });
});
