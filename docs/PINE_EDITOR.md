# Pine Editor

Status: Implemented (first cut)

A Vela side panel for writing, saving, and running Pine Script v5/v6 through
PineTS. Scripts belong to the signed-in user and are stored in D1.

## Panel

- Registered with `registerSidePanel` as `pine-editor` / **Pine Editor**.
- Resizable (520px default, 360–960px), maximizable, docked.
- Editor: CodeMirror 6 with a Pine tokenizer, VS Code-style syntax colors and
  the app theme tokens. The app's persisted layout-store theme is passed into Vela
  on boot and on every theme change; Vela itself does not persist it. The panel
  reads the same app theme store and has no separate toggle.
- Autocomplete: PineTS namespace catalog, globals, document variables, snippets.
- Diagnostics: static lint plus PineTS run errors. Logs live in the compact
  drawer under the editor.
- Run adds the script to the active cell; a second run uses `updateCode` on the
  same indicator id.

## Storage

Tables: `scripts`, `script_versions`.

- `scripts` holds the current source, name, language (default `pine`), version,
  favorite flag, and timestamps.
- Every save that changes name/source inserts a `script_versions` row and
  increments `scripts.version`. History is recorded now; restore UI is later.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/scripts/manifest` | Editor list metadata |
| GET | `/api/scripts/manifest?include=source` | Vela Indicators manifest |
| GET | `/api/scripts/:id` | Latest script, fetched on selection |
| POST | `/api/scripts` | Create v1 |
| PUT | `/api/scripts/:id` | Save; version bump on name/source |
| DELETE | `/api/scripts/:id` | Delete |

All routes are authenticated and scoped to the session user. Names are unique
per user (case-insensitive `nameKey`).

The editor loads the manifest, then fetches `/api/scripts/:id` when a script is
selected. Vela's built-in Indicators picker uses the same manifest with
`include=source` and adds entries with `enabled: false`, so scripts never
auto-run on a fresh chart.

## Code locations

- Client: `apps/web/src/client/components/charts/side-panel/pine-editor/`
- Server route: `apps/web/src/server/routes/scripts.ts`
- D1 queries: `apps/web/src/server/scripts.ts`
- Schema: `apps/web/src/server/db/schema.ts`

## Known follow-ups

- Version history UI and restore.
- Live refresh of Vela's Indicators picker after a save (Vela resolves the
  manifest once per workspace; reload shows new scripts).
- Worker-backed Pine engine if large scripts block the chart.
