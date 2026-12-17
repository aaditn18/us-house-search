# US House Search

A ChatGPT app for finding US homes that match any criteria a person can describe. Work in progress.

## How this repo is built

Development runs through a gated, test-first workflow for coding agents, enforced by Claude Code hooks:

```
/start-feature -> interview -> approve design -> spec issue -> approve spec -> tickets -> approve tickets
  -> per ticket: branch, TDD, two-axis review, PR -> human merges -> /finish-feature -> /clear
```

- Rules for agents: [`CLAUDE.md`](CLAUDE.md). Design rules: [`docs/CODING_STANDARDS.md`](docs/CODING_STANDARDS.md).
- Product direction: [`docs/VISION.md`](docs/VISION.md), [`docs/ROADMAP.md`](docs/ROADMAP.md).
- Why the workflow looks like this: [`docs/agents/tooling-decisions.md`](docs/agents/tooling-decisions.md).

## Setup

```bash
nvm install && nvm use   # Node 24, from .nvmrc
npm install              # also installs the git hooks
npm run check
```
