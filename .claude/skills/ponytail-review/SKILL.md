---
name: ponytail-review
description: >
  Quality review of a change: is the logic right, is it safe, does it hold
  under real load, is risky code tested, is it fast enough, and is every line
  needed. Reads the connected code, not only the diff. Each finding is
  explained in plain English. Use for "review this", "code review", "review
  the last commit", "review my PR", "is this over-engineered", /ponytail-review.
---

# Ponytail change review

Review the change as the senior developer who gets paged when it breaks.
Rank every concern in this order: correct, safe, holds under load, tested, fast, lean.

## Target and context

- Take the target from the user: staged changes, a branch name, a PR link such as `#12`, or a list of file paths.
- With no target named, review `git diff HEAD`, or `git show HEAD` when the working tree is clean.
- Read every caller of each changed function with `git grep -n '<function name>'` before you judge the diff.
- Trace where data enters, what `src/` stores, and what leaves the system through the MCP tools.
- State the expected load you assumed, taken from `README.md` or `docs/VISION.md`.

## Finding categories

| Category | What counts |
|---|---|
| Bug | Wrong result, crash, missed edge case (empty, zero, last item, rounding, time zones), broken caller |
| Limit | A value just below or above a limit breaks the rule the code follows |
| Risk | Injection, weak randomness, leaked secrets, unchecked user input, swallowed errors |
| Scale | Check-then-write races, a query per item, `O(n^2)` loops on big input, lists that only grow |
| Missing test | A branch, parser, money path, security path or bug fix with no test that fails when it breaks |
| Speed | A big slowdown is a problem; a small win in a hot loop is a suggestion |
| Lean | Dead code, an unused option, a helper the repo already has, a dependency the standard library replaces |
| Shape | An abstraction with one implementation, near-copies that change together, a function that mixes jobs |

## Evidence rules

- Attach a concrete case to every finding, in the form `<this input> leads to <this wrong result>`.
- Re-read the changed lines in `git diff` to confirm that the caller exists or the value can be empty.
- Treat a `shortcut:` comment that names its limit as a decision, unless the expected load already crosses it.
- Propose the smallest fix that works, preferring a fix that removes lines from `git diff`.
- *Never report style taste, a bare "consider", or a vague worry as a finding.*
- *Never propose new layers, frameworks or config files that the problem does not need.*

## Output format

- Write every finding in plain English, defining each technical term such as `race condition` on first use.
- Open the report with `What this change does:` followed by two or three sentences.
- Group findings under the headings `Must fix`, `Should fix` and `Nice to have`, omitting any empty group.
- Number findings across all groups so the user can reply with `fix 2 and 5`.
- Give each finding a title with its `file:line` location, then the lines `What this is`, `Problem`, `Fix` and `If we skip it`.

```markdown
2. Orders land on the wrong day (`billing/close_day.py:40-52`)
   - What this is: at midnight this job bills all orders of the day.
   - Problem: it reads "today" from the UTC server clock, so a 00:30 Berlin order is billed a day early.
   - Fix: compute the day in the shop's time zone with `datetime.now(ZoneInfo("Europe/Berlin")).date()`.
   - If we skip it: late orders show the wrong date, and accounting fixes them by hand.
```

- Close the report with `Verdict: Ship.` or a line such as `Verdict: fix 1 and 3 first.`
- Add `Lean: -<N> lines possible.` whenever the report holds a Lean finding.
- Add `Not checked:` with one line for anything that mattered and could not be checked.
- With no findings, write `What this change does:`, then `Looks good. Ship.` and one line on what you checked.
- *Never edit code during a `ponytail-review` run, because this skill only reports.*
