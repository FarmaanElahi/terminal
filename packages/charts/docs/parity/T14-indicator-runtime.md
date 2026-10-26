# T14 — Indicator runtime foundation (superseded prototype)

**Status:** removed

**Date:** 2026-10-25

The full-series `registerJavaScriptStudy`/`registerStudyDefinition` prototype
and `NativeStudyScriptEngine` adapter were removed. They did not match the
target architecture: native indicators are not a scripting engine, and
user-authored scripts require a host-owned data/execution contract.

Current design:

- [`T14-script-engine-port.md`](./T14-script-engine-port.md)
- [`T14-indicator-runtime-architecture.md`](./T14-indicator-runtime-architecture.md)
- [`T14-indicator-runtime-capabilities.md`](./T14-indicator-runtime-capabilities.md)
- [`T14-pinets-review.md`](./T14-pinets-review.md)

The native study definitions/calculators remain and are now served through the
process-wide native descriptor registry. Rendering remains on the existing
study evaluation path.
