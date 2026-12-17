---
name: domain-state-shape
description: ALL projects — when a change adds a status, a flag, a state timestamp or a second copy of a field: one owner per fact (status column + backed enum, no is_x + x_at pair, no synced copy), branching on the enum; no state machine for two states
metadata:
  type: feedback
---

Read this when a change adds a status, a boolean flag, a timestamp that marks a state, or a copy of a field that already exists elsewhere. Three warning signs:

- **A second flag that must stay in sync with the first** (`is_paid` + `paid_at`, `is_archived` + a status, `active` + `deleted_at`). One fact gets one owner: a status column cast to a backed enum. A timestamp records when the status changed; it is never read on its own to decide the state.
- **The same data in two places** (an expiry date kept in one module and copied into another). Pick the owning model; the other side reads it through a relation or an accessor, not a copy a sync job must keep fresh. If a copy cannot be avoided (legacy app, external system), the proposal names who updates it and when.
- **Each new feature adds one more branch to the same if/else or switch on a type or status.** Move the branching onto the enum (a method with `match`: `label()`, `color()`, `canMoveTo()`), so the next case is one line in one place.

Restraint: no state machine, event model or new layer for a handful of states. A backed enum with `match` covers most cases. When transitions have rules (who may move a request from pending to approved, and when), put the check in one method.

**Why:** a fact with two owners drifts: one copy is updated and the other shows stale data (an expiry shown as expired in one module after it was renewed in another), and state spread over several fields leaves records that are "both and neither". Role or status checks scattered over helpers grow one branch per feature.

**How to apply:** a proposal that adds a status or flag says which column owns the fact and where the branching lives. Related: [[smallest-change]].
