# Vendored skills

Copied into the repo so every clone gets the same workflow. All three sources are MIT; licenses are in `licenses/`.

On 2026-12-17 every vendored skill was rewritten in this repo's instruction style, to score 9+ on `npx @reporails/cli check`:
one instruction per sentence, a named command or file in each instruction, prohibitions in italics, no bold, noun headings,
and examples moved to this product's domain. The guidance itself was kept. To pull upstream changes, diff the pinned
commit against the next one and port the changed guidance by hand.

| Skill | Source | Commit | Local changes beyond the restyle |
|---|---|---|---|
| ponytail, ponytail-review, ponytail-audit, ponytail-debt | DietrichGebert/ponytail `skills/` | c018488 | ponytail-audit points to ponytail-review for the shared rubric instead of repeating it |
| grilling, grill-me | mattpocock/skills `skills/productivity/` | 61703f8 | none |
| grill-with-docs, domain-modeling, codebase-design, diagnosing-bugs, improve-codebase-architecture, prototype | mattpocock/skills `skills/engineering/` | 61703f8 | the HTML report skeleton moved to `improve-codebase-architecture/scaffold.html` |
| pr | mattpocock/skills `skills/engineering/` | 61703f8 | the visual menu, from Dex Horthy's `show-me` skill (humanlayer/skills), became a table; `CREDITS.md` folded into the skill's `metadata.credits` and this file |
| to-spec | mattpocock/skills `skills/engineering/` | 61703f8 | GitHub-only tracker; adds "How This Serves The Vision" and "Plan Changes" sections; out-of-scope items also go to `docs/FOLLOWUPS.md` |
| to-tickets | mattpocock/skills `skills/engineering/` | 61703f8 | GitHub-only tracker (local-file tickets dropped) |
| tdd | mattpocock/skills `skills/engineering/` | 61703f8 | refactoring points to our `review` skill |
| verification-before-completion, receiving-code-review | obra/superpowers `skills/` | 522986d | none |

Written for this repo: `start-feature`, `build-ticket`, `review`, `finish-feature`, and the subagents in
`.claude/agents/`. Why each source skill was kept or dropped: `docs/agents/tooling-decisions.md`.
