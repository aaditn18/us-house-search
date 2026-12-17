---
name: to-tickets
description: Break a plan, spec, or the current conversation into a set of tracer-bullet tickets, each declaring its blocking edges, published to the configured tracker (edges as text in one file per ticket locally, or native blocking links on a real tracker).
disable-model-invocation: true
---

# Ticket breakdown

This skill breaks an approved spec into tracer-bullet tickets, each declaring the tickets that block it.
The tracker is GitHub Issues on this repo, used as `docs/agents/issue-tracker.md` describes.

## Context gathering

- Read the spec with `gh issue view <n> --json title,body,comments` when the user passes an issue number.
- Read the code in `src/` that the spec touches, using `GLOSSARY.md` terms and respecting `docs/adr/`.
- Schedule any prefactor of `src/` that makes the change easy as the first ticket.

## Vertical slice rules

- Cut each ticket as a narrow but complete path through every layer: MCP tool, data access, widget and tests.
- Make each ticket demoable or verifiable on its own.
- Size each ticket to fit one fresh context window.
- Give each ticket its blocking edges: the tickets that must finish before it starts.
- *Never cut a horizontal ticket that covers one layer only.*

## Wide refactors

A wide refactor is one mechanical change, such as renaming a shared type, that breaks call sites across the whole codebase.
Sequence it as expand, migrate and contract instead of a vertical slice:

1. Expand: add the new form beside the old one, so nothing breaks.
2. Migrate: move call sites in batches sized by blast radius, one ticket per batch, each blocked by the expand ticket.
3. Contract: delete the old form in a final ticket blocked by every migrate batch.

## Breakdown review

- Show the proposed tickets as a numbered list with `Title`, `Blocked by` and `What it delivers` for each.
- Ask the user to check the granularity, each `Blocked by` edge, and any ticket to merge or split.
- Revise the list until the user approves it, which they signal by typing `approve tickets`.

## Publishing

- Publish tickets in dependency order, blockers first, with `gh issue create --label ready-for-agent`.
- Set each ticket's `Blocked by` section to the issue numbers that gate it.
- Link each ticket to the spec with `Parent: #<spec>` at the top of its body.
- *Never close or edit the parent spec issue from this skill.*
- *Never put file paths or code snippets in a ticket, because they go stale fast.*

```markdown
Parent: #<spec>

## What to build
The end-to-end behavior this ticket makes work, from the user's point of view.

## Acceptance criteria
- [ ] Criterion 1
- [ ] Criterion 2

## Blocked by
- #<issue>, or "None (can start immediately)"
```
