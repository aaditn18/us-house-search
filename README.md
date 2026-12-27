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

### Settings

The server reads its settings from the environment, or from a `.env` file in the repo root. Copy `.env.example` to
`.env` and fill it in. `.env` is git-ignored: never commit it.

| Setting | What it does | Default |
|---|---|---|
| `RENTCAST_API_KEY` | Your RentCast key, from the API dashboard at [app.rentcast.io](https://app.rentcast.io) after signing up for the free plan (50 requests a month, billed past that). | unset: no live requests |
| `RENTCAST_LIVE` | `on` lets a search fetch any US city that isn't cached yet, at one request per 500 Listings of each kind. `off` serves cached cities only. | `off` |
| `PHOTO_SOURCE` | `serpapi` shows each opened Home's listing photos and Zillow description, from SerpApi's Zillow lookup (ADR 0006). `none` shows none. | `none` |
| `SERPAPI_API_KEY` | Your SerpApi key, used only with `PHOTO_SOURCE=serpapi` (capped at 200 lookups in 31 days). | unset: no photos |
| `CACHE_DIR` | Where API responses are cached: RentCast Snapshots in a `rentcast` folder, map images and lists of places in a `geoapify` folder, road distances in an `openrouteservice` folder. | `.cache/api` |
| `GEOAPIFY_API_KEY` | Your Geoapify key, from a project at [myprojects.geoapify.com](https://myprojects.geoapify.com) on the free plan (3,000 credits a day). It looks up each city searched (its spelling, centre and area, kept for 90 days) and draws the maps. The server keeps it: the widget never sees it. | unset: no maps, and a city is searched as typed |
| `OPENROUTESERVICE_API_KEY` | Your OpenRouteService key, from the dashboard at [openrouteservice.org](https://openrouteservice.org) on the free plan (500 matrix requests a day). With `GEOAPIFY_API_KEY`, it works out each Home's closest gym, grocery store, school and laundry by road, and the drive to each Commute Location a person names. | unset: only distances already saved, and no commutes |
| `PUBLIC_URL` | The server's public HTTPS address, your ngrok static domain such as `https://<your-static-domain>`, so the cards can load their maps from it. | unset: no maps |
| `PORT` | The server's port. | `8000` |

Any US city can be searched, named with its two-letter state. The city is looked up first, so a misspelled one costs
no RentCast request. To fill a city's cache ahead of a search, such as before a demo:

```bash
npm run fill-snapshots -- "<City>, <ST>"   # 1 RentCast request per 500 Listings of each kind; 0 while the cache is fresh
```

A cached Snapshot is fresh for 14 days. After that, a search with `RENTCAST_LIVE=on` refreshes it; with `off`, or when
a refresh fails, the old one is served with its age ("Prices from 15 days ago: live data is unavailable."). After a
failed RentCast request the server sends no more until it restarts, so check the error in its log, fix the cause
(such as the key), then restart `npm run dev`.

Every Listing of a city is fetched, 500 to a request, so a large city takes several: about 20 for Austin. The app sets
no limit on RentCast requests: past your plan's, RentCast bills each one. It counts its own
requests in `CACHE_DIR/ledger/rentcast.json`, and logs the count of the last 31 days with every search. Keep that file:
deleting `CACHE_DIR` (for example to force fresh data) resets the count, and requests sent outside the app aren't in it.

`fill-snapshots` prints how many Listings it cached, whether that is only part of the city (when a page of them
failed), and the count. The cities cached are whatever `CACHE_DIR/rentcast` holds.

### Steps

1. Start the server, which builds the widget first and restarts when server code changes:

   ```bash
   npm run dev   # serves http://localhost:8000/mcp (set PORT to change it)
   ```

   A change to the widget (`src/widget/`) rebuilds it on save, and the server serves the new build on its next
   request, with no restart and no Refresh in ChatGPT: the first search after a rebuild may still show the previous
   widget, and the next one shows the new build. While the widget has a syntax error, esbuild prints it and requests
   fail until the next good save. Ctrl-C stops the watcher and the server together. The script needs a POSIX shell
   (macOS or Linux).
2. In another terminal, open a tunnel on your free [ngrok](https://ngrok.com) static domain:

   ```bash
   ngrok http --url=<your-static-domain> 8000
   ```

   Keep the same domain between runs: ChatGPT derives the widget's sandbox origin from the exact MCP URL.
3. In ChatGPT, turn on developer mode, then add a custom MCP server with the URL `https://<your-static-domain>/mcp`
   (with the `/mcp` path and no trailing slash).
4. Ask ChatGPT for homes in a city, for example "3 bed homes for sale in &lt;City&gt;, &lt;ST&gt; under $600k". The answer shows
   the app's cards.
5. After changing the tool's name, description or inputs, refresh the server in ChatGPT's settings so it re-reads them.

With both keys, starting the server sends requests in the background: four lists of places per cached city to
Geoapify, kept for 90 days, then the road distances of Homes not measured yet to OpenRouteService, as coordinates only.

With both map settings, each card shows a map of the Home's location, fetched once from Geoapify and kept in
`CACHE_DIR/geoapify`; without them, or when a map fails to load, the card shows the street address.

The Homes are real RentCast listings from the cache that meet everything you need: the city and its ZIPs, the Status
(for sale or for rent: one per search, from your words, then the price, then for sale), the price, beds, baths, square feet and property types, at most 10. What you'd only
like ("ideally a townhouse") never hides a Home: it ranks those meeting more of it first, then the newest listed. A wish
within a need ("3+ beds, ideally 4", "in either of two ZIPs, ideally the first") works the same for every filter, and shows in
the need's chip. A Home without a fact you need is never called a match, and bare lots appear only when you ask for land. Chips
above the cards show the filters applied, outlined and marked "Preferred: …" for what you'd like, and dashed "Can't check: …" for what no filter can
check yet ("charming"). When fewer than 10 Homes match, Similar Homes fill the rest: they keep your city, ZIPs and
for-sale-or-rent choice, meet at least half your other needs and cost at most 25% over your budget. Each card is tagged
"Good match" or "Similar", and lists every filter: ✓ for those met, needs first, ✗ for those missed with the Home's own
fact ("✗ 2 bd, 3+ wanted"), and "? … unknown" last for facts the listing doesn't have. The line under the chips counts
the matches, the similar homes and how many of the city's listings were checked.

Before searching, the app checks ChatGPT's filters against the prices and bed counts your message states. When they
disagree ("under $600k" sent as $450k), ChatGPT has to correct them, or say why they differ on purpose, such as a
price worked out from your income.

## Deploy

The repo has a `Dockerfile` and a `fly.toml` for [Fly.io](https://fly.io), with one volume at `/data` for the API
cache, so Snapshots and the request counter outlast a deploy. Run it on a single machine: Chat Memory and the shared
first fetch of a city live in its process.

```bash
fly launch --no-deploy --copy-config   # once: pick the app's name, then set PUBLIC_URL in fly.toml to match
fly volumes create cache --size 1      # once, in the app's region
fly secrets set RENTCAST_API_KEY=… GEOAPIFY_API_KEY=… OPENROUTESERVICE_API_KEY=…
fly deploy --ha=false                  # one machine: a volume attaches to one, and so does Chat Memory
```

Then add `https://<app>.fly.dev/mcp` in ChatGPT, as in step 3 above. `fly.toml` turns `RENTCAST_LIVE` on. The demo
script, with its warm-up, is in [`docs/DEMO.md`](docs/DEMO.md).
