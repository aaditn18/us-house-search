# Agentic dev setup: tooling decisions

Status: **approved 2026-12-17**, with the amendments below. This is the research and the reasoning behind
`CLAUDE.md` and `.claude/`.

## Amendments after review

- **Clear the context between features.** `/finish-feature` moves the workflow to `wrapup`, and the hooks refuse the
  next `/start-feature` until the user types `/clear` (or opens a new session).
- **Re-anchor on the vision.** Every feature starts by reading `docs/VISION.md`, `docs/vision/` and
  `docs/ROADMAP.md`, and stating how the feature serves the vision. Specs carry a "How This Serves The Vision" section,
  and the spec reviewer checks vision fit.
- **Enforced whatever is in the context.** A workflow state machine (`.claude/hooks/workflow.mjs`) is moved only by
  prompts the user types. Hooks inject its status at session start, after `/clear` and compaction, and on every prompt,
  and block tool calls the current phase does not allow. The agent cannot write the state file or edit the harness.
- **Decisions:** TypeScript end to end; skills vendored into `.claude/skills/`; GitHub Issues as the tracker.
- **Toolchain notes:** Node 24 is required (Vitest, Vite and the current toolchain no longer support Node 21). Vitest
  is added with the first app code; the harness tests use `node:test` so they run on a fresh clone with no install.
  Biome skips Markdown so it never rewrites skill frontmatter.

## 1. The short version

One feature at a time, with four gates where you approve before work moves on:

```
grill  ->  spec  ->  tickets  ->  per ticket: build (TDD) -> review -> PR
  ^gate 1   ^gate 2   ^gate 3                                      ^gate 4 (you merge)
```

- **Alignment and design** come from mattpocock/skills (grilling, glossary, ADRs, spec, tickets, TDD, two-axis review).
- **Lean code** comes from ponytail (the "smallest complete change" ladder, the review rubric, the shortcut-debt ledger).
- **Proof before claims** comes from superpowers (verification-before-completion), enforced by hooks.
- **Instruction quality** comes from reporails, run by hand when CLAUDE.md or `.claude/` changes.
- **Hooks, CI and git hooks do the enforcing.** Markdown only advises.

## 2. What each repo actually offers, and what we keep

I read the skill files themselves, not just the READMEs.

### ponytail (MIT, pinned at c018488)

| Piece                                 | What it really does                                                                                                                                                                                                                                                                                                                                     | Keep?                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `ponytail` (always-on)                | Before coding, read the code the change touches. Then take the first rung that works: does it need to exist, already in repo, stdlib/platform, installed dep, one line, minimum code. Never cuts validation, security, error handling or accessibility. Risky logic leaves one small test. Shortcuts are marked `shortcut: <limit>, <when to upgrade>`. | **Yes**, as a rule in our coding standards, at level `full` |
| `ponytail-review`                     | Reviews a diff "like the dev who gets paged": reads callers, not just the diff. Order: correct, safe, holds under load, tested, fast, lean. Every finding needs a concrete failing case.                                                                                                                                                                | **Yes**, as the rubric of our read-only quality reviewer    |
| `ponytail-audit`                      | The same checks on the whole repo, ranked.                                                                                                                                                                                                                                                                                                              | **Yes**, run after every few features                       |
| `ponytail-debt`                       | Greps `shortcut:` comments into a ledger, flags ones with no upgrade trigger.                                                                                                                                                                                                                                                                           | **Yes**, cheap and it shows judgment in the take-home       |
| `ponytail-task-to-pr`                 | Task to reviewed PR on its own, up to 10 review rounds.                                                                                                                                                                                                                                                                                                 | **No**: it overlaps our gated flow                          |
| The "band" status line and cost board | Cost/token display and a local dashboard.                                                                                                                                                                                                                                                                                                               | **No**: nice, but not needed                                |

### mattpocock/skills (MIT, pinned at 61703f8)

| Piece                                                | What it really does                                                                                                                                                                                                            | Keep?                                               |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `grill-with-docs` (= `grilling` + `domain-modeling`) | Interviews you in rounds over a design tree, one recommended answer per question. Writes `GLOSSARY.md` and ADRs as terms and decisions settle. ADRs only when a decision is hard to reverse, surprising, and a real trade-off. | **Yes**: gate 1 for every feature                   |
| `to-spec`                                            | Turns the conversation into a spec issue: user stories, implementation decisions, **test seams agreed with you**, out of scope.                                                                                                | **Yes**: gate 2                                     |
| `to-tickets`                                         | Splits the spec into vertical "tracer bullet" tickets with blocking edges and acceptance criteria, then asks you to approve the breakdown.                                                                                     | **Yes**: gate 3                                     |
| `implement`                                          | Builds one ticket with `tdd` at the agreed seams, typechecks often, commits, then runs `code-review`.                                                                                                                          | **Yes**: the build step                             |
| `tdd`                                                | Red then green, one slice at a time, tests only at agreed seams, through public interfaces. Calls out tautological tests and mock drift.                                                                                       | **Yes**: our TDD rule                               |
| `codebase-design`                                    | Vocabulary for deep modules: small interface, lots behind it, seams that exist only when two adapters exist.                                                                                                                   | **Yes**: our design/OOP reference                   |
| `code-review`                                        | Two reviews in parallel: **Standards** (our documented standards plus a Fowler smell list) and **Spec** (missing behavior, scope creep, wrong behavior).                                                                       | **Yes**: merged with ponytail-review, see section 4 |
| `diagnosing-bugs`                                    | Build a fast loop that goes red on the bug first, then minimise, hypothesise, fix, regression test.                                                                                                                            | **Yes**: for any bug                                |
| `pr`                                                 | PR body shape: smallest visual of the change, before/after evidence, one-way vs two-way door and blast radius.                                                                                                                 | **Yes**                                             |
| `improve-codebase-architecture`                      | Surveys for "deepening" opportunities.                                                                                                                                                                                         | **Yes**, occasionally                               |
| `git-guardrails-claude-code`                         | A PreToolUse hook script that blocks push, `reset --hard`, `clean -f`, `branch -D`, `checkout .`.                                                                                                                              | **Yes**, adapted                                    |
| `implement-spec`                                     | Implements a whole spec with parallel subagents in worktrees.                                                                                                                                                                  | **No**: skips your per-ticket approval              |
| `setup-pre-commit`                                   | **Removed upstream** (it committed unrelated work).                                                                                                                                                                            | **No**: we wire pre-commit ourselves                |
| `triage`, `wayfinder`, writing skills                | Issue triage, multi-session planning, prose.                                                                                                                                                                                   | **No**: overkill for a take-home                    |

### obra/superpowers (MIT, pinned at 522986d)

| Piece                                   | What it really does                                                                            | Keep?                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `using-superpowers` + SessionStart hook | Injects "if there's a 1% chance a skill applies, you MUST use it" into every session.          | **No**: burns context and fights the two other packs                  |
| `brainstorming`, `writing-plans`        | Design doc, then a very detailed step plan.                                                    | **No**: grilling + to-spec + to-tickets cover this with less ceremony |
| `subagent-driven-development`           | Fresh subagent per task, and "do not pause to check in with your human partner between tasks". | **No**: directly contradicts your approval gates                      |
| `test-driven-development`               | Strict "delete any code written before its test".                                              | **No**: mattpocock's `tdd` covers this with agreed seams, less dogma  |
| `verification-before-completion`        | No claim of done/fixed/passing without fresh command output in the same message.               | **Yes**: as a rule, and enforced by the Stop hook                     |
| `systematic-debugging`                  | Root cause before fixes.                                                                       | **No**: same job as `diagnosing-bugs`                                 |
| `receiving-code-review`                 | Don't blindly agree with review findings; verify, push back with reasons.                      | **Yes**: one paragraph folded into our review rule                    |

### reporails/cli (BUSL 1.1, v0.6.11)

A linter for CLAUDE.md, `.claude/rules`, skills, agents and hooks: vague or buried directives,
oversized files, the same rule repeated across files, broken imports, bad hook config.

Two things to know before we use it:

- `ails check` **sends the instruction files to Reporails' analysis service** (anonymous works, 5 checks an hour) and downloads a ~275 MB model on first run. Our instruction files hold no secrets, but it is a third party.
- It runs with `npx @reporails/cli check`, so no global install is needed.

Plan: run it by hand after the setup is built and whenever instruction files change. Not in CI (it would want an API key).

## 3. The feature workflow

| Step               | Skill                                                                 | What you get                                                                  | Gate                                 |
| ------------------ | --------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------ |
| 0. Once per repo   | our `setup`                                                           | `GLOSSARY.md`, `docs/adr/`, GitHub Issues as the tracker                      |                                      |
| 1. Align           | `/grill-with-docs`                                                    | Every open decision asked with a recommendation; glossary and ADRs updated    | **You confirm shared understanding** |
| 2. Spec            | `/to-spec`                                                            | A GitHub issue: user stories, decisions, test seams, out of scope             | **You approve the spec**             |
| 3. Slice           | `/to-tickets`                                                         | Sub-issues, one vertical slice each, with acceptance criteria                 | **You approve the breakdown**        |
| 4. Build           | `/implement <ticket>`                                                 | Branch `feat/<ticket>`, TDD at the agreed seams, ponytail ladder active       | Hooks block until checks pass        |
| 5. Review          | `/review`                                                             | Two read-only reviewers: spec and quality. Must-fix items fixed before the PR |                                      |
| 6. Ship            | `pr` skill                                                            | A PR that closes the ticket, CI green                                         | **You merge**                        |
| Every few features | `/ponytail-audit`, `/ponytail-debt`, `/improve-codebase-architecture` | Ranked health report                                                          | You pick what to fix                 |

Claude never merges, never pushes to `main`, and works one ticket at a time.

## 4. What enforces it

| Mechanism                              | What it does here                                                                                                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PreToolUse hook (Bash)**             | Blocks destructive git (from mattpocock's guardrails), any push to `main`, and `gh pr create` / `git push` unless lint, typecheck and tests pass                                        |
| **PreToolUse hook (Read/Edit)**        | Blocks reading or editing `.env*` and other secret files                                                                                                                                |
| **PostToolUse hook (Edit/Write)**      | Formats and lints the file just changed                                                                                                                                                 |
| **Stop hook**                          | Runs typecheck and the fast tests. If they fail, Claude can't end the turn claiming done (verification-before-completion, made deterministic)                                           |
| **Subagent `quality-reviewer`**        | Tools limited to Read, Grep, Glob. Rubric: ponytail-review plus the Fowler smell list plus our `CODING_STANDARDS.md`                                                                    |
| **Subagent `spec-reviewer`**           | Tools limited to Read, Grep, Glob and `gh issue view`. Checks the diff against the spec and ticket: missing, extra, wrong                                                               |
| **Git pre-commit (lefthook)**          | Same lint, format, typecheck checks for any commit, not just Claude's                                                                                                                   |
| **GitHub Actions CI**                  | Lint, typecheck, tests on every PR. Branch protection on `main`                                                                                                                         |
| **CLAUDE.md (under 150 lines)**        | Product in one paragraph, commands, architecture map, the workflow, hard rules. Points to the rest                                                                                      |
| **`.claude/rules/*.md` (path-scoped)** | Conventions that only matter in one area, e.g. MCP server tools, widget UI, data adapters, tests                                                                                        |
| **`docs/CODING_STANDARDS.md`**         | The design rules both reviewers read: deep modules, the ponytail ladder, naming from `GLOSSARY.md`, errors at trust boundaries, composition over inheritance, no speculative generality |

## 5. Repo layout

```
US-house-search/
  CLAUDE.md
  GLOSSARY.md                    # domain terms (listing, must-have, match reason...)
  docs/
    CODING_STANDARDS.md
    adr/                         # only hard-to-reverse decisions
    agents/                      # issue tracker config, this proposal
  .claude/
    settings.json                # hooks + permission denies
    hooks/                       # small shell scripts the hooks call
    agents/                      # quality-reviewer.md, spec-reviewer.md
    rules/                       # path-scoped conventions
    skills/                      # vendored copies of the chosen skills, pinned + licensed
  .github/
    workflows/ci.yml
    pull_request_template.md
  lefthook.yml
```

## 6. Decisions (answered, see Amendments)

1. **Stack.** The hooks and CI depend on it. I recommend **TypeScript end to end**: MCP server on Node with the official MCP SDK, React widgets, zod schemas shared between tool inputs and the UI, Vitest, Biome for lint and format. Python (FastMCP) for the server is the main alternative.
2. **How to install the skills.** I recommend **vendoring** the chosen ones into `.claude/skills/` with their MIT licenses and pinned commits, so anyone who clones the repo (the interviewer included) gets the same setup and can see it. The alternative is installing the plugins on your machine, which updates them automatically but hides them from the repo.
3. **Tracker.** I recommend **GitHub Issues** on the new repo, so specs and tickets are visible next to the PRs.
4. **Reporails.** OK to run `npx @reporails/cli check`, which sends our instruction files to their service?
