# Deepening a cluster of modules

This file uses the terms module, interface, seam and adapter from `SKILL.md`.

## Dependency categories

Classify each `import` of a deepening candidate into a category below, because the category decides how the deepened module gets tested.

| Category | Examples | Test approach |
|---|---|---|
| In-process | Pure computation, in-memory state | Merged modules, tested at the new interface |
| Local-substitutable | `PGLite` for Postgres, an in-memory filesystem | The stand-in running inside `vitest` |
| Remote but owned | Our own services across the network | A port with an in-memory test adapter and an HTTP production adapter |
| True external | A listings provider, a maps API | A port whose test adapter is a fake |

## Seam discipline

- Add a port in `src/` only when at least two adapters justify it, typically production and test.
- Keep a deep module's internal seams out of its `export` list, even when its own tests use them.

## Test strategy

- Delete the old `*.test.ts` files of the shallow modules once tests exist at the deepened interface.
- Write the new `vitest` tests at the deepened module's interface, asserting on observable outcomes.
- Rewrite any `*.test.ts` that must change with the implementation, because it reaches past the interface.
