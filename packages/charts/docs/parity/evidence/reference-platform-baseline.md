# Reference platform baseline evidence — 2026-10-24

**Status:** captured, local-only raw evidence  
**Target:** public reference platform chart, `#reference-documentation  
**Captured:** 2026-10-24, headless Chromium, 1440x1000, DPR 1, en-US, UTC  
**Raw evidence:** `.parity-evidence/reference-platform/2026-10-24/` (git-ignored)

## Why this exists

The public reference platform chart loads a large, minified webpack application. The
capture gives every track a stable artifact set for static inspection without
guessing at URLs or relying on a different deployment later. It is evidence of
**shipped bytes**, not proof that any specific code path executed.

## Capture summary

- 365 JavaScript responses, all HTTP 200
- 15,921,052 bytes of JavaScript
- `page.html`, `page.txt`, `page.png`
- `network.json`: URL, status, local file, bytes, SHA-256 per script

The page is a live public chart (AAPL, 1D). Live visible behavior must still be
observed with a controlled browser scenario; static strings alone do not prove
runtime behavior.

## Key bundles

| Bundle | Bytes | SHA-256 | Likely use |
| --- | ---: | --- | --- |
| `studies.6e4807d695c2b31d2cde.js` | 208K | `28667ffbc2872e01593f09ce74d0f1c08abaa00d21d143379a4f0de4de1acd99` | study IDs, inputs, plot metadata |
| `full-toolset.9f5bbf871159992006f1.js` | — | `56ff5eb4fc2f67182fcec24ea43d1728cd2efd5c6caaad87fe8e83e249784bd6` | drawing tool inventory/state |
| `chart-renderer.76c284d6bf44b2659fc0.js` | 52K | `86d7944456dbccbd61fb15ec18b932c06efd8224292f9b64448167eb83979725` | published renderer, snapshot, chart API |
| `main_chart.567b79df292f502504e5.js` | 121K | `7f54fb968e55668d78a81428795507dba1ec60ce97c724ed93e5e12c6eb1bf8b` | chart bootstrap/widget |
| `drawing-toolbar.814a4cf8e4d25fecc00e.js` | 93K | `ec1b8267a5d89fac0be49940cb2de5077dfc817e510e61d5bb22af8d679569ff` | drawing toolbar UI/state |
| `chart-widget-gui.1704d20e4e7969de2039.js` | — | `639d67217868dcb348b5ade03ee9335da5f714cdf8c52c55e330eabec89887ce` | chart GUI |
| `study-pane-views.e7d85f26dc39cebc7346.js` | — | `9bacb54b43b5ee701cca08f7c80a3b3e284f55203b89d3031b7a5dfc8907a581` | study pane view |
| `price-scale-mode-buttons-renderer.21606e41802b8bcfb486.js` | — | `cf450424c4ca6dc82f68f9b2ece6ae6b808e78def80306153830c026e94dacdf` | price scale mode UI |

The full set includes `alerts-*`, `replay*`, `watchlist-widget`, `symbol-search`,
`chart-bottom-toolbar`, `header-toolbar`, and localization bundles.

## REA baseline

REA `analyze_javascript_application` was run on the three bundles initially
captured:

- `chart-renderer`, `main_chart`, `runtime`
- Root artifact SHA-256: `92ce887946e211d2288e7c9fcaaf14fe8e8ae945be0d3709ea64b454972be80c`
- Evidence ID: `ev_16c5d64e825189a3b141c2844f0028c9f0db8488b89a84aedbe612bdf4243d79`
- 101 modules, 79,114 AST nodes, 3,776 findings
- Coverage: partial; minified expressions exceeded the 256-depth semantic budget

Analyzing all 365 scripts in one call exhausted the parent result budget. Tracks
must select exact bundles with `source_paths` and analyze focused files instead
of the entire directory.

## Reproduction

```bash
# 1. Capture live page and scripts (Playwright)
pnpm --filter @terminal/charts exec node scripts/parity/capture-reference.mjs

# 2. List bundle identities
cat .parity-evidence/reference-platform/2026-10-24/network.json

# 3. Focused REA analysis
#    input_path: .parity-evidence/reference-platform/2026-10-24
#    format: directory
#    source_paths: ["js/studies.6e4807d695c2b31d2cde.js"]
```

## Known limitations

- Minified webpack chunks: symbols are often short and aliased.
- Webpack bootstrap is inert; REA does not execute target code.
- Live page content and data change over time. Pin a capture date and hash.
- The page may lazy-load additional bundles only after an interaction; capture
  each track's interaction separately.
- Proprietary screenshots and page assets stay local. Do not commit them.
