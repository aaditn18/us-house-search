---
name: start-feature
description: Start the next feature. Re-anchors on the product vision, names the feature and how it serves the vision, then runs the alignment interview. Typed by the user as /start-feature <name>.
disable-model-invocation: true
argument-hint: "<feature name>"
---

# Feature kickoff

The hook has moved the workflow to phase `align`, and this is a fresh context: rebuild it from the repo, not from memory.

## Re-anchoring reads

1. Read `docs/VISION.md` and every file in `docs/vision/`, which describe the end state of the product.
2. Read `docs/ROADMAP.md` for what shipped, what is next, and why in that order.
3. Read `docs/FOLLOWUPS.md` and point out any row marked `next` or `bookmarked` that fits better than the requested feature.
4. Read `GLOSSARY.md` and the files in `docs/adr/` when they exist.
5. Run `git log --oneline -15` and `gh issue list --state open` to see recent work.

- When the user picks a follow-up instead, set its status in `docs/FOLLOWUPS.md` to `promoted` and add it to `docs/ROADMAP.md`.
- *Never edit `docs/VISION.md` or `docs/vision/`: they belong to the user.*

## Feature framing

Send one message of at most 15 lines with these six parts, then wait for the user to confirm:

| Part | Content |
|---|---|
| The feature | One sentence in `GLOSSARY.md` terms |
| How it serves the vision | The part of `docs/VISION.md` it moves toward and the `docs/ROADMAP.md` item it closes |
| What it builds on | Shipped features or ADRs in `docs/adr/` it depends on |
| What it is not | The nearest tempting scope it leaves out |
| Open questions | The questions the interview must settle |
| Follow-ups touched | Rows of `docs/FOLLOWUPS.md` this feature absorbs or makes easier |

- When the feature does not serve the vision, or another `docs/ROADMAP.md` item should come first, say so and recommend the alternative.

## Alignment interview

- After the user confirms the framing, call the Skill tool with `grill-with-docs` and continue until every branch of the design tree is settled.
- Tag every question `[Current feature]` or `[Follow-up]`, as rule 7 of `CLAUDE.md` requires.
- Write a branch the user parks as a follow-up into `docs/FOLLOWUPS.md`, and drop it from the interview.
- Finish by telling the user that the next gate is theirs: they type `approve design` to move on to `to-spec`.
- *Never start the spec before the user types `approve design`, because the hooks block it.*
