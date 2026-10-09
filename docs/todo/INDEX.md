# Todo Index

Priority-tiered index of every active todo in this folder, maintained by `~/.claude/scripts/todo_index_drift.py` against each file's YAML frontmatter.
Priority is derived (impact: high=P0, med=P1, low=P3; +1 tier if effort is high; +1 tier if risk is high), so edit `impact`/`effort`/`risk` in the todo file and re-run the script rather than hand-sorting rows. A hand-edited priority that disagrees with the derivation is kept as a manual override.

Check drift: `uv run ~/.claude/scripts/todo_index_drift.py` — rewrite tables: add `--fix`.

Not todos: the PRD (`wedding-shot-companion.md`) and the spec (`wedding-shot-companion-plan.md`) live here without frontmatter, so the script skips them. Completed work is in `docs/complete/`.

## P0 — Now

| Todo | Status | I | E | R | Notes |
|---|---|---|---|---|---|
| `phone-experience-review` | define | high | low | low | Thursday night after the install: keep or spike each native-list and UX compromise (runbook Part 3) |
| `device-install-and-rehearsal` | develop | high | low | med | Do first: P2 USB install on both phones, P10 rehearsal, Saturday clean-up (runbook) |
| `custom-checklist-list` | develop | high | med | med | D5 = B: RN list (ReanimatedSwipeable + reorderable-list) behind a Custom/Native toggle; gesture spike first; 0.1.2 Thu night, 1.0.0 Fri by 13:00 |
| `orchestrator-handoff-2026-10-09` | develop | high | med | med |  |

## P1 — Next

| Todo | Status | I | E | R | Notes |
|---|---|---|---|---|---|
| `design-pass-2026-10` | develop | high | high | med |  |
| `after-the-wedding` | backlog | med | low | low | Retro, D12 decision, npm float after the cooldown |
| `pose-grid-reorder` | develop | med | med | med | Long-press drag on the Poses grid (sortables Sortable.Grid) behind an Experimental switch (default on), per-phone order, one-time Shuffle; D4 lift look open for Devon |

## P2 — Queued

_Empty._

## P3 — Backlog

_Empty._

