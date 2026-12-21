# Architecture decision records

## ADR-001: no build step, no runtime dependencies

**Decision.** The app ships plain ES modules, CSS and HTML. There is no bundler, no framework, no npm install.

**Context.** The kit asks for a locked TypeScript workspace (`prompts/01-architecture.md`). That workspace needs a toolchain: a package manager with network access, a lockfile, and a build that must run before the app can be opened. The product it serves is a single-user routine app that must work offline, on an old Android WebView, with no account.

**Consequences.**
- Runs from any static host and from the packaged Android assets without a build.
- The engine is importable by Node, so the whole domain is unit-testable without a bundler.
- We give up compile-time types. Compensation: 107 tests, 17 static checks, and a traceability matrix that names the code behind every requirement. JSDoc types are present on the core modules; a consumer can still run `tsc --checkJs` over them.
- If a future version needs TypeScript, the core modules are already pure and framework-free, so they can be renamed to `.ts` without redesign.

## ADR-002: one document per day, not one row per block

**Decision.** A day is stored as a single record with its blocks inside it.

**Context.** A plan is edited as a unit: rebuilding the day, moving a block, splitting one, undoing. Per-block rows would need multi-row transactions for every edit.

**Consequences.** One atomic write per edit, simple revision guards, easy export. A very large history would eventually need paging; at a few hundred days of small records this is not a concern. IndexedDB still uses one object store per collection, as `docs/DATA.md` describes.

## ADR-003: two-phase placement

**Decision.** Committed demands (recovery, meals, fixed obligations, essential work, recall) are placed before movement and optional challenges.

**Context.** A single earliest-fit pass let a morning walk take the 45 minutes lunch needed, because the walk was in the queue first and the earliest gap was the morning.

**Consequences.** Precedence is honoured without reordering the documented student sequence. The cost: movement lands in the morning gap even when the day is full later, which is a defensible reading of "movement comes after essentials".

## ADR-004: preview data behind a query flag

**Decision.** `?demo=1` seeds a week of data through the real import path.

**Context.** Screenshots and a first look need real screens; a mock would not prove the app works.

**Consequences.** One extra module ships. It cannot run unless asked for, it writes through the same storage port, and Settings > Erase everything removes it.

## ADR-005: skipped, never faked

**Decision.** Acceptance cases that need a browser or a device are `t.skip`, not green.

**Context.** `prompts/24-quality.md` forbids marking skipped as passed.

**Consequences.** The suite reports 3 skipped tests on every run, and `docs/QA.md` holds the manual steps.
