---
name: review
description: Review the current branch against main on two independent axes, spec and quality, using two read-only reviewer subagents. Use before every PR and whenever the user asks for a review.
---

# Review

Two axes, two fresh subagents, so one does not mask the other.

## 1. Pin the change

- Fixed point: `main` unless the user names another. Diff: `git diff --merge-base main` plus untracked files.
- Stop if the diff is empty or the ref does not resolve.
- Find the ticket (`Refs #n` / `Closes #n` in commits, or the workflow status line) and its parent spec.

## 2. Dispatch both reviewers in parallel

Use the Agent tool, in one message, with fresh context and pointers rather than pasted content:

- `spec-reviewer`: the diff commands, the ticket number, the spec issue number.
- `quality-reviewer`: the diff commands and the commit list.

## 3. Report

Show both reports under `## Spec` and `## Quality`, unmerged and unreranked. End with one line per axis: number of findings and the worst one.

## 4. Act on findings

Follow the `receiving-code-review` skill: check each finding against the code before acting, fix what is real, push back with evidence on what is not. Never claim a fix without rerunning `npm run check`.
