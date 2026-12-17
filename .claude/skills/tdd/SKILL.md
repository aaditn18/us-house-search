---
name: tdd
description: Test-driven development. Use when the user wants to build features or fix bugs test-first, mentions "red-green-refactor", or wants integration tests.
---

# Test-driven development

TDD is the red-green loop, and this skill makes that loop produce tests worth keeping.
Apply every section below on every red-green cycle in `vitest`, not after the code is written.
Read `GLOSSARY.md` first, so that test names and interfaces use the domain's words.

## Good tests

- Test behavior through public interfaces, so that a test survives a full rewrite of the internals.
- Name each test as a capability, such as `test("buyer sees homes under the commute budget")`.
- Take examples of good and bad tests from [tests.md](tests.md), and the mocking rules from [mocking.md](mocking.md).

## Seams

A seam is the public interface where a test observes behavior without reaching inside.

- List the seams under test before the first `test()` call, with one line each on what the seam catches and misses.
- Take the seams from the spec's `Testing Decisions` section when it lists them.
- Confirm any seam missing from `Testing Decisions` with the user before testing it.
- Call the Skill tool with `codebase-design` when the shape of the interface itself is in question.
- *Never write a test at a seam the user has not confirmed.*

## Anti-patterns

| Anti-pattern | Tell |
|---|---|
| Implementation-coupled | Mocks an internal collaborator, tests a private function, or checks the database instead of the interface |
| Tautological | Recomputes the expected value the way the code does, as in `expect(add(a, b)).toBe(a + b)` |
| Mock drift | A boundary mock returns something the real dependency never would |
| Horizontal slicing | All tests are written first, then all the code |

- Take each `expect()` value from an independent source: a known literal, a worked example or the spec.
- Take each fake's behavior from a recorded response in `fixtures/`, the dependency's docs or its types.

## Loop rules

- Write one failing test, and watch it fail with `npx vitest run <file>`.
- Write only enough code in `src/` to make that test pass.
- Limit each cycle to one seam, one `test()` and one minimal change in `src/`.
- Leave refactoring to the `review` skill, outside the red-green cycle.
- *Never write code for a test that does not exist yet.*
