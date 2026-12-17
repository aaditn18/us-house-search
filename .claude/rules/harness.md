---
paths:
  - ".claude/**"
---

# Changing the harness

- Edits here need the user to type `unlock harness` first; the hooks block them otherwise.
- `workflow.mjs` stays pure (no I/O); `run.mjs` does all reading and writing. Every rule change gets a test in
  `workflow.test.mjs`, written with `node:test` so it runs without `npm install`.
- Vendored skills change only as listed in `.claude/vendor/VENDORED.md`.
- After changing instruction files, ask the user to run `npx @reporails/cli check`.
