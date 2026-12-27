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

On 2026-12-27 the user moved feature 5 ahead of 12 to 15, with feature 2 straight after it. Feature 5 shipped the
same day and absorbed 15. Later that day the user merged 7 into 6 and moved it to right after 2, and then
promoted 16 to follow 6, so the order is 2, 6, 16, 12, 13, 14, then 8 to 10. Features 2, 6 and 16
shipped the same day. Later on 2026-12-27 the user promoted FOLLOWUPS row 39 as feature 17, ahead of 12, because the
demo needs it (Demo Prep List, #96), so 17 is next.

| # | Feature | Serves (vision section) | What it delivers | Why in this order | External APIs |
|---|---|---|---|---|---|
| 17 | Any city (FOLLOWUPS row 39), promoted by the user on 2026-12-27 | The product paragraph ("Anyone looking for a home in the US"); goes past the open decision "Demo one or two cities", which is the user's to update | A search in any US city, with no city hardcoded in code, tool text or README; no RentCast cap; deploy config for Fly.io; the README and a demo script. One ticket | Next. The demo stands on it (#96), and every item of #96 that is code goes in it | Geoapify (one city lookup per new city, cached), RentCast (1 request per 500 Listings of each kind, per new or expired city) |
| 12 | A smarter order for Similar Homes (FOLLOWUPS row 30), promoted by the user on 2026-12-26 | End-state 4; principle "Every result explains itself" | As the person scrolls, each fact they miss on (price, beds, baths, square feet) rises steadily, such as prices climbing from just over the max, in place of feature 4's turns across kinds of miss | The user's order on 2026-12-27: after 5, 2 and 6. It reverses feature 4's approved turn order, so the design interview settles what replaces it | None (cached listings) |
| 13 | More location and other Criteria (FOLLOWUPS row 26), promoted by the user on 2026-12-26 | End-state 2; Filters "Location" | A neighborhood (which needs geocoding, since RentCast Listings carry none), later draw-on-map, and other filters from the vision's list not already scheduled in features 6 to 10. "Within X mi of an address" came back from 6 on 2026-12-27 | The user's order on 2026-12-27: after 12. It widens what a person can ask for with feature 4's Criteria machinery | A geocoding API (Geoapify's is one option), cached, each request with the user's permission |
| 14 | Automated model eval (FOLLOWUPS row 27), promoted by the user on 2026-12-26 | End-state 2 ("the prompt becomes filters") | Send feature 4's 25 test prompts to a model that fills `search_homes`'s schema, and compare what it fills in with the expected Criteria, so a change to the tool description is measured, not guessed | The user's order on 2026-12-27: after 13 | An OpenAI model, which needs a key in `.env.example` and a new provider in the hooks' API permissions (`unlock harness`) |
| 8 | Home details and money filters | Filters "Home details", "Money" | Lot size, year built, HOA, pool, garage and similar from property records; estimated monthly cost (computed in code), price per sq ft, tax, rent estimate | Widens the criteria people can type, each one honest about gaps | RentCast property records and estimates |
| 9 | Sold, off-market and investor | Filters "Core status", "Off-market and investor" | Recently sold and off-market homes in the same search; last sale, years owned, estimated equity, owner-occupied or absentee | Completes "every home, not only listings" for investors | RentCast property records |
| 10 | Location risk and property view | Filters "Location risk"; End-state 7 | Flood zone (FEMA) and other risk chips; a property view with history, estimates, monthly cost, commute and nearby places | Deepest data, least needed for the core demo | FEMA flood data, others to be chosen |

Before the demo: everything is tracked in the Demo Prep List (#96). Feature 17 builds its code items: any city, the
deploy config, the README and the demo script. The rest is the user's: the keys, `RENTCAST_LIVE=on`, the deploy
itself, the live checks in ChatGPT and a check against ChatGPT's app design guidelines.

## Decisions to settle at each feature's start

These are listed here so they are not forgotten; each is settled in that feature's design interview.

| Feature | Decision |
|---|---|
| 10 | School ratings source, since free ratings data is scarce |

## Brief for feature 17, any city (next)

Read this with `docs/VISION.md`, FOLLOWUPS row 39, the Demo Prep List (#96), ADR 0008 and `CLAUDE.md`.

- **Goal.** A person can search for **Homes** in any US city. Its **Snapshots** are fetched from RentCast on its
  first search, and no city is hardcoded in code, the tool text or the README.
- **Settled in the design interview (2026-12-27).**
  - `criteria.city` is "City, ST". Code checks only that the state is one of the 50 states or DC. ChatGPT fills in the
    state for an unambiguous city and asks the person otherwise. When the city is missing, the tool tells ChatGPT to
    pass one or ask; the fallback that found a covered city in the message text goes away.
  - A city's first search makes one Geoapify city lookup, cached for 90 days. It confirms the city exists and gives
    its official spelling (sent to RentCast, whose `city` and `state` are case-sensitive), its centre (for commute
    addresses, replacing `src/places/commutes.ts:54`) and its bounds, padded a little (for **Everyday Places**,
    replacing `src/places/geoapify-places.ts:40`). A city it can't find is answered "No US city called X. Check the
    spelling." with no RentCast request. Without a Geoapify key the city goes to RentCast as typed. Austin's area
    changes once, so its place lists and road distances are fetched again one time.
  - A real city with no Listings is answered "RentCast lists no homes for sale or for rent in X"; the empty answers are
    cached for 14 days like any Snapshot. A city not cached while live data is off or unavailable keeps today's
    message, without naming cities.
  - The cached cities are the RentCast answers in the cache folder, each naming its city and state. Startup prepares
    Everyday Places for each, Home lookups (maps, **Quick Look**) search all of them, and `npm run fill-snapshots`
    takes any "City, ST".
  - The **Criteria Editor**'s city is a text field with the same check. A new city still clears the ZIPs and
    **Commute Locations**.
  - No RentCast cap: the app always fetches a new city or one past 14 days, and RentCast bills past 50 a month. Each
    city is still fetched at most once in 14 days, and no request is sent after a failure until a restart. The ledger
    stays as a counter only, shown in the log and by `fill-snapshots`.
  - Two first searches of a city at once share one RentCast request and one city lookup (pays off
    `src/homes/rentcast-snapshots.ts:100`). Parsed cached Homes stay in memory until a Snapshot changes (pays off
    `src/homes/cached-homes.ts:22`).
  - No city-specific examples in the tool text or README: "a neighborhood, street or area the person names becomes the
    ZIP codes that cover it" and "a landmark is its own address". Test fixtures recorded in Austin stay.
  - A `Dockerfile` and `fly.toml` for Fly.io, with a volume at `CACHE_DIR`, and a README section on deploying, setting
    the keys as secrets and adding the URL in ChatGPT. The user runs the deploy, which starts with an empty cache.
  - The README's "Run it in ChatGPT" names no covered cities. A new `docs/DEMO.md` holds a 5-minute script across
    three cities (Austin, Denver, Raleigh): chips, "why it matched", a commute, a panel **Refinement**, the Quick Look
    and the **Results Map**, after a warm-up of `npm run fill-snapshots` for each (1 request per 500 Listings of each kind).
  - One ticket and one PR, ending in the user's checklist: the keys, `RENTCAST_LIVE=on`, the deploy and #96's live
    checks.
- **Added during the build (2026-12-28).** The owner moved paging in: each Snapshot holds every Listing of its city
  and kind, fetched 500 at a time with `offset` and no page limit (row 20, ADR 0008, replacing ADR 0002), on a RentCast
  plan with far more requests. The Results Panel shows 10 Homes at a time, with Previous page and Next page under the grid ("Showing
  11 to 20 of 609 matches"); it loads Matches 50 at a time, and past those it holds, the next press asks the server for
  the next 50, with no RentCast request.
- **Not in it.** A search with no city (row 22), sold and off-market Homes, and
  cities where RentCast lists Homes under another name (such as a borough).
- **Follow-ups this feature absorbs.** Rows 39 and 20, and row 8's README and demo-script part (its San Francisco fetch is no
  longer needed).
- **External APIs.** Geoapify and RentCast, each request during development with the user's permission.
- **Done when.** `npm run check` is green, no city name is left in `src/` outside tests and examples of addresses, and
  the user has searched a city never cached before in ChatGPT.

## Brief for feature 12, a smarter order for Similar Homes (after 17)

On 2026-12-26 the user promoted five follow-ups to come next, in this order: rows 29, 30, 26, 27 and 28, as features
11 to 15. Feature 11 shipped on 2026-12-27. The same day the user moved 5 (side panel), 2 and then 6 ahead of 12, and
5 absorbed 15. Read this at
`/start-feature similar order`, together with `docs/VISION.md` and `CLAUDE.md`.

- **Goal.** As the person scrolls past the Matches, the **Similar Homes** get steadily further from the search on each
  fact they miss (price, beds, baths, square feet), such as prices climbing from just over the max, instead of taking
  turns across kinds of **Miss**.
- **Already built (feature 4, spec #22, ticket #27).** Similar Homes fill the places left when fewer than 10 Homes
  match, in two steps. Step 1 takes Homes with one Miss within its limit, one queue per must-have missed, each smallest
  Miss first, and deals one from each queue in turn. Homes whose only Miss is an unknown fact follow, newest first.
  Step 2 takes the rest, fewest and smallest Misses first. Every card lists every **Criterion** as met, missed or
  unknown.
- **Follow-ups this feature absorbs.** Row 30.
- **To settle in the design interview.** What replaces the turns (one list by the size of the Miss across all facts,
  or the facts in a fixed order); whether step 2 and the unknown-only Homes keep their places; how ties break; whether
  `cheaperMax` and the **Headline** still read the same Homes. It reverses feature 4's approved turn order, so the user
  decides.
- **External APIs.** None: everything runs on the cached Snapshots.
- **Done when.** `npm run check` is green, a test shows Similar Homes rising steadily on the facts they miss, and the
  user has seen a search with few Matches in ChatGPT.
- **Since this brief.** Feature 5 sends up to 50 Matches to the widget for "Show more", but Similar Homes still fill
  only the places the Matches leave in the first 10 (`matchHomes`), so the new order covers at most those 10 unless the
  interview widens it.

## Shipped

| Feature | Spec | What it delivers toward the vision | Shortcut debt left |
|---|---|---|---|
| 1 Walking skeleton (2026-12-20) | #1 | The whole pipe works in ChatGPT (end-state 3, 4): a `search_homes` MCP tool returns fixture Homes for sale and for rent, shown inline as Home Cards in the Harbor palette that follow ChatGPT's light or dark theme, honest about unknown facts. Bad records are skipped and counted, and each call is logged without the request. The Redfin button moved to #2 | `src/server/create-server.ts`: fixture data and no filtering, until #3 and #4. `src/server/main.ts`: fixture Listings, until #3's RentCast adapter. `src/widget/home-cards.tsx`: a house icon instead of a photo or map, until #3 |
| 3 Live listings (2026-12-25) | #11 | Real homes in ChatGPT (open decision "Data source", end-state 4): RentCast Listings for sale and for rent in Austin, TX and San Francisco, CA, served from cached **Snapshots** that expire after 14 days, under a cap of 45 RentCast requests in 31 days, with stale results and their age shown when a refresh fails. Each Home Card shows a map of its Home, served through our own server so the Geoapify key stays private. Pays off feature 1's fixture Listings and house icon | `src/server/create-server.ts:159`: no filtering yet, until #4 turns the query into criteria. `src/homes/rentcast-snapshots.ts:96`: two simultaneous first searches of a city both fetch, until live fetching serves more than one person at a time. `src/homes/rentcast-snapshots.ts:150`: the request ledger assumes one process, until the fill script and a live server run together (then a lock file). `src/homes/cached-homes.ts:13`: every map request re-reads the cached Listings, until map requests get frequent. `src/maps/geoapify-maps.ts:127`: two simultaneous first requests for one map both fetch it, until one map is requested by many cards at once |
| 4 Visible filters and match reasons (2026-12-26) | #22 | The core promise (end-state 2, 4; principles "Visible criteria", "Every result explains itself", "Honest about gaps"): ChatGPT turns the request into typed **Criteria** (city, ZIPs, Status, price, beds, baths, square feet, property type), each a **Must-have** or a **Nice-to-have**, with a **Wish** inside a need ("3+ beds, ideally 4"), and translates vague words such as "the Domain" or "a big house" into them. Code checks the Criteria against the person's words, then matches and ranks every cached Home. Chips show what was applied, and dashed "Can't check" chips show what wasn't. When fewer than 10 Homes match, **Similar Homes** fill the places, tagged "Similar" beside "Good match" Matches. Every card lists every Criterion as met, missed with the Home's own fact, or unknown. This replaces end-state 4's "at most two" bullets, by the user's decision; the vision's wording is theirs to update. Per-chat memory says what changed since the last search and gives "cheaper" a price, and a headline fact and the data's age sit above the cards. Pays off feature 3's "no filtering yet" shortcut | `src/server/chat-memory.ts:41`: chat memory lives in one process and is lost on restart, until the app runs on more than one server. `src/server/chat-memory.ts:49`: every search sweeps all chats, until there are thousands. Still open from #3: `src/homes/rentcast-snapshots.ts:104` and `:158`, `src/homes/cached-homes.ts:13`, `src/maps/geoapify-maps.ts:127` |
| 11 Rebuild the widget on change (2026-12-27) | #45 | Development tooling that makes every ChatGPT hand check trustworthy: while `npm run dev` runs, a widget change rebuilds on save and the server reads the bundle on each request, so it shows by the next search with no restart (Chat Memory survives) and no Refresh, as the user's hand check found. Each build keeps its fingerprinted address, and every older `home-cards-*` address gets the newest build. While the widget has a syntax error, requests fail until the next good save (spec #45 Plan Changes, Q7). Closes FOLLOWUPS row 29 | `src/server/main.ts:15`: esbuild rewrites the bundle in place, so a request during a write can read part of it, until this serves anyone but the developer. Still open from #3 and #4: `src/homes/rentcast-snapshots.ts:104` and `:158`, `src/homes/cached-homes.ts:13`, `src/maps/geoapify-maps.ts:127`, `src/server/chat-memory.ts:41` and `:49` |
| 5 Side panel and refine by talking (2026-12-27) | #49 | Results open side by side with the chat, and the search can be refined in the panel or by talking (end-state 1, 3, 5; principles "Visible criteria", "Every result explains itself"). Every search opens in ChatGPT's side panel as the **Results Panel** by itself, and an earlier search drops back into the chat as its carousel (ADR 0004). The panel holds a title written from the must-haves with the count at its right; its own search bar, which sends the person's words to ChatGPT; the **Chips**, with "All filters" opening the **Criteria Editor** (Required and Bonus); a grid of one to three columns of wide Home Cards; "Show more" up to 50; and a note with the coverage and the data's age. A chip's × or the editor refines in place through a widget-only tool and tells the model what changed. Every search has one Status (ADR 0005). A new search's handover shows only "Opening results…" in the chat, and maps are a third of the size and kept by the browser. Absorbs FOLLOWUPS rows 7, 10 and 19, and roadmap #15. The #65 hand check of a chat refinement with its timing marks is still to run | New: `src/widget/widget.tsx:10`: the side panel's age fallback lets two searches under a minute apart, then a restart, both ask, until ChatGPT ever sends a call without ids. Still open from #3, #4 and #11: `src/homes/rentcast-snapshots.ts:104` and `:158`, `src/homes/cached-homes.ts:13` (its "10 cards a search" is now up to 50, 10 at a time; 10 lookups measured at 73 ms), `src/maps/geoapify-maps.ts:144`, `src/server/chat-memory.ts:48` and `:57`, `src/server/main.ts:15` |
| 2 Open one Home (2026-12-27) | #68 | A Home Card's one button opens exactly that Home, and a closer look at it inside the app (end-state 6, 7; open decision "Redfin handoff"). Every Home Card, in the grid, the carousel and the **Quick Look**, has "See property on Zillow", which opens that Home's own zillow.com page through `openLink` with no safety dialog. The link is built from its address in one **Handoff Target** module. Clicking a card in the **Results Panel** opens the Quick Look: the search's Homes as a compact list, with Back keeping the grid as it was, "Home n of N" arrows across Matches and **Similar Homes**, a larger map, RentCast's facts with every gap shown as "unknown", and the Listing status. Below 720 px only the open Home shows. ChatGPT is told which Home is open, together with any panel **Refinement**. Once a Home has stayed open for half a second, `zillow_listing` asks SerpApi's Zillow lookup for its listing photos and description (ADR 0006). Answers are cached for 14 days, capped at 200 requests in 31 days, with an off switch and no more requests after a failure. The photos show as a gallery with "n / N", swipe and a Map tab, and the first photo then shows on that Home's cards. "Ask ChatGPT about it" sends three questions as the person's own messages, Redfin being reached only by their own question. Absorbs FOLLOWUPS rows 1 and 14. Still the owner's to resolve in the vision: "No scraping" against SerpApi's photos, and end-state 6's Redfin handoff and button words | New: `src/photos/serpapi-photos.ts:159`: two opens of one Home at once both fetch it, until many people open the same Home together. Moved: the request ledger, now shared by RentCast and SerpApi, is `src/cache/api-cache.ts:48` (was `src/homes/rentcast-snapshots.ts:158`): one process only, until the fill script and a live server run together (then a lock file). Widened: `src/homes/cached-homes.ts:22` now also parses every cached Listing twice per Quick Look step (11 to 18 ms warm on Austin), until `open_home`'s log shows it slow or more cities are cached. Still open from #3, #4, #11 and #5: `src/homes/rentcast-snapshots.ts:100`, `src/maps/geoapify-maps.ts:158`, `src/server/chat-memory.ts:48` and `:57`, `src/server/main.ts:16`, `src/widget/widget.tsx:12` |
| 6 Places in your life (2026-12-27) | #82 | Homes filtered by the person's life, not only the house (the first point of "What makes it different"; end-state 2, 4; Filters "Lifestyle and neighborhood"). Up to 5 **Commute Locations** in one search, by chat or with "+ Add commute location", each with its own **Chip** ("≤ 25 min to office") and its own line on every card ("✓ 22 min to office"), by car. **Everyday Places**: the closest gym, grocery store, school or laundry in miles by road, named when the data has a name ("✓ Gym 0.2 mi · Planet Fitness"), worked out in the background so no search waits. Whatever can't be worked out is a "Can't check" Chip or "unknown" while the rest still matches. Addresses stay in memory for 24 hours and never reach a file or a log, and the travel-time service gets coordinates only (ADR 0007). "Bonus" now reads "Preferred", and "kid-friendly" becomes Preferred Criteria. Absorbs roadmap #7 and FOLLOWUPS rows 18 (in a small form) and 34. The owner's hand check found real Homes by an office drive, a second place and a gym together. Not tried live: a landmark such as "UT Austin" as the address, "kid-friendly", and San Francisco, which has no cached Homes. Still the owner's to resolve in the vision: its filter list names parks and transit (FOLLOWUPS rows 37, 38) | New: `src/places/commutes.ts:75`: addresses and drives live in one process, until the app runs on more than one server. `src/places/commutes.ts:141`: one travel-times request covers up to 700 Homes with 5 Commute Locations, until a city's Listings are paged. `src/places/everyday-places.ts:88`: the spots of Homes long gone stay in a city's distances file, until it passes a few MB. Still open: `src/cache/api-cache.ts:57`, `src/homes/cached-homes.ts:22`, `src/homes/rentcast-snapshots.ts:100`, `src/maps/geoapify-maps.ts:158`, `src/photos/serpapi-photos.ts:162`, `src/server/chat-memory.ts:48` and `:57`, `src/server/main.ts:19`, `src/widget/widget.tsx:12` |
| 16 A map of the results in the chat (2026-12-27) | #89 | The chat shows where the Homes are while the panel shows what they are (end-state 3, 5; principle "The model understands, code decides"). After a search, one **Results Map** above ChatGPT's message pins the 10 Homes the **Results Panel** loaded last, over a street picture, each with its price: a **Match** edged green, a **Similar Home** orange, like the Home Cards' tags. Homes too close to read apart share a pin such as "6 homes", which lists their prices. "Show more" and a **Refinement** in the panel move the pins, and after a reload the panel and the map both keep the refined search. One set of Homes costs one Geoapify picture, kept for 14 days. Absorbs FOLLOWUPS rows 33 and 35. The owner checked a search, "Show more", grouped pins, dark mode, a Refinement and a reload in ChatGPT. Not checked there: light mode and a phone-width chat. Still the owner's to resolve in the vision: its palette line, which allows our color only on accents, against the green and orange | None new. Paid off: two requests at once for one map now share a single fetch (was `src/maps/geoapify-maps.ts:158`). Still open: `src/cache/api-cache.ts:57`, `src/homes/cached-homes.ts:22`, `src/homes/rentcast-snapshots.ts:100`, `src/photos/serpapi-photos.ts:162`, `src/places/commutes.ts:75` and `:141`, `src/places/everyday-places.ts:88`, `src/server/chat-memory.ts:65` and `:74`, `src/server/main.ts:20`, `src/widget/widget.tsx:13` |
