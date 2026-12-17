---
name: verification-before-completion
description: Use when about to claim work is complete, fixed, or passing, before committing or creating PRs - requires running verification commands and confirming output before making any success claims; evidence before assertions always
---

# Evidence before claims

Every claim that work is done, fixed or passing needs fresh output, from this message, of the command that proves it.
The spirit of this rule binds as tightly as its letter: rephrasing a claim does not escape it.

## Gate steps

1. Name the command that proves the claim, such as `npm run check`.
2. Run the full `npm run check` command now, not a partial or earlier run.
3. Read the whole output, the exit code and the failure count.
4. State the real status with the output as evidence when the output contradicts the claim.
5. Make the claim, quoting the evidence, only when the output confirms it.

## Claims and their proof

| Claim | Proof needed | Not enough |
|---|---|---|
| Tests pass | `npm test` output with 0 failures | An earlier run, "should pass" |
| Lint is clean | `npm run lint` output with 0 errors | A partial check |
| Types check | `npm run typecheck` with exit 0 | A passing lint |
| Bug fixed | The original symptom's loop now passes | Changed code |
| Regression test works | Red with the fix reverted, green with it restored | One green run |
| Subagent finished | `git diff` shows the changes | The subagent's own report |
| Requirements met | Each acceptance criterion checked line by line | Passing tests |

## Red flags

- Words such as "should", "probably" or "seems to" in a status update.
- Satisfaction such as "Great!" or "Done!" before any command ran.
- A commit, push or `gh pr create` about to happen with no fresh `npm run check`.
- *Never report success from memory, from a subagent's report, or from a partial run.*

## Scope of the rule

- Apply the gate before every commit, push, PR, task hand-off and subagent delegation.
- Apply the gate to paraphrases and implied success, not only to the exact words "done" or "passing".
