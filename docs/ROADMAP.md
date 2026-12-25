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
| 2 | Open one Home (handoff spike), widened on 2026-12-21 | End-state 6, 7; open decision "Redfin handoff" | A throwaway prototype that finds how the card's one button opens exactly one Home, never a list: asking Redfin's or Zillow's app in ChatGPT, per-home Redfin or Zillow links, allowed photo sources, or our own property page as the fallback; then the button and each Home's `detailsUrl` (FOLLOWUPS rows 1, 14) | The vision calls the handoff untested and it shapes the card's only button. It needs real addresses to prove anything, because the fixture addresses are made up, so it can only show results after #3 | None from us (Redfin and Zillow are reached by ChatGPT or by the person's browser) |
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
| 6 | Routing provider (OpenRouteService, Mapbox or another free tier); whether transit commute is in scope, since most free routing APIs only do car, walk and bike |
| 7 | OpenStreetMap place search (free, no key) or a paid places API |
| 10 | School ratings source, since free ratings data is scarce |

## Brief for the next feature: 4, visible filters and match reasons (recommended; the user picks)

Feature 2 is listed first and is now unblocked, since Homes have real addresses. Feature 4 is recommended first
because it is the product's core promise and most of feature 3's follow-ups wait on it. If the user starts 2
instead, rewrite this brief at `/start-feature`.
Read this at `/start-feature visible filters`, together with `docs/VISION.md` and `CLAUDE.md`.

- **Goal.** The model turns the request into typed criteria with must-haves and nice-to-haves; code matches and
  ranks the cached Homes; the widget shows the criteria as chips and up to two "why it matched" bullets per card,
  with "unknown" for missing data.
- **Already built (features 1 and 3, specs #1 and #11).** Real RentCast Homes for sale and for rent in Austin, TX and
  San Francisco, CA, from cached **Snapshots** (one page of 500 per kind) with a 14-day expiry, a request cap of 45 in
  31 days, and stale results shown with their age; each card shows a map of its Home. `search_homes` still filters
  nothing and shows the 10 most recently seen Homes.
- **Follow-ups this feature absorbs.** Rows 5 (criteria from `query`), 6 (match reasons), 12 (branded id, price and
  square feet), 13 and 25 (stop ChatGPT re-listing and re-filtering the Homes), 17 (never an empty page, close
  matches), 20 (complete cities by paging) and 23 (the "10 of X" count line).
- **To settle in the design interview.** The `Criteria` shape and which filters are core; must-have versus
  nice-to-have; how Homes are ranked inside a group; whether to page cities whole (row 20) now.
- **External APIs.** None for matching, which runs on the cache. Paging Austin whole (row 20) is about 20 RentCast
  requests against the cap of 45 in 31 days; each one needs the user's permission.
- **Done when.** `npm run check` is green, a search such as "3 bed in Austin under $600k" returns only matching
  Homes with their chips and reasons, and the user has seen them in ChatGPT.

## Shipped

| Feature | Spec | What it delivers toward the vision | Shortcut debt left |
|---|---|---|---|
| 1 Walking skeleton (2026-12-20) | #1 | The whole pipe works in ChatGPT (end-state 3, 4): a `search_homes` MCP tool returns fixture Homes for sale and for rent, shown inline as Home Cards in the Harbor palette that follow ChatGPT's light or dark theme, honest about unknown facts. Bad records are skipped and counted, and each call is logged without the request. The Redfin button moved to #2 | `src/server/create-server.ts`: fixture data and no filtering, until #3 and #4. `src/server/main.ts`: fixture Listings, until #3's RentCast adapter. `src/widget/home-cards.tsx`: a house icon instead of a photo or map, until #3 |
| 3 Live listings (2026-12-25) | #11 | Real homes in ChatGPT (open decision "Data source", end-state 4): RentCast Listings for sale and for rent in Austin, TX and San Francisco, CA, served from cached **Snapshots** that expire after 14 days, under a cap of 45 RentCast requests in 31 days, with stale results and their age shown when a refresh fails. Each Home Card shows a map of its Home, served through our own server so the Geoapify key stays private. Pays off feature 1's fixture Listings and house icon | `src/server/create-server.ts:159`: no filtering yet, until #4 turns the query into criteria. `src/homes/rentcast-snapshots.ts:96`: two simultaneous first searches of a city both fetch, until live fetching serves more than one person at a time. `src/homes/rentcast-snapshots.ts:150`: the request ledger assumes one process, until the fill script and a live server run together (then a lock file). `src/homes/cached-homes.ts:13`: every map request re-reads the cached Listings, until map requests get frequent. `src/maps/geoapify-maps.ts:127`: two simultaneous first requests for one map both fetch it, until one map is requested by many cards at once |
