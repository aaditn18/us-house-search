# Coding standards

Both reviewers (`.claude/agents/`) check every change against this file. A written rule here overrides a generic
smell. Keep it short: a rule nobody can check does not belong here.

## 1. Smallest complete change

From the `ponytail` skill. Before writing code, take the first rung that fully works:

1. Does it need to exist? Name what you skipped in one line.
2. Is it already in this repo? Reuse it the way the surrounding code does.
3. Does the standard library or the platform do it?
4. Does an installed dependency do it? Never add a dependency for a few lines.
5. Can it be one line a reader gets at a glance?
6. Otherwise, the minimum code that works.

Never cut: validation at trust boundaries, error handling that prevents data loss, security, accessibility.
A known shortcut is a comment: `// shortcut: <the limit>, <when to upgrade>`.

## 2. Design: deep modules at clean seams

From the `codebase-design` skill.

- A module hides a lot of behaviour behind a small interface. If deleting a module would only move its code into its
  callers, it should not exist.
- A seam (an interface with swappable adapters) exists only where two adapters really exist: for example the listing
  data provider (RentCast in production, a recorded fake in tests). One adapter is a hypothetical seam: don't build it.
- Accept dependencies, don't create them. Return results, don't hide side effects.
- Composition over inheritance. No class hierarchy deeper than one level; prefer plain functions and data where there
  is no state to guard.
- Split by responsibility, not by technical layer. Files that change together live together.

## 3. Types and data

- TypeScript strict. No `any`, no non-null `!` without a comment saying why it is safe.
- Parse, don't validate: every input that crosses a trust boundary (ChatGPT tool arguments, provider API responses,
  environment variables) is parsed once with a schema at the edge. Inside, types are trusted.
- A domain concept gets its own type, not a bare string or number (price in cents, square feet, a listing id).
- Names come from `GLOSSARY.md`. A new concept is a signal to update the glossary, not to invent a synonym.

## 4. Errors

- Fail loudly at the edge, with a message a user or the model can act on. Never swallow an error.
- Expected failures (no results, provider rate limit) are values in the return type, not exceptions.
- Never log secrets or personal data.

## 5. Tests

From the `tdd` skill.

- Test behaviour through public interfaces, at the seams the spec agreed. A test that breaks on a refactor that keeps
  behaviour is a bad test.
- Expected values come from an independent source: a literal, a worked example, the spec. Never recompute them the way
  the code does.
- Fakes for external services are built from recorded real responses or the provider's docs, never invented.
- New logic with a branch, a loop, a parser, money or security ships with at least one test that fails when it breaks.

## 6. Style

Biome and TypeScript enforce formatting and most style. Reviewers skip anything the tools already catch.
Comments explain why, in one line, only where the code cannot.

## 7. Commits and PRs

- One ticket per branch: `feat/<ticket>-<slug>`, `fix/<ticket>-<slug>`, `docs/<slug>`.
- Conventional Commits (`feat:`, `fix:`, `test:`, `refactor:`, `docs:`, `chore:`), with `Refs #<ticket>`.
- PR bodies follow the `pr` skill and `.github/pull_request_template.md`.
