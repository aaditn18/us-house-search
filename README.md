# US House Search

**A smart home search that lives inside ChatGPT.** Describe the home you want in plain words, in any US city, and
the app turns it into filters you can see and edit, then shows the homes that match and why each one matched.

> "3 bed homes for sale in Austin under $600k, 25 minutes or less to my office downtown, near a grocery store"

![The Results Panel beside the chat: the search's filters as chips, then a grid of home cards, each listing the filters it meets](docs/evidence/54-grid-two-columns.jpg)

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Using the app](#using-the-app)
- [Deploying](#deploying)
- [Data sources and costs](#data-sources-and-costs)
- [Development](#development)
- [Project layout](#project-layout)
- [Limitations](#limitations)
- [Documentation](#documentation)
- [License](#license)

## Features

### Search in your own words

- **Any US city.** Name a city and its state ("Denver, CO"). The app looks the city up, so a misspelled one gets
  "No US city called Austn, TX. Check the spelling." When the state is unclear, ChatGPT asks.
- **Every listing in the city.** Each search covers all of the city's active listings for sale or for rent, not a
  sample of them.
- **Your words become exact filters.** ChatGPT turns the request into filters, and plain code does the matching and
  ranking. Before searching, the app checks those filters against the prices and bed counts you typed, so "under
  $600k" can't quietly become $450k.

### See and change what it understood

- **Filter chips.** Every filter applied shows as a chip above the results: city, ZIP codes, for sale or for rent,
  price, beds, baths, square feet, property type, Everyday Places and commutes.
- **Must-haves and nice-to-haves.** "Ideally a townhouse" or "4 beds would be nice" never hides a home: it ranks the
  homes that have it first. What you need is never traded away.
- **Honest about gaps.** A wish no filter can check, such as "charming", shows as a dashed "Can't check" chip. It is
  never silently ignored.
- **Refine in the chat or in the panel.** Say "drop the gym, and show cheaper ones", remove a chip with its ×, or
  open **All filters** to edit every filter at once. The panel also has its own search bar. Either way, ChatGPT knows
  what changed.

### Results that explain themselves

- **A results panel beside the chat.** Homes show 10 at a time, with **Previous page** and **Next page** buttons
  and a count such as "Showing 11 to 20 of 609 matches".
- **Why it matched.** Each card lists every filter: ✓ met, ✗ missed (with the home's own fact, such as "✗ 2 bd, 3+
  wanted"), and "? unknown" when the listing doesn't say.
- **Similar homes.** When fewer than 10 homes match, close ones fill the page, tagged "Similar". They keep your city,
  ZIP codes and for-sale-or-rent choice, meet at least half of your other needs, and cost at most 25% over budget.
- **A map in the chat.** After each search, a map above ChatGPT's reply pins the homes on the page, each with its
  price, and follows the panel as you page.

### Filters on your life, not only the house

- **Commutes.** Up to 5 places you drive to, each with its own limit ("≤ 25 min to office"). Every card shows the
  drive ("✓ 22 min to office"). Addresses stay in the server's memory for 24 hours, and are never written to a file or a log.
- **Everyday places.** The closest gym, grocery store, school and laundry, in miles by road, each with
  the place's name ("✓ Gym 0.8 mi · …").

### A closer look at each home

- **Quick Look.** Click a card to open the home inside the panel: a larger map, its facts (with every gap shown as
  "unknown"), and arrows to step through the results.
- **Listing photos.** Optional: the home's photos and description, with a gallery.
- **Hand-offs.** "See property on Zillow" opens the home's page, and "Ask ChatGPT about it" sends follow-up questions
  to the chat.

### Built to be fair and frugal

- **Fair housing.** Words about who lives nearby (families, ages, religion, race and the like) never become filters.
- **Cache first.** Each city's listings are cached for 14 days, and lists of places for 90. A repeat search costs no
  API request, and when live data is unavailable, the cached results show with their age.

## How it works

US House Search is a ChatGPT app built on the [Apps SDK](https://developers.openai.com/apps-sdk): an MCP server that
ChatGPT calls, plus HTML widgets that ChatGPT renders in the conversation and in the side panel.

```text
You ──▶ ChatGPT ──(MCP: search_homes with structured Criteria)──▶ US House Search server
                                                                    ├─ Geoapify: city lookup, places, maps
                                                                    ├─ RentCast: every active listing of the city
                                                                    ├─ OpenRouteService: road distances and drives
                                                                    └─ matching and ranking in plain, tested code
ChatGPT ◀──────────── homes, chips and "why it matched" ────────────┘
   └─ renders the Results Panel and Results Map widgets
```

The model only understands. It fills in structured Criteria, and the server decides which homes match and in what
order. The server exposes these tools:

| Tool | Called by | What it does |
|---|---|---|
| `search_homes` | ChatGPT | Runs a search from Criteria and returns the homes, chips and summary |
| `show_results_map` | ChatGPT | Shows the Results Map for the newest search |
| `refine_search` | The panel | Runs the panel's edited Criteria |
| `more_homes` | The panel | Loads the next 50 matches from the cache, with no new listings request |
| `open_home` | The panel | One home's facts and map for the Quick Look |
| `zillow_listing` | The panel | One home's listing photos and description (optional) |
| `is_newest_search` | The panel | Lets only the chat's newest search take the side panel |

## Quick start

### Prerequisites

- [Node.js 24](https://nodejs.org) (the version is pinned in `.nvmrc`)
- A ChatGPT plan with developer mode, to add a custom app
- An [ngrok](https://ngrok.com) account with a free static domain, so ChatGPT can reach your machine
- API keys for [RentCast](https://app.rentcast.io), [Geoapify](https://myprojects.geoapify.com) and
  [OpenRouteService](https://openrouteservice.org). Each has a free plan; see [Data sources and costs](#data-sources-and-costs).

### 1. Install

```bash
git clone https://github.com/aaditn18/us-house-search.git
cd us-house-search
nvm install && nvm use   # Node 24, from .nvmrc
npm install              # also installs the git hooks
npm run check            # lint, typecheck and tests: should end green
```

### 2. Configure

```bash
cp .env.example .env     # then fill in your keys; .env is git-ignored
```

Set at least `RENTCAST_API_KEY`, `RENTCAST_LIVE=on`, `GEOAPIFY_API_KEY`, `OPENROUTESERVICE_API_KEY` and `PUBLIC_URL`.
Every setting is described under [Configuration](#configuration).

### 3. Run

```bash
npm run dev                                  # serves http://localhost:8000/mcp and rebuilds on save
ngrok http --url=<your-static-domain> 8000   # in a second terminal
```

### 4. Connect ChatGPT

1. In ChatGPT, turn on developer mode (Settings → Apps & Connectors).
2. Add a custom app with the URL `https://<your-static-domain>/mcp`: include `/mcp`, with no trailing slash.
3. Ask: "3 bed homes for sale in Denver, CO under $600k".

> [!TIP]
> Keep the same ngrok domain between runs: ChatGPT ties the widget to the exact URL. After changing a tool's name,
> description or inputs, refresh the app in ChatGPT's settings so it reads them again.

## Configuration

The server reads its settings from the environment, or from a `.env` file in the repo root.

| Setting | What it does | Default |
|---|---|---|
| `RENTCAST_API_KEY` | Your [RentCast](https://app.rentcast.io) key, for listings. | unset: no live requests |
| `RENTCAST_LIVE` | `on` lets a search fetch a city that isn't cached yet, or whose cache is older than 14 days. `off` serves cached cities only. | `off` |
| `GEOAPIFY_API_KEY` | Your [Geoapify](https://myprojects.geoapify.com) key. It looks up each city (its spelling, centre and area), finds places, and draws the maps. It stays on the server. | unset: no maps or places, and a city is searched as typed |
| `OPENROUTESERVICE_API_KEY` | Your [OpenRouteService](https://openrouteservice.org) key, for road distances to Everyday Places and drive times to commute addresses. It is sent coordinates only. | unset: no commutes, and only distances already saved |
| `PUBLIC_URL` | The server's public HTTPS address (your ngrok domain, or the deployed URL), so the cards can load their maps. | unset: no maps |
| `PHOTO_SOURCE` | `serpapi` shows an opened home's listing photos and description, from SerpApi's Zillow lookup. `none` turns photos off. | `none` |
| `SERPAPI_API_KEY` | Your SerpApi key, used only with `PHOTO_SOURCE=serpapi`. | unset: no photos |
| `CACHE_DIR` | Where API responses are cached, one folder per provider. | `.cache/api` |
| `PORT` | The server's port. | `8000` |

At startup the server prints which features are off because a setting is missing.

## Using the app

Try these in a new chat. Each one builds on the last.

| Ask | What you'll see |
|---|---|
| "3 bed homes for sale in Austin under $600k near a grocery store, something charming" | Chips for each filter, including "Can't check: charming", and cards that each list what they meet |
| Press **Next page**, then **Previous page** | The next and previous 10 homes; the count and the map follow |
| Lower the price in **All filters**, then Apply | The results update in place, and ChatGPT knows what changed |
| "Now Denver instead, 25 minutes or less to Union Station" | A new city, with the drive time on every card |
| "Homes for rent in Raleigh under $2,500 a month" | Rentals, priced per month |
| "Homes for sale in Springfield" | ChatGPT asks which state |

A five-minute walkthrough across three cities, with its warm-up, is in [`docs/DEMO.md`](docs/DEMO.md).

### Warming up a city

A city's first search waits while its listings are fetched. To fetch them ahead of time, such as before a demo:

```bash
npm run fill-snapshots -- "Austin, TX"
```

It prints how many listings it cached, whether any page of them failed, and how many RentCast requests the app has
sent in the last 31 days. Once cached, a city costs nothing to search for 14 days.

## Deploying

The repo includes a `Dockerfile` and a `fly.toml` for [Fly.io](https://fly.io). The app runs on one machine, with a
volume at `/data` for the cache, so cached cities and the request counter outlast a deploy.

```bash
brew install flyctl && fly auth login                              # once
fly launch --no-deploy --copy-config                               # once: pick a name; set PUBLIC_URL in fly.toml to match
fly volumes create cache --region iad --size 1                     # once
fly secrets set RENTCAST_API_KEY=… GEOAPIFY_API_KEY=… OPENROUTESERVICE_API_KEY=…
fly deploy --ha=false                                              # one machine
```

Then add `https://<app>.fly.dev/mcp` in ChatGPT, as in [Connect ChatGPT](#4-connect-chatgpt). `fly.toml` already sets
`RENTCAST_LIVE=on`. To warm up cities on the server, run `fly ssh console`, then `npm run fill-snapshots -- "<City>, <ST>"`.

> [!IMPORTANT]
> Run a single machine. Chat Memory (which search each chat shows, and the panel's last refinement) lives in the
> server's process, so a restart in the middle of a demo resets it.

## Data sources and costs

| Provider | Used for | Free plan | How the app spends it |
|---|---|---|---|
| [RentCast](https://www.rentcast.io/api) | Listings for sale and for rent | 50 requests a month, billed past that | 1 request per 500 listings of each kind, per city, every 14 days at most (about 20 for Austin). No cap is set; every request is counted in `CACHE_DIR/ledger/rentcast.json` and logged |
| [Geoapify](https://www.geoapify.com) | City lookup, places, card and results maps | 3,000 credits a day | One lookup per city (kept 90 days), place lists per city (kept 90 days), one picture per card and per page of 10 |
| [OpenRouteService](https://openrouteservice.org) | Road miles and drive times | 500 matrix requests a day, 40 a minute | Batches of up to 3,500 pairs. Measuring a large city's Everyday Places takes about 100 requests once; distances are saved |
| [SerpApi](https://serpapi.com) (optional) | Listing photos | 250 searches a month | One lookup per home opened, kept 14 days, capped by the app at 200 in 31 days |

After a failed RentCast, Geoapify map or SerpApi request, the app sends no more to that provider until it restarts,
rather than retrying in a loop.

## Development

| Command | What it does |
|---|---|
| `npm run dev` | Builds the widget, starts the server, and rebuilds on save |
| `npm run check` | Lint, typecheck and every test: the one command that must pass |
| `npm test` | The hook tests (`node:test`), then the app tests (Vitest) |
| `npm run lint` / `npm run format` | Biome lint, or lint and fix |
| `npm run typecheck` | TypeScript, with no output |
| `npm run fill-snapshots -- "<City>, <ST>"` | Caches a city's listings ahead of a search |

- **Stack:** TypeScript (strict) on Node 24, the MCP TypeScript SDK with the Apps SDK's UI extension, React widgets
  built with esbuild, zod at every trust boundary, Biome, Vitest and happy-dom, and lefthook git hooks.
- **Tests:** they run against recorded API responses in `tests/fixtures/`, never a live endpoint. CI runs
  `npm run check` on every pull request.
- **Workflow:** features follow a gated, test-first workflow for coding agents, enforced by Claude Code hooks:
  design interview, spec, tickets, then TDD, two-axis review and a pull request a person merges. The rules are in
  [`CLAUDE.md`](CLAUDE.md) and [`docs/CODING_STANDARDS.md`](docs/CODING_STANDARDS.md).

## Project layout

```text
src/
  server/    MCP server: the tools, settings, Chat Memory, HTTP entry point and fill-snapshots script
  homes/     Criteria, matching and ranking, the RentCast adapter, and the cache of parsed homes
  places/    City lookup, Everyday Places and commute drive times (Geoapify, OpenRouteService)
  maps/      Card maps and the Results Map (Geoapify)
  photos/    Listing photos (SerpApi)
  widget/    The Results Panel, Criteria Editor, Quick Look and Results Map widgets (React)
  cache/     The API cache and request counters shared by every adapter
tests/       Fakes of each provider and recorded responses
docs/        Vision, roadmap, decisions (adr/), demo script and screenshots
```

## Limitations

- **ChatGPT only.** The app lives inside ChatGPT; there is no standalone website.
- **Active listings only.** Recently sold and off-market homes are not searched yet.
- **Driving only.** Commutes are timed by car; walking, cycling and transit times aren't supported yet.
- **A city is required.** A search with no city, or across a whole region, isn't supported yet.
- **One server.** Chat Memory and commute addresses live in one process's memory.

Planned work is in [`docs/ROADMAP.md`](docs/ROADMAP.md), and parked ideas in [`docs/FOLLOWUPS.md`](docs/FOLLOWUPS.md).

## Documentation

| Document | What's in it |
|---|---|
| [`docs/VISION.md`](docs/VISION.md) | The product's end state and principles |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | What shipped, and what comes next |
| [`docs/DEMO.md`](docs/DEMO.md) | A five-minute demo script, with its warm-up |
| [`docs/adr/`](docs/adr/) | Decisions that are hard to reverse, and why they were made |
| [`GLOSSARY.md`](GLOSSARY.md) | The domain's terms, such as Snapshot, Criterion and Similar Home |

![The Quick Look: the results as a list on the left, and one home's photos, "Why it matched" and facts on the right](docs/evidence/72-quick-look-gallery.png)

## License

[MIT](LICENSE) © 2026 Aadit Nilay. The vendored agent skills under `.claude/` keep their own MIT licenses, listed in
`.claude/vendor/licenses/`.
