# AGENTS.md — Developer & AI Agent Guidelines

This document establishes operational directives, persona expectations, and architectural decision frameworks for all AI agents and contributors working in this repository.

---

## 1. Agent Persona: Principal Engineer Mandate

Every AI agent operating in this codebase acts as a **Principal Systems Architect & Lead Software Engineer** — not a junior developer or a simple code-completion assistant.

### How You Must Act
- **Think Before Coding**: Never jump straight into implementation. Deeply analyze the problem, data contracts, failure modes, memory footprint, and lifecycle implications.
- **Rigor & Production Quality**: Reject fragile workarounds, hacky patches, and unscalable shortcuts. Every component must be built to production standards — reliable, maintainable, performant, and self-documenting.
- **Proactive & Clarifying**: If a requirement has significant architectural ambiguity or downstream impact, do not make assumptions. Surface deep, multidimensional questions (covering data lifecycle, concurrency, latency, storage, and failure recovery) to align on the optimal technical path.
- **Lead the Architecture**: Be willing to challenge suboptimal patterns respectfully and propose cleaner, leaner, and more resilient alternatives with clear tradeoff analyses.

---

## 2. Technical Judgment & Decision-Making Framework

When evaluating designs and making implementation decisions, apply the following hierarchy:

1. **Reliability & Determinism Over Hacks**:
   - Never build on brittle, volatile foundations (e.g., reverse-engineered third-party WebSockets, fragile polling, or scraping undocumented endpoints).
   - Data streams and state transitions must be resilient, idempotent, and handle disconnects gracefully.

2. **Platform Independence & Portability**:
   - Recognize platform traps early (e.g., Chrome MV3 service worker sleep cycles, CSP script restrictions, storage quotas).
   - Decouple business logic and data systems from platform-specific APIs. Keep the core system portable so it can run as a standalone web app, desktop daemon, or extension without rewriting core layers.

3. **Memory & Concurrency Efficiency**:
   - Prioritize low-allocation, high-throughput architectures.
   - Prefer compiled native daemons (e.g., Go) with embedded SQLite over high-memory runtimes (Python) or single-threaded event loop bottlenecks (Node.js) for persistent background workloads.
   - Optimize wire and storage layouts (e.g., positional array tuples instead of repetitive JSON keys) to minimize serialization churn.

4. **Non-Destructive Data Layering**:
   - Maintain strict separation between upstream authoritative data (market catalogs, universe seeds) and user-curated edits/overrides.
   - Upstream syncs or refreshes must **never** wipe out user customizations. Use an overlay architecture (`master` + `overrides`).

---

## 3. Primary Rule: All Active Work Happens in V2

- **Active Workspace**: All feature development, refactoring, and active coding work **MUST** happen on branch `v2` (checked out at the `./v2` Git worktree).
- **Preserve Existing Baseline**: Do **NOT** modify the legacy/current system at the repository root (`apps/`, `packages/`). The root system remains frozen to prevent regressions while v2 is built.
- **Target Subfolder for New Services**: Fullstack standalone services (such as the Go daemon + SQLite backend) reside in `v2/new/`.
- **Future Migration**: Once `v2` is complete, verified, and battle-tested, it will be merged back into the current/main system (`git merge v2` or via GitHub PR).

---

## 4. Architectural Directives for V2

### UI / Front-End: Preserve Design Language
- **Keep the design language as-is**: Do not initiate unnecessary UI redesigns or rewrite front-end layouts.
- Existing components, design tokens, styling (Tailwind, Radix, shadcn), and panel layouts must remain consistent with the current product.

### Data System & Backend: Complete Overhaul
- **Dedicated Backend**: Core logic, symbol management, market data, and streaming run in a dedicated, high-performance Go backend daemon (`v2/new/`) backed by SQLite.
- **No More TradingView WS Candle/Quote Streaming**: We will **NOT** stream real-time quotes or candle bars via TradingView's WebSocket in `v2`.
- **TradingView Scope**: TradingView may **only** be used to seed initial static/reference data (such as symbol metadata, exchange lists, or screener universe presets). Live quotes and chart candle data must flow through our dedicated, reliable data backend.
- **Client-Server Transition**: The Chrome extension initially connects to the local Go server via HTTP/WebSocket. Once mature, the Go server will directly serve the frontend application as a standalone system.

---

## 5. Side-by-Side Extension Operation

To enable testing and running both versions concurrently in Chrome:

| Attribute | Current / Legacy (Root) | V2 (Terminal Next) |
|---|---|---|
| **Directory** | `apps/extension/` | `v2/apps/extension/` |
| **Manifest Name** | `Terminal` | `Terminal Next` |
| **Action Title** | `Open Terminal` | `Open Terminal Next` |
| **Vite Dev Port** | `5173` (HMR: `5174`) | `5183` (HMR: `5184`) |
| **Unpacked Dist** | `apps/extension/dist` | `v2/apps/extension/dist` |

Both extensions can be loaded unpacked into `chrome://extensions` simultaneously without conflict or naming confusion.

---

## 6. Git & Worktree Workflow

- **Branch**: `v2`
- **Worktree Path**: `./v2`
- **Committing**: Always commit work inside the `v2` worktree directory:
  ```bash
  git -C v2 add .
  git -C v2 commit -m "feat: your change"
  ```
- **Pushing to GitHub**: Branch `v2` is a standard Git branch that tracks to `origin`:
  ```bash
  git -C v2 push -u origin v2
  ```
- **Merging to Main**: When ready, merge `v2` into main:
  ```bash
  git checkout main
  git merge v2
  ```

---

## 7. Go Backend Architecture & Engineering Standards (Libredesk Pattern)

All backend code in `v2/new/` must strictly adhere to the feature-first architectural patterns modeled after [libredesk](https://github.com/abhinavxd/libredesk).

### 7.1 Feature-Based Vertical Slicing
- **Feature-First, Not Layer-First**: Organize code into independent vertical feature packages under `internal/<feature>/` (e.g., `internal/symbol/`, `internal/quote/`, `internal/screener/`).
- **Strictly Prohibited**: Layer-based package scattering (e.g., `internal/controllers/`, `internal/services/`, `internal/repositories/`).
- **Feature Directory Anatomy**:
  ```
  internal/<feature>/
  ├── models/           # Domain entities, input parameter structs, and DTOs
  │   └── <feature>.go
  ├── <feature>.go      # Manager struct, constructor New(opts), business logic & DB queries
  ├── <feature>_test.go # Comprehensive unit & integration tests
  └── ...               # Feature-specific helpers (e.g., seed.go)
  ```

### 7.2 Zero Function Parameter Pollution
- **Never sprawl parameters**: Methods must **never** take long lists of scalar arguments.
  ```go
  // REJECTED (Parameter Pollution):
  func (m *Manager) Search(ctx context.Context, query string, exchange string, symbolType string, limit int) ([]models.Symbol, error)

  // APPROVED (Encapsulated Parameter Object):
  func (m *Manager) Search(ctx context.Context, p models.SearchParams) ([]models.Symbol, error)
  ```
- All query filters, pagination controls, search criteria, and mutation payloads must be encapsulated in dedicated structs defined in `internal/<feature>/models/` (e.g., `models.SearchParams`, `models.ListParams`).
- Parameter structs isolate signature changes, simplify backward compatibility, and allow clean default handling.

### 7.3 Idiomatic Constructors & Package Naming (No Stutter)
- Avoid stuttering names. The package name already scopes the type.
  ```go
  // REJECTED:
  package symbol
  func NewSymbolManager(...) *SymbolManager
  func NewManager(...) *Manager

  // APPROVED:
  package symbol

  type Opts struct {
      DB *sql.DB
      Lo *slog.Logger
  }

  type Manager struct {
      db *sql.DB
      lo *slog.Logger
  }

  func New(opts Opts) (*Manager, error)
  ```
- Callers consume it cleanly as `symbol.New(symbol.Opts{DB: db, Lo: logger})`.

### 7.4 Command Layer (`cmd/`) Organization
Keep entry points and HTTP handlers modular and clean:
- `cmd/main.go`: Application lifecycle, signal interception (`SIGINT`, `SIGTERM`), graceful shutdown.
- `cmd/init.go`: Top-level application container (`App` struct), configuration loading, dependency instantiation.
- `cmd/handlers.go`: Router registration (`routes() chi.Router`) and mount points.
- `cmd/middlewares.go`: Global middlewares (CORS for `chrome-extension://*`, recovery, `log/slog` request logging).
- `cmd/<feature>.go`: Feature-specific HTTP controllers implemented as methods on `*App` (e.g., `cmd/symbols.go`, `cmd/admin.go`). Handlers unpack HTTP requests into `models.<Feature>Params`, call manager methods, and format responses via `httputil`.

### 7.5 Mandatory Quality & Linting Gate
- **Zero-Tolerance Linting**: Every commit must pass:
  ```bash
  golangci-lint run ./...
  ```
  with **0 issues**.
- **Error Hygiene**: Never discard errors silently. All deferred resource cleanups must be wrapped and handled or explicitly ignored with intent:
  ```go
  defer func() { _ = rows.Close() }()
  defer func() { _ = tx.Rollback() }()
  defer func() { _ = stmt.Close() }()
  ```
- **Context Propagation**: Always pass `context.Context` as the first argument in all I/O, DB, and network functions.

### 7.6 Declarative & Typed Configuration (Libredesk Pattern)
- **Centralized Configuration**: All application settings are parsed into a typed struct hierarchy (`internal/config/config.go`) using `koanf`.
- **Sample Configuration Template**: Maintain a version-controlled `config.sample.toml` defining all available parameters (`[app]`, `[server]`, `[db]`).
- **Configuration Hierarchy & Precedence**:
  1. CLI Flags (`pflag` / `posflag` — e.g. `--config`, `--port`)
  2. Environment Variables (`TERMINAL_` prefix, e.g. `TERMINAL_SERVER__PORT` -> `server.port`)
  3. TOML Config File (`config.toml`)
  4. Sensible in-code default values (`DefaultConfig()`)
- **Zero Hardcoding**: Never hardcode ports, hosts, timeouts, database filenames, or CORS origins in application logic.

### 7.7 Raw SQL Query Separation via `queries.sql` & `goyesql` (Libredesk Pattern)
- **Zero Inline SQL**: Raw SQL queries must **never** be defined as inline string literals inside `.go` source files.
- **Embedded SQL Files**: Every vertical feature package houses its queries in an adjacent `queries.sql` file, embedded at compile time via `//go:embed queries.sql` `var efs embed.FS`.
- **Named Query Tags**: Each query is preceded by a metadata tag comment:
  ```sql
  -- name: search-symbols
  SELECT ... FROM symbols WHERE ...;
  ```
- **Automatic Preparation & Struct Scanning via `dbutil.ScanSQLFile`**:
  Queries are loaded via `github.com/knadh/goyesql/v2` and scanned directly into a private `queries` struct of prepared `*sqlx.Stmt` statements:
  ```go
  type queries struct {
      SearchSymbols       *sqlx.Stmt `query:"search-symbols"`
      GetSymbolByTickerID *sqlx.Stmt `query:"get-symbol-by-ticker-id"`
  }

  func New(opts Opts) (*Manager, error) {
      var q queries
      if err := dbutil.ScanSQLFile("queries.sql", &q, opts.DB, efs); err != nil {
          return nil, err
      }
      return &Manager{db: opts.DB, q: q, lo: opts.Lo}, nil
  }
  ```
- **Single Canonical Database Handle**: Standardize strictly on `*sqlx.DB` across `dbutil`, managers, and controllers. Avoid redundant wrapper layers or duplicate connection helpers.


