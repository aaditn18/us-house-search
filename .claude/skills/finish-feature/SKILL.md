---
name: finish-feature
description: Close out a feature once all of its PRs are merged. Records what shipped against the roadmap and hands over to a fresh context. Typed by the user as /finish-feature.
disable-model-invocation: true
---

# Feature close-out

The hook has moved the workflow to `wrapup`, and it blocks the next `/start-feature` until the user types `/clear`.

## Close-out steps

1. Confirm that every ticket of the spec is closed with `gh issue list --state open --label ready-for-agent`.
2. Confirm that every ticket PR is merged with `gh pr list --state merged --limit 20`.
3. List any open ticket or PR to the user and stop, when step 1 or step 2 finds one.
4. Run `npm run check` on an up-to-date `main`, then show its output.
5. Move the feature to the `Shipped` table of `docs/ROADMAP.md` with its spec issue number.
6. Add one line to that `Shipped` row on what the feature delivers toward `docs/VISION.md`.
7. Call the Skill tool with `ponytail-debt`, then add the `shortcut:` debt it lists to the same row.
8. List the `docs/FOLLOWUPS.md` rows added during this feature.
9. Recommend one of those rows as `next`, tagged `[Follow-up]`, with how it serves the vision.
10. Suggest `/ponytail-audit` and `/improve-codebase-architecture` when this is every third shipped feature.
11. Commit the `docs/ROADMAP.md` and `docs/FOLLOWUPS.md` changes on a `docs/<feature>` branch.
12. Open a PR for that branch with `gh pr create`.

## Closing line

End with exactly this line, so the user knows the next step:

> Feature closed. Type `/clear`, then `/start-feature <next>` for a clean context.
