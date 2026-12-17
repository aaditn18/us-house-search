# Roadmap

The order features are built in, and why. `/start-feature` reads this; `/finish-feature` updates it.
Each entry names the part of `docs/VISION.md` it serves. Approved by the user on 2026-12-17.

## How we get to the vision

The vision has three layers, and we build them in this order:

1. **The pipe.** ChatGPT calls our MCP tool, the tool returns homes, a widget shows them. Nothing else works until
   this does, so it comes first, on fixture data with zero API calls.
2. **The core promise.** Real listings, the sentence turned into visible filter chips, and a "why it matched" line on
   every card, in the side panel, refinable by talking. This is what makes us different from Zillow's and Redfin's
   ChatGPT apps, so it comes before any new data type.
3. **Filters on the person's life.** Commute to several places, then nearby and custom places, then the long tail of
   home, money, investor and risk filters, then the property view.

Features 1 to 6 are the take-home MVP: they demo the whole end-state experience on two cities with the two
differentiators (visible criteria, commute and nearby places). Features 7 to 10 are stretch.

Every feature runs the same gated loop: `/start-feature` (frame it against this file and the vision, then the
design interview) → `approve design` → spec issue → `approve spec #n` → ticket issues → `approve tickets` →
`/build-ticket #n` per ticket (branch, tests first, two-axis review, PR you merge) → `/finish-feature` → `/clear`.

## Next

| # | Feature | Serves (vision section) | What it delivers | Why in this order | External APIs |
|---|---|---|---|---|---|
| 1 | Walking skeleton | End-state 3, 4 | An MCP server with one `search_homes` tool, fixture listings for one city, and an inline widget of home cards with the Harbor palette, running in ChatGPT developer mode through a tunnel | Proves the whole pipe (server, tool, widget, ChatGPT) before anything depends on it; also sets the `src/` layout and test seams | None |
| 2 | Redfin handoff spike | End-state 6, open decision "Redfin handoff" | A throwaway prototype that tries the card button both ways: a follow-up chat message asking Redfin's app for the home, and a redfin.com link | The vision calls this untested and it shapes the card's only button; a one-day answer now avoids redesigning cards later | None (Redfin is reached by ChatGPT, not by us) |
| 3 | Live listings | Open decision "Data source", end-state 4 | A `ListingsProvider` port with a RentCast adapter, cache-first (`.cache/api/` in dev, cached results with their age on failure), for-sale and for-rent listings in two demo cities, and a map on cards with no photo | The smallest step from fixtures to real homes; the port keeps the provider swappable | RentCast: about 4 to 8 requests to fill the cache for two cities |
| 4 | Visible filters and match reasons | End-state 2, 4; Principles "Visible criteria", "Every result explains itself", "Honest about gaps" | The model maps the request to a typed `Criteria` (core filters: location, status, price, beds, baths, sq ft, type) with must-have and nice-to-have; code does the matching and ranking; the widget shows filter chips and at most two "why it matched" bullets, with "unknown" for missing data | This is the product's core promise and its main difference from Zillow and Redfin | None (works on cached listings) |
| 5 | Side panel and refine by talking | End-state 1, 3, 5 | Fullscreen (side panel) layout with title, count, the in-app smart search bar, editable chips and a two-column grid; the widget re-runs the search itself; "drop the gym, show cheaper ones" updates chips without starting over | Turns the search into the HiringCafe-style experience once the data and criteria underneath are real | None |
| 6 | Commute to several places | End-state 2, 4; "What makes it different" | Commute chips such as "≤ 25 min by car to my office", several places at once, "✓ 22 min" on cards, honest "unknown" when a time cannot be computed | The first differentiator from the vision, built on top of working filters | A routing API for drive-time areas (isochrones), one request per place, cached |
| 7 | Nearby and custom places | Filters "Lifestyle and neighborhood" | "Gym within 2 mi", laundry, groceries, parks, schools by distance, any place the person names; "• Gym 1.8 mi" on cards | Second half of the life-based filters; reuses feature 6's place handling | OpenStreetMap place search, cached per city |
| 8 | Home details and money filters | Filters "Home details", "Money" | Lot size, year built, HOA, pool, garage and similar from property records; estimated monthly cost (computed in code), price per sq ft, tax, rent estimate | Widens the criteria people can type, each one honest about gaps | RentCast property records and estimates |
| 9 | Sold, off-market and investor | Filters "Core status", "Off-market and investor" | Recently sold and off-market homes in the same search; last sale, years owned, estimated equity, owner-occupied or absentee | Completes "every home, not only listings" for investors | RentCast property records |
| 10 | Location risk and property view | Filters "Location risk"; End-state 7 | Flood zone (FEMA) and other risk chips; a property view with history, estimates, monthly cost, commute and nearby places | Deepest data, least needed for the core demo | FEMA flood data, others to be chosen |

Before the demo: a short README and demo script, a deployed server URL the interviewer can add in ChatGPT, and a
check against ChatGPT's app design guidelines. These ride along with feature 5 or 6, or get their own slot if large.

## Decisions to settle at each feature's start

These are listed here so they are not forgotten; each is settled in that feature's design interview.

| Feature | Decision |
|---|---|
| 1 | Widget built with React and Vite, or plain HTML; server hosting for development (a tunnel such as `cloudflared`) |
| 3 | The two demo cities; how much of each city to cache within 50 requests a month |
| 6 | Routing provider (OpenRouteService, Mapbox or another free tier); whether transit commute is in scope, since most free routing APIs only do car, walk and bike |
| 7 | OpenStreetMap place search (free, no key) or a paid places API |
| 10 | School ratings source, since free ratings data is scarce |

## Brief for the next feature: 1, walking skeleton

Read this at `/start-feature walking skeleton`, together with `docs/VISION.md` and `CLAUDE.md`.

- **Goal.** A person in ChatGPT developer mode asks for homes and sees home cards from our app. Nothing more: no
  real data, no filters, no side panel yet.
- **Already decided.** TypeScript on Node 24; Vitest; the Harbor palette and card fields from `docs/VISION.md`
  (photo or map, status tag, price, beds, baths, sq ft, address, at most two "why it matched" bullets, one
  "See photos on Redfin" button that can be a plain link for now); ChatGPT only; fixture listings, zero API calls.
- **To settle in the design interview.** React plus Vite or plain HTML for the widget; the shape of the
  `search_homes` tool's input and output; the `src/` layout and the test seams (the tool handler and the widget's
  rendering are the likely two); how the server is exposed to ChatGPT while developing (a tunnel such as
  `cloudflared`); where the fixture listings come from (hand-written, shaped like a RentCast response, so feature 3
  only swaps the adapter).
- **Platform facts to check against current docs before the spec.** The Apps SDK serves the widget as an MCP
  resource and gives it `window.openai`, with `requestDisplayMode` (fullscreen side panel), `callTool`,
  `sendFollowUpMessage` and `openExternal`. Reference: developers.openai.com Apps SDK docs and the
  `openai/openai-apps-sdk-examples` repo. Reading docs is fine; sending requests to an external API is not, per
  `CLAUDE.md` rule 9.
- **Needs from the user.** ChatGPT developer mode turned on in their account, to connect the dev server.
- **Done when.** `npm run check` is green, the tool and widget have tests at the agreed seams, and the user has seen
  the cards render in ChatGPT.

## Shipped

| Feature | Spec | What it delivers toward the vision | Shortcut debt left |
|---|---|---|---|
