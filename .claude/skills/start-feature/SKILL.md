---
name: start-feature
description: Start the next feature. Re-anchors on the product vision, names the feature and how it serves the vision, then runs the alignment interview. Typed by the user as /start-feature <name>.
disable-model-invocation: true
argument-hint: "<feature name>"
---

# Start a feature

The hook has moved the workflow to phase `align`. You are in a fresh context, so rebuild it from the repo, not from memory.

## 1. Re-anchor (read, don't skim)

1. `docs/VISION.md` and everything in `docs/vision/`. This is the end state of the product. It belongs to the user: never edit it.
2. `docs/ROADMAP.md`: what is done, what is next, and why in that order.
   `docs/FOLLOWUPS.md`: parked items. If one marked `next` or `bookmarked` fits better than the requested feature,
   say so. If the user picks a follow-up, set its status to `promoted` and add it to the roadmap.
3. `GLOSSARY.md` and `docs/adr/` if they exist.
4. `git log --oneline -15` and open issues (`gh issue list --state open`).

## 2. Frame the feature (one message, then wait)

Write, in under 15 lines:

- **The feature**: one sentence, in glossary terms.
- **How it serves the vision**: which part of `docs/VISION.md` it moves toward, and which roadmap item it closes.
- **What it builds on**: shipped features or ADRs it depends on.
- **What it is not**: the nearest tempting scope it leaves out.
- **Open questions**: the ones the interview must settle.
- **Follow-ups touched**: any `docs/FOLLOWUPS.md` rows this feature absorbs or makes easier.

If the feature does not serve the vision, or a roadmap item should come first, say so plainly and recommend the alternative. Ask the user to confirm the framing.

## 3. Align

Once the user confirms the framing, call the Skill tool with `grill-with-docs`. Keep going until every branch of the design tree is settled.

Tag every question **[Current feature]** or **[Follow-up]** (CLAUDE.md rule 7). A branch of the design tree that the
user parks as a follow-up leaves the tree: write it to `docs/FOLLOWUPS.md` and stop asking about it.

Then tell the user the gate is theirs: type `approve design` to move on to the spec. Do not start the spec before that: the hooks will block it.
