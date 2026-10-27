# Atlas workspace playground

A workspace-first playground for `@terminal/charts/workspace`. It demonstrates
the product surface owned by the workspace package rather than the older
chart-reference shell:

- shared workspace header;
- 2x2 grid and four mounted chart cells;
- registered right dock panel;
- registered widget action;
- central keymap and shortcuts panel;
- package-owned workspace picker;
- workspace replay controls;
- host-owned theme toggle;
- workspace persistence.

Host-owned controls live in the playground shell. Theme is never written into
the workspace document; replay is transient.

## Build

```bash
pnpm --filter @terminal/charts playground:build
```

The build writes a self-contained static page to
`packages/charts/playground/dist/index.html`.

## Serve

```bash
pnpm --filter @terminal/charts playground:serve
# open http://localhost:8126/
```

## Verify

```bash
pnpm --filter @terminal/charts playground:verify
```

Verification launches Chromium through `playwright-core`, mounts the workspace,
checks the header/cells/docks/action/picker/shortcuts/theme/replay behavior, and
confirms theme and replay do not appear in `getState()`.
