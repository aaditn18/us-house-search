---
name: review
description: Review the current branch against main on two independent axes, spec and quality, using two read-only reviewer subagents. Use before every PR and whenever the user asks for a review.
---

# Two-axis review

Two fresh subagents review the branch, one per axis, so that one axis cannot mask the other.

## Diff and ticket

- Compare against `main` unless the user names another base branch.
- Collect the diff with `git diff --merge-base main` plus `git ls-files --others --exclude-standard`.
- Stop and tell the user when `git diff --merge-base main` is empty or the base ref does not resolve.
- Find the ticket number from `Refs #<n>` in `git log main..HEAD`, or from the `[workflow]` status line.
- Find the parent spec number from the ticket body or the `[workflow]` status line.

## Reviewer dispatch

- Send both Agent tool calls in one message, so the two reviewers run in parallel with fresh context.
- Give `spec-reviewer` the diff commands, the ticket number and the spec issue number.
- Give `quality-reviewer` the diff commands and the output of `git log --oneline main..HEAD`.
- *Never paste the diff into the prompts: pass the commands that produce it.*

## Output

- Show the two reports under `## Spec` and `## Quality`, unmerged and in their original order.
- End with one line per axis giving its finding count and its worst finding.

## Findings follow-through

- Call the Skill tool with `receiving-code-review` before changing any code.
- Fix each finding that `receiving-code-review` confirms against the code.
- Answer each finding it rejects with a test name or a `file:line` reference.
- *Never claim a finding is fixed without a fresh `npm run check` run in the same message.*
