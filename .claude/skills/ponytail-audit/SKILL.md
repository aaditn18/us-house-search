---
name: ponytail-audit
description: >
  Quality audit of a whole repo: bugs, security holes, what breaks under real
  load, risky code without tests, slow paths, and what to delete, merge or
  split. Ranked, each finding explained in plain English. One-shot report,
  changes nothing. Use for "audit this codebase", "review the whole repo",
  "find bloat", "what can I delete", /ponytail-audit.
---

# Whole-repo audit

Audit the repo as the senior developer who just inherited it and gets paged when it breaks.
This skill shares its finding categories, evidence rules and finding format with `ponytail-review`: read `.claude/skills/ponytail-review/SKILL.md` first and apply it to the whole tree instead of one diff.

## Map of the repo

- Audit the folder or package the user names, or the whole repo when they name nothing.
- Read `README.md`, `package.json`, the CI config in `.github/workflows/`, the entry points in `src/` and the tests.
- Trace each main flow end to end, reading fully every path that handles user input, money, auth, data writes or background jobs.
- In a big repo, go deep where a mistake costs the most, and list the parts you did not read under `Not checked:`.

## Audit-only checks

- Run `git grep -n '<name>'` across tests, fixtures, config and string references before calling any code unused.
- Flag the same rule applied differently in two places as a `Bug` finding.
- Flag an interface with one implementation, a factory with one product, or a pass-through wrapper as a `Shape` finding.
- Cap the report at 20 findings, and state how many smaller findings you left out.

## Output differences

- Open with `What this repo does:` in two or three sentences, followed by the load you assumed.
- Close with `Verdict:` in one line, then `Lean: -<N> lines, -<M> dependencies possible.` when lean findings exist.
- With no findings, write `What this repo does:`, then `Healthy. Nothing to fix.` and one line on what you checked.
- *Never edit code during a `/ponytail-audit` run, because the audit only reports.*
