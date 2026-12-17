---
name: improve-codebase-architecture
description: Scan a codebase for deepening opportunities, present them as a visual HTML report, then grill through whichever one you pick.
disable-model-invocation: true
---

# Codebase architecture improvement

This command surfaces architectural friction and proposes deepening opportunities: refactors that turn shallow modules into deep ones, for testability and AI-navigability.

## Vocabulary and inputs

- Call the Skill tool with `codebase-design` for the terms module, interface, depth, seam, adapter, leverage and locality.
- Use those terms exactly in every suggestion.
- Read `GLOSSARY.md` for the domain names that make good seams.
- Read `docs/adr/` for decisions this command must not re-litigate.

## Exploration

- Take the direction the user names, such as a module or a pain point, when they give one.
- Otherwise run `git log --oneline -50 --stat` and let the most-changed paths in `src/` pull your attention first.
- Start a subagent with a fresh context to walk the code and note friction.
- Note where one concept needs many small modules, where interfaces are nearly as big as implementations, and where tests cannot reach the behavior.
- Apply the deletion test to every suspected shallow module.

## HTML report

- Write the report to `${TMPDIR:-/tmp}/architecture-review-<timestamp>.html`, following [HTML-REPORT.md](HTML-REPORT.md).
- Open it with `open <path>` on macOS, and tell the user the absolute path.
- Give each candidate its files, problem, solution, benefits in locality and leverage, a before/after diagram, and a strength badge.
- End the report with a top recommendation and why.
- Mark a candidate that contradicts an ADR in `docs/adr/` with a warning callout, and list it only when the friction is real.
- Ask the user which candidate they want to explore.
- *Never propose interfaces in the report: that comes after the user picks a candidate.*

## Grilling the chosen candidate

- Call the Skill tool with `grilling` and then with `domain-modeling`, and walk the design tree with the user.
- Add a new module name to `GLOSSARY.md` as soon as it settles.
- Offer an ADR in `docs/adr/` when the user rejects a candidate for a reason a future review would need.
- Call the Skill tool with `codebase-design` and use `DESIGN-IT-TWICE.md` when the user wants alternative interfaces.
