---
name: pr
description: "Use when writing a PR body."
metadata:
  credits:
    skill: show-me
    author: Dex Horthy
    organisation: Humanlayer
    url: "https://github.com/humanlayer/skills/blob/main/plugins/show-me/skills/show-me/SKILL.md"
---

# Pull request body

Fill `.github/pull_request_template.md` with the sections below, using `GLOSSARY.md` terms and no preamble.

```markdown
## Summary
<one visual from the menu below, plus a sentence or two>

## Evidence
- Before: <failing test run, output or screenshot>
  After: <passing test run, output or screenshot>

## Merge Danger
Door: <one-way or two-way>
Blast Radius: <one word>
<optional: what could break>
```

## Summary visuals

- Pick the smallest visual from the table below that makes the key point under `## Summary`.
- Cut every call, file or state from the visual that the reader of `git diff` does not need.
- Use one visual, or at most a few, from this menu:

| Point to make | Visual |
|---|---|
| Logic or an algorithm | Pseudocode in a `text` block |
| Runtime control flow | An indented call tree |
| Widget structure | A component tree with the state and module boundaries that matter |
| File responsibilities | A shallow file tree with one comment per entry |
| Interaction between parts | A Mermaid `sequenceDiagram` |
| What changed in an existing shape | A `diff` block over one of the shapes above |
| A mostly new block | The whole block, in its language |

```diff
 searchHomes
   parseCriteria
+  expandCommuteBudget
   queryListings
-  rankByPrice
+  rankByFit
```

## Evidence

- Show a `Before:` and an `After:` line for every claim the PR makes.
- Attach a screenshot of the widget for every visual change to `src/`.
- Otherwise show the test that failed before and passes now, with its `npx vitest run` output.

## Merge danger

- Write `Door: two-way` when `git revert` undoes the change cleanly.
- Write `Door: one-way` when the change destroys data or locks in a decision.
- Name the blast radius in one word, such as `widget`, `search`, `schema` or `none`, after weighing every consumer it could break.
