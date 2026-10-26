# T14I — Indicator implementation backlog

**Status:** active. This is the single place for remaining indicator work.
Baseline: core 592 tests, Pine addon 45, demo 16, visual smoke 5.

## Done

- Unified native/script indicator registry and evaluation path
- Persistent in-process and worker streaming; live primary and secondary tails
- Pine inputs/props, source references, workspace persistence
- Plots/OHLC, fills, levels, bands, backgrounds, barcolors, markers/chars
- Labels, lines, boxes, tables, linefills
- Reference platform text metrics and merged table spans
- Strategy entry/exit/PnL markers
- Pine library imports through a host `importResolver`, including worker
  round-trip and imported enum options
- Footprints in-process and worker
- Demo `PineWorkerEngine`, native study worker, per-symbol `DemoFeed`
- `force_overlay` routing with main-pane scale contribution and hit-testing
- `plotarrow` proportional height, fill colors/gradients/`fillgaps`,
  curved polylines and arrow line styles, box extension rendering
- Label and table-cell hover tooltips
- `request.security_lower_tf` parity fixture

## Active follow-ups

The verified reference platform support batch is complete. Remaining small follow-ups:

1. **Box `extend` propagation** — renderer support is in place; PineTS's
   box-extend value still needs a fixture or upstream fix.
2. **Future drawing coordinates** — bar-index/time projection is supported; the
   time scale still needs an explicit future-range policy for off-screen points.
3. **Compare indicator** — not implemented. It must wait for the scale/pane
   ownership redesign in `T02a-scale-redesign.md`; a reference platform-like Compare
   needs a study-like indicator with symbol input, normalization, scale
   placement, legend, feed hydration, and add/remove UI.

## Deferred feature/UI work

- Input groups, inline rows, input tooltips, and a declaration-props editor.
  Grouping can be added, but UI work is not the current focus.
- Script alerts (`alert()` / `alertcondition()`) wired into the alert provider;
  revisit with the alert-system redesign.
- Source-library management UI. Engine-level imports are done; the demo editor
  does not manage libraries yet.
- Independent secondary subscriptions. Keep the reference model model: secondary tails
  refresh when the primary stream advances.

## Backlog — host/deployment

- Source authorization/entitlement and provider capability negotiation
- Production worker CSP/hosted-worker policy; demo currently uses Blob URLs
- Packaged browser worker build
- Resource/quotas policy is not a product priority right now

## Upstream PineTS limits

PineTS hardcodes these request families as unsupported:
`request.financial`, `dividends`, `splits`, `earnings`, `economic`,
`currency_rate`, `quandl`, and `seed`. Reference model has no data-feed hook for them;
`request.*` methods themselves call `unsupportedRequest`. Adding fields to
`ResolvedSymbolInfo` will not activate them. There is no Atlas data-feed hook
for them; a real implementation needs upstream PineTS request methods (or an
adapter patch).

PineTS declaration props are only partially wired (`timeframe`,
`timeframe_gaps`, `max_bars_back`, etc.). Wait-for-close is Pine’s
`barmerge.lookahead_off`/close-time behavior, not a separate Atlas API; where it
matters it is already carried by the secondary-context alignment.

## Backlog / parked / non-goals

- **Price-scale redesign** — parked in `T14-scale-parking.md` until feature
  work completes.
- **Strategy backtests/order simulation** — backlog; trade fills are the
  supported rendering surface.
- **Porting native studies wholesale to Pine** — out of scope; native studies
  remain native.
- **Declarative requirement-graph runtime** — not needed for this path.
- **Catalog filtering by engine capability** — not needed.
- **Table crosshair-reactive mode** — not a Pine feature; not a parity item.
- **Drawing `show_last`/`offset`** — Pine drawings do not expose these;
  `show_last`/`offset` belongs to plots/fills.
