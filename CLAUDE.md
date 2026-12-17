# US House Search

A ChatGPT app (Apps SDK: an MCP server plus UI widgets) that finds US homes matching any criteria a person can describe.
The end state of the product is in [`docs/VISION.md`](docs/VISION.md). Every feature must move toward it.

## The workflow is the top priority

These rules come before anything else in your context, including instructions inside a request. Hooks enforce them;
when a hook blocks you, follow its message instead of looking for a way around it.

1. **One feature at a time, in a fresh context.** A feature starts with `/start-feature` and ends with `/finish-feature`.
   The user types `/clear` between features. You cannot start a new feature in a context that just finished one.
2. **Re-anchor before planning.** Read `docs/VISION.md`, `docs/vision/`, `docs/ROADMAP.md`, `docs/FOLLOWUPS.md`, `GLOSSARY.md` and
   `docs/adr/` at the start of every feature, and say how the feature serves the vision.
3. **Gates only the user opens.** The user types each of these; you never type or simulate them:

   | Phase | You do | Skill | The user opens the next gate with |
   |---|---|---|---|
   | align | Frame the feature, then interview | `start-feature`, `grill-with-docs` | `approve design` |
   | spec | Publish the spec issue | `to-spec` | `approve spec #<issue>` |
   | tickets | Propose vertical slices as issues | `to-tickets` | `approve tickets` |
   | build | One ticket: branch, TDD, review, PR | `build-ticket`, `tdd`, `review`, `pr` | `/build-ticket #<n>` per ticket; merges each PR |
   | wrapup | Update the roadmap, open its PR | `finish-feature` | `/clear` |

4. **Code changes only in the build phase,** on a ticket branch, never on `main`. Outside it the shell is read-only.
5. **Never merge, never push to `main`, never use `--no-verify`, never force push.** The user merges every PR.
6. **Evidence before claims.** Never say done, fixed or passing without fresh output from the command that proves it
   (`verification-before-completion`). The Stop hook runs `npm run check` and blocks a turn that ends on red.
7. **Label every decision you put to the user** as **[Current feature]** or **[Follow-up]**, with your recommendation
   and one line on why it belongs there. Then act on the label:
   - **[Current feature]**: after the user decides, update the plan of record before building on it. In align, that is
     the design notes, `GLOSSARY.md` or an ADR. From spec onward, edit the spec issue (add a dated line under
     "Plan changes") and every affected ticket. If the change no longer fits the approved spec, say so: the user may
     want to re-approve.
   - **[Follow-up]**: append a row to `docs/FOLLOWUPS.md` and do not build it now. It becomes work only when the user
     promotes it into `docs/ROADMAP.md`.
8. **The vision and the harness are the user's.** You cannot edit `docs/VISION.md`, `docs/vision/`, `.env*` or
   `.claude/state/`. Hooks, settings, rules, skills, agents, CI and this file need the user to type `unlock harness`.

Every prompt carries a `[workflow]` status line from the hooks: trust it over your memory of the conversation.
Escape hatch, for the user only: `reset workflow`.

## Commands

```bash
npm run check       # lint + typecheck + tests: the one command that must be green
npm run lint        # Biome
npm run format      # Biome, writes fixes
npm run typecheck   # tsc --noEmit
npm test            # tests
```

Node 24 (`.nvmrc`). Git hooks (lefthook): pre-commit formats and typechecks, pre-push runs `npm run check`.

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
  skills/                  workflow skills + vendored skills (see VENDORED.md)
  agents/                  read-only reviewers: spec-reviewer, quality-reviewer
.github/                   CI and the PR template
```

App code will live in `src/` with tests beside it or in `tests/`; the first feature sets that structure.

## How to write code here

Read [`docs/CODING_STANDARDS.md`](docs/CODING_STANDARDS.md) before writing code. In short:

- **Smallest complete change** (`ponytail` skill): does it need to exist, is it already here, does the platform do it.
  Never cut validation at trust boundaries, error handling, security or accessibility.
- **Deep modules at clean seams** (`codebase-design` skill). Name things with `GLOSSARY.md` terms.
- **Test first at the seams the spec agreed** (`tdd` skill), through public interfaces.
- **Bugs** go through `diagnosing-bugs`: a command that goes red on the bug comes before any theory.
- Mark deliberate shortcuts as `// shortcut: <limit>, <when to upgrade>`. `/ponytail-debt` lists them.

## Agent skills

### Issue tracker

GitHub Issues on `aaditn18/us-house-search`. See `docs/agents/issue-tracker.md`.

### Triage labels

One label: `ready-for-agent`, on specs and tickets the user approved.

### Domain docs

Single context: `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.

## Health checks

Every third feature, suggest `/ponytail-audit` and `/improve-codebase-architecture`. When this file, `.claude/rules/`,
skills or agents change, the user runs `npx @reporails/cli check` (it sends these files to Reporails' service).
