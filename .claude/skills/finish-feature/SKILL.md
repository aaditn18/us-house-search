---
name: finish-feature
description: Close out a feature once all of its PRs are merged. Records what shipped against the roadmap and hands over to a fresh context. Typed by the user as /finish-feature.
disable-model-invocation: true
---

# Finish a feature

The hook has already reset the workflow to idle and will block the next `/start-feature` until the user types `/clear`.

1. Check that the work really landed: every ticket of the spec is closed and its PR merged (`gh issue view <spec> --json ...`, `gh pr list --state merged`). If something is open, list it and stop.
2. Run `npm run check` on an up-to-date `main` and show the result.
3. Update `docs/ROADMAP.md`: move the feature to **Shipped** with its spec issue, one line on what it delivers toward the vision, and any `shortcut:` debt it left (call the Skill tool with `ponytail-debt`).
4. List the `docs/FOLLOWUPS.md` rows added during this feature and ask the user which, if any, is `next`. Recommend one,
   tagged **[Follow-up]**, with how it serves the vision.
5. Every third feature, suggest `/ponytail-audit` and `/improve-codebase-architecture`.
6. Commit the roadmap and follow-ups update on a `docs/` branch and open a PR for it.

End with exactly this line, so the user knows what to do:

> Feature closed. Type `/clear`, then `/start-feature <next>` for a clean context.
