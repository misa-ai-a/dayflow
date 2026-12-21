# Architecture

## Shape

```
UI (web/js/ui/*)  ->  state (web/js/state.js)  ->  storage port (web/js/core/store.js)
        |                       |
        |                       +--> engine (web/js/core/rules.js, student.js, habits.js, ...)
        +-- renders state, calls actions, never touches storage directly
```

- **`web/js/core/*` is pure.** No DOM, no `Date.now()`, no storage. Every function takes what it needs, which is why the whole domain is testable in Node.
- **`web/js/state.js`** owns the model, the actions and the persistence calls. Views are render functions over `(state, app)`.
- **`web/js/ui/*`** builds DOM with small helpers (`h`, `Surface`, `Button`, `TimelineRow`, ...). There is no virtual DOM; each action re-renders the active view and keeps the scroll position per tab.
- **`web/js/core/store.js`** is the storage port: one narrow backend interface (`get`, `all`, `batch`, `clear`) with three implementations (IndexedDB, localStorage, memory), revision guards and named error codes (`CONFLICT`, `QUOTA`, `CORRUPT`, `BLOCKED`).

## Engine contract

`planDay(input)`:

```js
input = {
  now,            // minutes since local midnight; nothing is placed before it
  wake, bed,      // "HH:MM"
  windows: [{start, end}],        // default: wake -> bed
  locks: [{id, label, start, end}],   // fixed commitments, never moved
  completed: [{id, start, end}],      // already happened
  tasks: [{id, label, kind, minutes, microMinutes, order, deps, deadline,
           notBefore, portable, splittable, minChunk, droppableOnHeavy}],
  mode: 'normal' | 'recovery' | 'illness' | 'travel' | 'no-motivation' | 'off' | 'low-energy',
  heavy: boolean
}
```

returns `{ placed, unplaced, conflicts, changes, ruleVersion, free, coverage }` where every unplaced task carries one of the documented reason codes (`SLEEP_HOLD`, `LOCK_CONFLICT`, `LATE_START`, `RECOVERY`, `PORTABLE_ONLY`, `MICRO_FIT`, `NO_WINDOW`, `USER_EDIT`) plus a detail string.

### Placement algorithm

1. Validate input; normalise locks, completed blocks and tasks. Unknown fields are rejected, not guessed.
2. Detect overlapping locks and report them. Nothing is moved automatically.
3. Availability = windows minus locks minus completed.
4. **Two phases.** Committed demands (recovery, meals, fixed obligations, essential work, recall) are placed first, in their own order. Movement and optional challenges only take what is left. Without this, a morning walk eats the 45 minutes lunch needed.
5. Each task is placed in the earliest gap that fits at or after `max(now, notBefore, dependency end)`, never past `deadline`.
6. If it does not fit: an approved micro variant, then a split across gaps (movement and focus only), then an unplaced row with a reason.
7. Mode gates: recovery/illness keeps meals and rest only; travel keeps portable work; off keeps rest and optional revision; no-motivation places a five-minute entry with an explicit exit first.
8. Heavy days drop optional challenges before anything else and record the drop in `changes`.

Properties the tests hold it to: no overlap, no negative duration, stable output for the same input, no task placed twice, nothing in the past, every class keeps its full length.

## Storage contract

- One object store per collection (`days`, `events`, `habits`, `journal`, `goals`, `samples`, `suggestions`, `changes`, `preferences`, `profile`, `meta`), as `docs/DATA.md` describes.
- Every mutation writes through `guardedWrite`, which reads the revision, compares it with the caller's expectation and writes the new revision in the same transaction. A mismatch raises `ConflictError` and the UI says another tab saved first.
- IndexedDB open is raced against a 2.5 s timeout. A blocked database falls back to localStorage, then to memory with a visible warning; the app never pretends it saved.
- A plan and its events land in one batch, so an interrupted write cannot leave a block without its event.

## Decisions and their trade-offs

| Decision | Why | Cost |
| --- | --- | --- |
| No build step, no dependencies | Runs from any static host, works offline, engine testable in Node | No TypeScript type-checking; the traceability matrix stands in for compile-time guarantees |
| One document per day, not per block | A plan is edited as a unit and stays consistent | Very large histories would need paging; not a problem at this scale |
| Two-phase placement | Honours precedence without reordering the documented student sequence | Movement can land in the morning gap even when the day is full later |
| `order` beats `tier` within a phase | The student sequence (class -> recall -> DPP -> lunch) is explicit | A caller who sets both must mean it |
| Preview data behind `?demo=1` | Real screenshots and a try-before-you-enter path, through the real import code | One extra module in the shipped folder |
| Skip, not fake, browser-only cases | A green tick that was never executed is a lie | The suite reports 3 skipped tests, on purpose |

## Assumptions (marked, not hidden)

1. **Wall-clock minutes, not absolute instants.** The engine works in minutes from local midnight and does not model a 23-hour DST day. The check-in captures the real clock, so a plan is rebuilt from that rather than from a stored offset. Documented limitation, tested as far as it goes in case 12.
2. **`off` and `low-energy` days reuse the `RECOVERY` reason code** with a `detail` of `mode:off`. The documented reason list has eight codes; adding more would break the contract, so the detail carries the distinction.
3. **Heavy-day drops use `NO_WINDOW` with `detail: heavy-day-drop`**, for the same reason.
4. **A class block keeps its full length** including any break; the break is a reminder at 50 minutes, not a gap in occupancy. This matches `docs/RULES.md` ("extend occupancy if video runtime excludes breaks").
5. **The student sequence** is defined by the builder (`student.js`), not inferred by the engine.
6. **Journal text is never joined into analytics** (`docs/DATA.md`), so progress reads events only.
