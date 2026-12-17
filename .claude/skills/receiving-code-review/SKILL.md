---
name: receiving-code-review
description: Use when receiving code review feedback, before implementing suggestions, especially if feedback seems unclear or technically questionable - requires technical rigor and verification, not performative agreement or blind implementation
---

# Receiving code review

Treat every review item as a claim to verify against the code in `src/` before acting on it.

## Response steps

| Step | Action |
|---|---|
| 1 | Read every item in the review before acting on any item |
| 2 | Restate each item's technical requirement in your own words |
| 3 | Check each item against the code in `src/` and its tests |
| 4 | Decide whether the item is right for this codebase |
| 5 | Reply with a technical acknowledgement or a reasoned pushback |
| 6 | Implement accepted items one at a time, with `npm run check` after each |

## Unclear items

- Ask about every unclear item before implementing any item, because items in one review are often related.
- Phrase the question as "I understand items 1, 2, 3 and 6; I need clarification on 4 and 5."

## Source of the feedback

- Implement a review item from the user once you can restate its requirement.
- Ask the user about scope whenever their review item could touch more than one module in `src/`.
- Check every item from `spec-reviewer`, `quality-reviewer` or an outside reviewer against the code before acting.
- Test whether an outside suggestion breaks working behavior with `npm run check` before accepting it.
- Reply "I can't verify this without X" for an item you cannot check, followed by a question on how to proceed.
- Stop and ask the user when a suggestion conflicts with an ADR in `docs/adr/` or a decision in the spec issue.

## YAGNI check

- Run `git grep -n '<name>'` whenever a reviewer asks to build a feature "properly".
- Propose deleting the code instead whenever `git grep` finds no caller.

## Implementation order

1. Clarify every unclear item first.
2. Fix blocking items: breakage and security.
3. Fix simple items: typos and imports.
4. Fix complex items: refactors and logic.
5. Run `npm run check` after each fix, and once more at the end.

## Pushback

- Push back on a suggestion that breaks behavior, lacks context, adds an unused feature, or is wrong for this TypeScript stack.
- Support each pushback with a test name, a `file:line` reference or a specific question.
- Bring the user in whenever the disagreement touches an ADR in `docs/adr/`.
- Correct your own wrong pushback in one line, such as "You were right: `rank.ts` does sort twice. Fixing now."

## Acknowledging correct feedback

- Reply with the fix itself, such as "Fixed: the rank now ties on distance in `src/search/rank.ts`."
- *Never reply with performative agreement such as "You're absolutely right!" or "Great point!".*
- *Never thank the reviewer: the fix shows the feedback landed.*

## GitHub threads

- Reply to an inline review comment in its own thread with `gh api repos/{owner}/{repo}/pulls/{pr}/comments/{id}/replies`.
