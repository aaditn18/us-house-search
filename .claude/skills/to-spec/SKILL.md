---
name: to-spec
description: "Turn the current conversation into a spec and publish it to the project issue tracker: no interview, just synthesis of what you've already discussed."
disable-model-invocation: true
---

# Spec synthesis

This skill turns the settled design conversation into one spec issue.
The tracker is GitHub Issues on this repo, used as `docs/agents/issue-tracker.md` describes.

## Spec steps

1. Read the code in `src/` that the feature touches, using `GLOSSARY.md` terms and respecting the records in `docs/adr/`.
2. Sketch the seams where the feature will be tested, preferring existing seams and the highest seam available.
3. Ask the user to confirm those seams before writing the spec.
4. Fill in the template below, and save it to a temporary file such as `/tmp/spec.md`.
5. Publish it with `gh issue create --title "<title>" --body-file /tmp/spec.md --label ready-for-agent`.

- *Never interview the user again in this skill: synthesize what the conversation already settled.*
- *Never put file paths or code snippets in the spec, because they go stale fast.*
- Inline a prototype snippet only when it states a decision more precisely than prose, such as a state machine or a type shape.

## Spec template

```markdown
## Problem Statement
The problem the user faces, from the user's point of view.

## How This Serves The Vision
One paragraph: the part of docs/VISION.md this delivers, the docs/ROADMAP.md item it closes, and what it leaves for later.

## Solution
The solution, from the user's point of view.

## User Stories
A long numbered list covering every aspect of the feature, each in the form:
1. As a <actor>, I want <feature>, so that <benefit>

## Implementation Decisions
The modules built or changed, their interfaces, architectural decisions, schema changes, API contracts and key interactions.

## Testing Decisions
What makes a good test here (external behavior only), which modules get tested, and similar tests already in the repo.

## Out of Scope
What this spec leaves out. Every item parked during the interview also gets a row in docs/FOLLOWUPS.md.

## Plan Changes
Empty at publish time. Each [Current feature] decision made after approval adds a dated line here, and the affected tickets are edited to match.

## Further Notes
Anything else a builder needs.
```
