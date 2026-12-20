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

## Run it in ChatGPT

The app is an MCP server. ChatGPT reaches it over a public HTTPS URL, so locally you expose it with a tunnel.

1. Start the server, which builds the widget first and restarts when server code changes:

   ```bash
   npm run dev   # serves http://localhost:8000/mcp (set PORT to change it)
   ```

   After a change to the widget (`src/widget/`), run `npm run build:widget`; the server picks up the new bundle on
   its next restart.
2. In another terminal, open a tunnel on your free [ngrok](https://ngrok.com) static domain:

   ```bash
   ngrok http --url=<your-static-domain> 8000
   ```

   Keep the same domain between runs: ChatGPT derives the widget's sandbox origin from the exact MCP URL.
3. In ChatGPT, turn on developer mode, then add a custom MCP server with the URL `https://<your-static-domain>/mcp`
   (with the `/mcp` path and no trailing slash).
4. Ask ChatGPT for homes, for example "Find me a 3 bed in Austin under $600k". The answer shows the app's cards.
5. After changing the tool's name, description or inputs, refresh the server in ChatGPT's settings so it re-reads them.

The homes are fixture data in RentCast's response shape, and no filters are applied yet.
