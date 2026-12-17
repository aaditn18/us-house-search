---
name: diagnosing-bugs
description: Diagnosis loop for hard bugs and performance regressions. Use when the user says "diagnose"/"debug this", or reports something broken/throwing/failing/slow.
---

# Bug diagnosis loop

Work through the six phases in order, and skip a phase only with a stated reason.
Read `GLOSSARY.md` and the records in `docs/adr/` for the suspect area before phase 1.

```mermaid
flowchart LR
  A[1 Feedback loop] --> B[2 Reproduce and minimise] --> C[3 Hypotheses] --> D[4 Instrument] --> E[5 Fix and regression test] --> F[6 Cleanup]
  D -- hypothesis falsified --> C
```

## Redaction

- Replace every secret in commands, output and captured files with `<REDACTED>` before you show it.
- Read credentials from environment variables such as `$PROVIDER_KEY`, so they never appear in shown output.
- Tell the user when the `<REDACTED>` output is too thin to diagnose the bug.

## Phase 1: feedback loop

A tight pass/fail command that goes red on this exact bug is the whole skill: every later phase only consumes it.
Try these loop shapes, roughly in order:

| Loop | Example |
|---|---|
| Failing test | `npx vitest run src/search/rank.test.ts` |
| HTTP script | `curl -s localhost:8787/mcp -d @fixtures/search.json` |
| CLI with a fixture | `node dist/cli.js < fixtures/in.json`, diffed against a snapshot |
| Headless browser | A Playwright script asserting on the rendered widget |
| Replayed trace | A captured request in `fixtures/` replayed through one code path |
| Throwaway harness | One function call against a minimal slice of `src/` |
| Fuzz loop | 1000 random inputs for a "sometimes wrong" bug |
| Bisection | `git bisect run <script>` between a good and a bad commit |
| Differential | The same input through the old and new version, outputs diffed |
| Human in the loop | `scripts/hitl-loop.template.sh`, only as a last resort |

- Speed the loop up by caching setup and narrowing the `vitest` test filter.
- Sharpen the signal by asserting on the exact error text in `expect()`, not on "did not crash".
- Pin the loop's behavior with `vi.useFakeTimers()`, a fixed random seed and a temp directory.
- Raise a flaky bug's reproduction rate with a shell `for` loop of 100 runs until the rate is debuggable.
- List what you tried when no loop is possible, in a message that asks the user for environment access or a captured `.har` file.

Phase 1 is done when you can show one command, already run, that is red-capable on the user's exact symptom, deterministic, fast and runnable unattended.

- *Never form a hypothesis before that command exists: that shortcut is the failure this skill prevents.*

## Phase 2: reproduction

- Confirm the loop fails with the exact symptom the user described, not a nearby failure.
- Record the exact error message or wrong output from three repeated runs of the loop.
- Cut inputs, callers, config and steps one at a time, re-running the loop after each cut.
- Stop cutting when removing any remaining element turns the loop green.

## Phase 3: hypotheses

- Write three to five ranked hypotheses before testing any of them.
- State each one as a prediction: "if X is the cause, changing Y makes the bug disappear".
- Discard any hypothesis that cannot state such a prediction.
- Post the ranked list to the user before the first probe, without waiting for a reply.

## Phase 4: instrumentation

- Tie each probe to one prediction from phase 3, changing one variable per run of the loop.
- Prefer `node --inspect` or a REPL over logging, and log only at the boundaries that separate hypotheses.
- Tag every debug log with a unique prefix such as `[DEBUG-a4f2]`, so cleanup is one `git grep`.
- Measure a performance regression with `performance.now()` or `node --cpu-prof` before bisecting it.
- *Never add blanket logging to search through afterwards.*

## Phase 5: the fix

- Find a correct seam, where a test exercises the real bug pattern as it occurs at the call site.
- Turn the minimised repro into a failing `vitest` test at that seam, and watch it fail.
- Apply the fix, then watch the new test pass.
- Re-run the original phase 1 loop against the fixed code.
- Record a missing seam as a finding for `/improve-codebase-architecture`.

## Phase 6: cleanup

- Re-run the phase 1 loop to confirm the original repro no longer fails.
- Confirm the regression test passes in `npm run check`.
- Remove every line that `git grep -n 'DEBUG-'` finds.
- Delete throwaway harnesses and `prototype` files from the branch.
- State the hypothesis that proved correct in the commit message.
