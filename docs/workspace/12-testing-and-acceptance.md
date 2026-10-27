# Testing and acceptance

## Scope

All tests target desktop Chromium unless a host-specific compatibility target is added later. Mobile is out of scope.

## Unit tests

### Storage and state

- AtlasStorage sync and async adapters.
- Missing storage fallback.
- Failing writes and reads.
- State schema validation and malformed input.
- Debounced writes and destroy flush.
- Workspace index CRUD and active workspace restoration.
- Default workspace creation when the list is empty.

### Grid and layout

- 1x1 through 4x4 layouts.
- Arbitrary rectangles and 16-cell maximum.
- Dormant state preserved across shrink/grow.
- Active-cell fallback when its slot is removed.
- New-cell seed precedence.
- Sync direction and loop suppression.
- Symbol/interval/crosshair/style/time behavior.
- Time sync across different intervals.

### Header and docks

- Header follows active cell.
- Header disable option.
- Favorites persistence.
- Chart type remains per cell under style sync.
- Left/right/bottom placements.
- One panel per placement; all simultaneous.
- Bottom rail visibility and one-active-widget behavior.
- Panel geometry persistence; maximize transient.
- Panel registrations not persisted.

### Actions and keymap

- Deterministic ordering and alignment.
- Actions bind to the active workspace context.
- Re-registration and late refresh.
- Keymap scopes and focus behavior.
- Remap conflicts.
- Per-workspace override persistence.
- Shortcuts panel lists every binding exactly once.
- Destroy removes listeners.

### Indicators

- Native/script persistence.
- Source exclusion.
- Missing script skip warning.
- Restore outside undo history.
- Dormant-cell indicator retention.

### Theme

- Only dark/light accepted.
- Removed themes cannot be selected.
- Theme propagation to all cells and chrome.
- Theme absent from state.

### Replay

- Shared clock and cut rule.
- Finest-timeframe pace.
- Layout/cell changes during replay.
- Live suppression.
- Single-cell tick replay.
- Replay absent from state.

## Integration tests

- Workspace with a fake shared feed and at least four cells.
- Async storage restore through `whenReady()`.
- Workspace picker create/rename/delete/switch.
- Layout transition 1x1 -> 4x4 -> 1x1 -> 4x4.
- Header controls against active cell.
- Docks registering/unregistering late.
- Widget action context across active-cell changes.
- Keymap remap and shortcuts panel.
- Indicator restore with fake native and script catalogs.
- Replay across two timeframes.
- Destroy cleanup and no lingering timers/listeners.

## Visual tests

- Dark and light workspace chrome.
- Header at 1440px desktop width.
- 1x1 layout and 4x4 layout.
- Layout popover with sync switches.
- Left, right, and bottom docks in open/closed/maximized states.
- Workspace picker.
- Shortcuts panel.
- Docks and header resolve theme tokens.

No visual baseline may depend on demo-only chrome.

## Performance tests

- 16 mounted charts remain interactive on desktop Chromium.
- Layout transition does not leak chart instances, observers, or feed subscriptions.
- Replay over 16 cells does not issue look-ahead requests.
- Storage writes are debounced and do not block interaction.
- Dock resize is coalesced to animation frames.

## Package gates

- `pnpm --filter @terminal/charts typecheck`
- `pnpm --filter @terminal/charts test`
- Workspace package typecheck and tests
- Demo typecheck and tests
- Demo build and size budget
- Visual smoke and wiring tests
- No new storage keys outside the documented AtlasStorage namespace

## Acceptance rule

A phase is mergeable only when:

1. Its feature document's acceptance criteria pass.
2. Its unit and integration tests pass.
3. Reviewer confirms no unapproved scope.
4. No implementation detail contradicts `00-scope-and-ownership.md`.
5. The integration branch remains green.

## Documentation gates

A feature change that alters public API, state schema, persistence, theme behavior, replay semantics, or ownership requires a documentation update in the same change set. Undocumented behavior is considered a defect.
