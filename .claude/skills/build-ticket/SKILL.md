---
name: build-ticket
description: Build one approved ticket end to end on its own branch, test first, then review and open a PR. Typed by the user as /build-ticket #<n>.
disable-model-invocation: true
argument-hint: "#<ticket number>"
---

# Ticket delivery

The hook has recorded the ticket and unlocked code edits for this one ticket.

## Ticket context

- Load the ticket with `gh issue view <n> --json number,title,body,comments`.
- Load its parent spec, whose number appears after `spec #` in the `[workflow]` status line.
- Re-read the spec sections `How This Serves The Vision` and `Testing Decisions`, which fix the agreed test seams.
- Restate the ticket title and its acceptance criteria to the user in three lines.

## Branch setup

- Run `git fetch origin && git switch main && git pull --ff-only` to start from an up-to-date `main`.
- Run `git switch -c feat/<n>-<short-slug>` to create the ticket branch.
- *Never edit code on `main`: the hooks block it.*

## Implementation loop

- Follow `docs/CODING_STANDARDS.md` for every file you write in `src/` or `tests/`.
- Climb the ladder in the `ponytail` skill before each new piece of code.
- Call the Skill tool with `tdd`, and write tests only at the seams the spec's `Testing Decisions` agreed.
- Run `npm run check` after each red-green cycle, because the Stop hook refuses to end a turn on a red check.
- Tag any question that comes up mid-build as `[Current feature]` or `[Follow-up]`, following rule 7 of `CLAUDE.md`.
- Record a `[Current feature]` answer under the spec's `Plan Changes` and in the ticket before you code it.
- Append a `[Follow-up]` answer to `docs/FOLLOWUPS.md`, and leave it out of this ticket.

## Review pass

- Commit with a Conventional Commits message that ends in `Refs #<n>`.
- Call the Skill tool with `review` on the branch.
- Fix every `Must fix` finding, then commit again.
- Fix each `Should fix` finding, or record in the PR body why it stays.

## Pull request

- Call the Skill tool with `pr` to write the PR body, adding `Closes #<n>` and the review verdict.
- Run `git push -u origin HEAD`, then `gh pr create`; the hook runs `npm run check` first and refuses on red.
- Report the PR link to the user and stop, because the user reviews and merges.
- *Never run `gh pr merge`: merging belongs to the user.*
