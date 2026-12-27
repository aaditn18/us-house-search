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
promoted 16 to follow 6, so the order is 2, 6, 16, 12, 13, 14, then 8 to 10. Features 2 and 6
shipped the same day, so 16 is next.

| # | Feature | Serves (vision section) | What it delivers | Why in this order | External APIs |
|---|---|---|---|---|---|
| 16 | A map of the results in the chat (FOLLOWUPS row 35), promoted by the user on 2026-12-27 | End-state 3 ("a short version of the card appears in the chat itself") and 5 | One map right above ChatGPT's message while the Results Panel holds the side panel, with price pins for the grid's first 10 Homes, crowded pins grouped as "6 homes", and no map when there are no Homes; a Refinement in the panel updates it | Next. The user's order on 2026-12-27: right after 6, which has shipped. Its spec (#89) is already filed. The spike proved the map and the panel show together | Geoapify static maps on the free plan, one picture per new set of Homes, cached |
| 12 | A smarter order for Similar Homes (FOLLOWUPS row 30), promoted by the user on 2026-12-26 | End-state 4; principle "Every result explains itself" | As the person scrolls, each fact they miss on (price, beds, baths, square feet) rises steadily, such as prices climbing from just over the max, in place of feature 4's turns across kinds of miss | The user's order on 2026-12-27: after 5, 2 and 6. It reverses feature 4's approved turn order, so the design interview settles what replaces it | None (cached listings) |
| 13 | More location and other Criteria (FOLLOWUPS row 26), promoted by the user on 2026-12-26 | End-state 2; Filters "Location" | A neighborhood (which needs geocoding, since RentCast Listings carry none), later draw-on-map, and other filters from the vision's list not already scheduled in features 6 to 10. "Within X mi of an address" came back from 6 on 2026-12-27 | The user's order on 2026-12-27: after 12. It widens what a person can ask for with feature 4's Criteria machinery | A geocoding API (Geoapify's is one option), cached, each request with the user's permission |
| 14 | Automated model eval (FOLLOWUPS row 27), promoted by the user on 2026-12-26 | End-state 2 ("the prompt becomes filters") | Send feature 4's 25 test prompts to a model that fills `search_homes`'s schema, and compare what it fills in with the expected Criteria, so a change to the tool description is measured, not guessed | The user's order on 2026-12-27: after 13 | An OpenAI model, which needs a key in `.env.example` and a new provider in the hooks' API permissions (`unlock harness`) |
| 8 | Home details and money filters | Filters "Home details", "Money" | Lot size, year built, HOA, pool, garage and similar from property records; estimated monthly cost (computed in code), price per sq ft, tax, rent estimate | Widens the criteria people can type, each one honest about gaps | RentCast property records and estimates |
| 9 | Sold, off-market and investor | Filters "Core status", "Off-market and investor" | Recently sold and off-market homes in the same search; last sale, years owned, estimated equity, owner-occupied or absentee | Completes "every home, not only listings" for investors | RentCast property records |
| 10 | Location risk and property view | Filters "Location risk"; End-state 7 | Flood zone (FEMA) and other risk chips; a property view with history, estimates, monthly cost, commute and nearby places | Deepest data, least needed for the core demo | FEMA flood data, others to be chosen |

Before the demo: a short README and demo script, a deployed server URL the interviewer can add in ChatGPT, and a
check against ChatGPT's app design guidelines. Features 5 and 6 left them out (specs #49 and #82, Out of Scope), so
they still need a slot of their own.

## Decisions to settle at each feature's start

These are listed here so they are not forgotten; each is settled in that feature's design interview.

| Feature | Decision |
|---|---|
| 10 | School ratings source, since free ratings data is scarce |

## Brief for feature 16, a map of the results in the chat (next)

Read this at `/start-feature map in chat`, together with `docs/VISION.md`, FOLLOWUPS row 35, ADR 0004 and `CLAUDE.md`.

- **Goal.** The chat shows where the grid's first 10 Homes are, on one map right above ChatGPT's message, while the
  **Results Panel** stays in the side panel. With 1 to 9 Homes the map shows that many; with none there is no map.
- **Decided by the user on 2026-12-27.** A second tool that ChatGPT calls after `search_homes` shows the map in its own
  widget. Pins show prices, and pins too close to read share one, such as "6 homes", which lists its Homes when
  clicked. It must be free and load fast. The user approved the look of the Geoapify picture and the grouped pins.
- **Proved by the spike.** `SPIKE-map-beside-panel.md` and `spike-map-beside-panel/`, in the folder above this repo:
  map and panel together in 6 of 6 searches with Homes, no map in the one search without, and a **Refinement** in the
  panel reaching the map through `BroadcastChannel`. The map came 3 to 4 s after the grid.
- **To build on.** One Geoapify static map fitted to the Homes, with the pins drawn by the widget. A new picture took
  5 s, so fetch it during `search_homes` and show the pins first. After a reload the map asks the server for the
  current Homes.
- **Follow-ups this feature absorbs.** Rows 33 and 35.
- **Settled in the design interview (2026-12-27).** These win over the points above and FOLLOWUPS row 35 where they
  differ.
  - The map pins the 10 Homes the grid loaded last: "Show more" replaces the pins with the next 10.
  - Clicking a group lists the price of each Home in it. No pin opens the **Quick Look** or anything else in the panel.
  - A **Match**'s pin is green and a **Similar Home**'s is orange.
  - One light street picture in both themes; the price lists and text follow ChatGPT's theme.
  - A **Refinement** that leaves no Homes turns the map into one line, "No homes to map for the search in the panel."
  - Only the newest search's map follows the panel; an earlier one keeps the last Homes it showed.
  - After a reload, the map and the panel both show the refined search (absorbs FOLLOWUPS row 33). After a server
    restart, both fall back to the original search.
  - Pins show at once on a plain background and the streets fill in behind them; if the picture fails, the pins stay
    with "Street map unavailable".
  - The map tool takes no arguments: the server reads the chat's newest search from **Chat Memory**, and a chat ChatGPT
    sends no id for gets no map.
  - It is called the **Results Map**. A line above it says which Homes it pins, such as "Homes 11–20 of 50", and a small
    "Good match / Similar" key sits under it. Scrolling the grid back up doesn't bring earlier pins back.
  - The **Home Cards**' "Good match" and "Similar" tags take the same green and orange outlines. The vision's palette
    line is the user's to update.
  - A group is green if it holds at least one Match. Its list shows each price in green or orange, with no dot. A price
    is never the color of a pin it sits with: beside a pin it is black, and only a price with no pin is colored.
  - A pin is a white bubble in both themes, with a black price (or "6 homes") and a green or orange border and pointer.
    Pins use short prices, such as "$395K" or "$2,400/mo"; a group's list shows full prices, in darker shades of green
    and orange in light mode and lighter ones in dark mode, so they stay readable.
  - The map tool tells ChatGPT the map is already on screen, so its reply draws no map and lists no Homes. A search
    ChatGPT doesn't call the tool for has no map.
  - Building starts after tickets #72 to #74 merge, on a branch from the updated `main`.
  - Only groups are clickable. The list opens over the map and closes with a click elsewhere or Escape.
  - Where ChatGPT offers no side panel, the map still shows, with the carousel's 10 Homes.
  - No new cap on Geoapify pictures; saved ones are deleted after 14 days.
  - After a reload, the grid and the map both return to the first 10 Homes, even after "Show more".
- **External APIs.** Geoapify, each request with the user's permission.
- **Done when.** `npm run check` is green, and the user has seen the map and the panel agree in ChatGPT, after a search
  and after a Refinement.

## Brief for feature 12, a smarter order for Similar Homes (after 16)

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
