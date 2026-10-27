# Workspace replay

## Semantics

Workspace replay follows Vela's grid replay model exactly.

- One shared replay clock across all cells.
- One cell reads the requested `from` time.
- Every chart keeps only bars that closed by the shared replay time.
- A time-based timeframe bar closes at `bar.t + timeframeStepMs(timeframe)`.
- Tick, volume, and range timeframe bars are supported when historical tick data exists. A non-time bar's replay boundary is the next bar's timestamp.
- The start cut for a non-time timeframe is the origin bar's timestamp.
- The next shared boundary is the earliest valid boundary among participating charts. A time-based cell contributes its next bar close; a tick/volume/range cell contributes its next bar timestamp.
- The finest participating timeframe sets the step pace.
- A step moves the clock to the next valid bar boundary on any participating chart.
- Bars are revealed whole in multi-cell layouts.
- Single-cell mode delegates to that chart's own replay path, including tick/volume/range timeframe bars advancing by index.
- Replay never looks ahead.
- No raw sub-bar tick/trade replay exists in the chart engine today; that would require a future engine capability. No tick data is fabricated when historical tick/volume/range bars are unavailable, and a time-based cell still replays the bars it has.
- Live subscriptions are suspended while replay is active.
- Replay ends everywhere together, either explicitly or when any chart reaches its last bar.
- Replay is transient and never persisted.

## API

```ts
await ws.replay.start({
  from?: number,
  cell?: string,
});

ws.replay.step();
ws.replay.stepUpdate();
ws.replay.play(intervalMs?: number);
ws.replay.pause();
ws.replay.stop();
ws.replay.state();
ws.replay.bounds();
ws.replay.on("replay:start" | "replay:step" | "replay:tick" | "replay:pause" | "replay:stop", listener);
```

## Start

- `cell` defaults to the active cell.
- `from` is read on that cell's bars the same way chart replay reads it.
- The close of that cell's last bar at or before `from` establishes the shared replay time.
- Every other cell keeps bars that closed by that time.
- Market calendars naturally limit available bars; no synthetic bars are created.

## State

```ts
interface WorkspaceReplayState {
  active: boolean;
  playing: boolean;
  intervalMs: number;
  cursorTime: number | null;
  remaining: number;
  nextTime: number | null;
}
```

- `active`, `playing`, and `intervalMs` describe the workspace clock.
- `cursorTime`, `remaining`, `nextTime`, and `bounds` are read from the active cell.
- Switching active cell updates those active-cell-derived values without changing the shared clock.

## Cell and layout changes

- A cell added by a layout change joins at the shared replay time.
- A cell switching symbol or timeframe rejoins after its new bars load.
- A cell switching timeframe keeps its place in the shared clock.
- A dormant cell does not participate.
- Layout changes do not reset the workspace clock.
- Active-cell changes do not reset the workspace clock.

## Ending

Replay stops when:

- `stop()` is called;
- any participating chart reaches its last bar;
- the workspace is destroyed;
- a fatal feed/setup failure makes replay impossible.

Stopping clears replay state on every cell and resumes normal live behavior.

## Header

The header replay control drives `ws.replay`. It reflects workspace replay state and the active cell's cursor/remaining values.

## Direct chart replay

`AtlasChart.replay` remains a valid chart-local API for standalone charts.

Calling `chart.replay` directly while mounted in a workspace replays only that chart and does not start workspace replay. Host chrome should use `ws.replay`.

## Persistence

Replay state is not included in `getState()` and is not restored.

## Acceptance

- All cells share one clock.
- Different timeframes cut at the correct bar closes.
- The finest timeframe sets the pace.
- Layout and cell changes rejoin at the shared time.
- Live updates do not leak into replayed history.
- Replay stops everywhere together.
- Reload never restores a replay.
