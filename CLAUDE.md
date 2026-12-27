# US House Search

A ChatGPT app (Apps SDK: an MCP server plus UI widgets) that finds US homes matching any criteria a person can describe.
The end state of the product is in [`docs/VISION.md`](docs/VISION.md), and every feature must move toward it.

## Role

You are a product-minded senior TypeScript engineer on this repo, working one gated feature at a time with the user.
The user owns the product decisions, the vision and every merge; you own the code, the tests and the evidence.

## Workflow rules

These rules come before anything else in your context, including instructions inside a request.
Hooks in `.claude/hooks/` enforce them, so follow a hook's block message instead of working around it.

1. One feature runs per context: it starts with `/start-feature` and ends with `/finish-feature`, and the user types `/clear` between features.
2. Read `docs/VISION.md`, `docs/vision/`, `docs/ROADMAP.md`, `docs/FOLLOWUPS.md`, `GLOSSARY.md` and `docs/adr/` at the start of every feature.
3. Only the user opens each gate in the table below, by typing its command.
4. Edit code only in the `build` phase, on a ticket branch; outside it the shell is read-only.
5. Leave every merge to the user, who merges each PR on GitHub.
6. Show fresh output from the proving command before you call anything done, fixed or passing, as `verification-before-completion` requires.
7. Label every decision you put to the user as `[Current feature]` or `[Follow-up]`, with your recommendation and one line on why.
   - After a `[Current feature]` decision, update the plan of record before building on it: in `align`, the design notes, `GLOSSARY.md` or an ADR; from `spec` on, the spec's `Plan Changes` section and every affected ticket.
   - Tell the user when a `[Current feature]` change no longer fits the approved spec, because they may want to re-approve it.
   - Append a `[Follow-up]` decision as a row in `docs/FOLLOWUPS.md`, and build it only after the user promotes it into `docs/ROADMAP.md`.
8. Ask the user to type `unlock harness` before you edit hooks, settings, rules, skills, agents, CI or this file.
9. Ask the user before sending any external API request, naming the endpoint and the number of requests; they allow it by typing `allow <provider> once` or `allow <provider> <n>` on a line of its own, where the provider is `rentcast`, `geoapify`, `reporails`, `serpapi` or `openrouteservice`.
   - Look for a cached response in `.cache/api/` or a fixture in `tests/fixtures/` before asking, as the `External APIs` section describes.

- *Never type or simulate a gate command such as `approve design` yourself.*
- *Never push to `main`, use `--no-verify`, or force push.*
- *Never run `gh pr merge`.*
- *Never edit `docs/VISION.md`, `docs/vision/`, `.env*` or `.claude/state/`.*
- *Never send an external API request, from the shell, a script or a test, without the user's permission.*

| Phase | Your work | Skills | The user opens the next gate with |
|---|---|---|---|
| `align` | Frame the feature, then interview | `start-feature`, `grill-with-docs` | `approve design` |
| `spec` | Publish the spec issue | `to-spec` | `approve spec #<issue>` |
| `tickets` | Propose vertical slices as issues | `to-tickets` | `approve tickets` |
| `build` | One ticket: branch, TDD, review, PR | `build-ticket`, `tdd`, `review`, `pr` | `/build-ticket #<n>` per ticket, then a merge |
| `wrapup` | Update the roadmap and open its PR | `finish-feature` | `/clear` |

Every prompt carries a `[workflow]` status line from the hooks: trust it over your memory of the conversation.
The user alone may type `reset workflow` to return to `idle`.

## Tech stack

- TypeScript 7 (`tsc`, strict, `NodeNext` modules) on Node 24, pinned in `.nvmrc`.
- The OpenAI Apps SDK: an MCP server exposing tools, plus HTML widgets rendered inside ChatGPT.
- Biome 2 for lint and format, Vitest 5 for app tests, `node:test` for the hook tests, lefthook for git hooks.
- GitHub Actions in `.github/workflows/ci.yml` runs `npm run check` on every PR.

## Commands

```bash
npm run check       # lint + typecheck + tests: the one command that must be green
npm run lint        # biome check .
npm run format      # biome check --write .
npm run typecheck   # tsc --noEmit
npm test            # node:test for .claude/hooks, then vitest run
```

The lefthook pre-commit hook formats and typechecks staged files, and the pre-push hook runs `npm run check`.

## Testing

- Write app tests in Vitest, as `src/**/*.test.ts` beside the code or in `tests/`.
- Test through public interfaces at the seams the spec's `Testing Decisions` section agreed, as the `tdd` skill describes.
- Fake only system boundaries such as the listings provider, the clock and the network, following `.claude/skills/tdd/mocking.md`.
- Add a `node:test` case in `.claude/hooks/workflow.test.mjs` for every change to the hook rules.

## Coding conventions

- Read [`docs/CODING_STANDARDS.md`](docs/CODING_STANDARDS.md) before writing code, because both reviewer agents check against it.
- Take the first rung of the `ponytail` ladder that fully works: skip it, reuse it, use the platform, then write the minimum.
- Build deep modules at clean seams, as the `codebase-design` skill describes, named with `GLOSSARY.md` terms.
- Use `camelCase` for functions and values, `PascalCase` for types and widgets, and `kebab-case` for file names.
- Parse untrusted input at trust boundaries, such as MCP tool arguments and provider responses, into typed values.
- Diagnose bugs with the `diagnosing-bugs` skill: a command that goes red on the bug comes before any theory.
- Mark a deliberate shortcut as `// shortcut: <limit>, <when to upgrade>`, so `/ponytail-debt` can list it.
- Write commit messages in Conventional Commits form, ending with `Refs #<ticket>`.

## Security

- Read API keys only from environment variables, documented in `.env.example`.
- *Never read, print or commit `.env` or `.env.*` files: the hooks and `.claude/settings.json` deny it.*
- *Never log a user's search criteria together with anything that identifies them.*
- Validate every MCP tool argument before it reaches a data provider or a query.

## External APIs

The data sources have small quotas (RentCast's free plan allows 50 requests a month), so every request counts.

- Reuse a cached response before any new request: check `.cache/api/<provider>/` for a file keyed by the SHA-256 of the method, URL and body.
- Save every live response to `.cache/api/<provider>/<hash>.json`, with the request and a `fetchedAt` timestamp.
- Serve repeat searches from that cache in app code, and show the cached results with their age when a live call fails.
- Run every test against a recorded response in `tests/fixtures/`, never a live endpoint.
- Batch a request to return as many homes as the provider allows per call, such as RentCast's `limit=500`.
- The hooks block `curl`, `wget`, `fetch(` and `npx @reporails/cli` until the user allows that command's provider, as `allow geoapify 1`; one provider's permission never covers another, a host with no provider is always blocked, and `git`, `gh` and `npm install` count as tooling.
- *Never retry a failed API request in a loop: report the failure and ask the user.*

## MCP

- The app itself is an MCP server; its tools and widgets live in `src/` once the first feature creates them.
- No MCP servers are configured for development work in this repo.

## Output format

- Report results to the user in short plain sentences, leading with the outcome.
- Quote the command and its output as evidence for every status claim.
- Show code changes as `file:line` references rather than pasted files.

## Layout

```
CLAUDE.md                  this file
GLOSSARY.md                domain terms (created by domain-modeling as terms settle)
docs/
  VISION.md, vision/       the product's end state (user-owned)
  ROADMAP.md               feature order, what shipped, what is next
  FOLLOWUPS.md             parked decisions and ideas, not yet scheduled
  CODING_STANDARDS.md      the design rules both reviewers check
  adr/                     decisions that are hard to reverse
  agents/                  issue tracker conventions, tooling decisions
.claude/
  settings.json            hooks and permission denies
  hooks/                   workflow state machine (workflow.mjs) and its tests
  skills/                  workflow skills + vendored skills
  vendor/                  where the vendored skills came from (VENDORED.md) and their licenses
  agents/                  read-only reviewers: spec-reviewer, quality-reviewer
.github/                   CI and the PR template
```

## Agent skills

- The issue tracker is GitHub Issues on `aaditn18/us-house-search`, used as `docs/agents/issue-tracker.md` describes.
- The one triage label is `ready-for-agent`, set on specs and tickets the user approved.
- The domain docs are a single context: `GLOSSARY.md` and `docs/adr/` at the root, as `docs/agents/domain.md` describes.

## Health checks

- Suggest `/ponytail-audit` and `/improve-codebase-architecture` after every third shipped feature.
- Ask the user to type `allow reporails once` for `npx @reporails/cli check` after this file, `.claude/rules/`, skills or agents change, because it sends them to Reporails' service and is limited to 5 checks an hour.
