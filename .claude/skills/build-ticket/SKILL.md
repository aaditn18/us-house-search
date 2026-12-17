---
name: build-ticket
description: Build one approved ticket end to end on its own branch, test first, then review and open a PR. Typed by the user as /build-ticket #<n>.
disable-model-invocation: true
argument-hint: "#<ticket number>"
---

# Build a ticket

The hook has recorded the ticket and unlocked code edits. One ticket at a time.

## 1. Load the ticket

- `gh issue view <n> --json number,title,body,comments` and its parent spec (`approve spec #` in the workflow status line).
- Re-read the spec's **How This Serves The Vision** and **Testing Decisions**: the agreed test seams.
- State the ticket title and its acceptance criteria back in three lines.

## 2. Branch

`git switch -c feat/<n>-<short-slug>` from an up-to-date `main` (`git fetch origin && git switch main && git pull --ff-only` first). Code edits on `main` are blocked.

## 3. Build

- Follow `docs/CODING_STANDARDS.md`. Before each new piece of code, climb the ladder in the `ponytail` skill: does it need to exist, is it already in the repo, does the platform do it.
- Call the Skill tool with `tdd`. Test only at the seams agreed in the spec. Red, then green, one slice at a time.
- Run `npm run check` often. The Stop hook runs it too and will not let you end a turn on a red check.

When a question comes up mid-build, tag it **[Current feature]** or **[Follow-up]** (CLAUDE.md rule 7). A
**[Current feature]** answer updates the spec's "Plan changes" and the ticket before you code it. A **[Follow-up]**
goes to `docs/FOLLOWUPS.md`; do not build it in this ticket.

## 4. Review

Commit (Conventional Commits, `Refs #<n>`), then call the Skill tool with `review`. Fix every **Must fix** item and commit again. **Should fix** items: fix, or record why not in the PR.

## 5. PR

Call the Skill tool with `pr` for the body. Add `Closes #<n>` and the review's verdict. `git push -u origin HEAD`, then `gh pr create`. The hook runs `npm run check` first and refuses on red.

Report the PR link and stop. The user reviews and merges. Never merge.
