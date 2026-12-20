# Follow-ups

Decisions and ideas that came up during a feature but are **not part of it**. Nothing here gets built until it is
promoted into `docs/ROADMAP.md` and started with `/start-feature`.

Agents append rows; the user sets the status. `/start-feature` and `/finish-feature` read this file.

**Status:** `next` (start it after the current feature) · `bookmarked` (wanted, not scheduled) · `later` (maybe
someday) · `dropped` (decided against, kept for the record) · `promoted` (moved into the roadmap).

| # | Follow-up | Raised during | Why it is not in that feature | Status |
|---|---|---|---|---|
| 1 | Roadmap #2: add the Home Card's one button and each Home's `detailsUrl`, using the handoff the spike proves (see row 14). The walking skeleton ships cards without the button | #1 Walking skeleton (ticket #5, moved) | Whether ChatGPT opens Redfin's app is the spike's open question, and no link to one exact home works on fixture addresses | — |
| 2 | Roadmap #3: replace the fixture Listings (`tests/fixtures/rentcast/austin-sale.json` and `austin-rental.json`, read by the dev server) with the RentCast adapter and its cache; keep only `Active` listings, since the parser maps every sale record to for sale and ignores RentCast's `status` | #1 Walking skeleton | The skeleton makes zero API calls | — |
| 3 | Roadmap #3: set `search_homes` to `openWorldHint: true`, and once Listings are real drop the model's text "N sample homes. No filters are applied yet: these are fixture listings, not real homes." and the widget's "N sample homes" count label | #1 Walking skeleton | True only while the data is fixtures | — |
| 4 | Roadmap #3: replace the Harbor-tinted house-icon tile with a map of the Home's location on cards with no photo | #1 Walking skeleton | A map needs a tile provider and its CSP domains | — |
| 5 | Roadmap #4: use `query` to build typed criteria and filter Homes; until then the tool echoes it and filters nothing | #1 Walking skeleton | Turning words into criteria is feature 4's core work | — |
| 6 | Roadmap #4: fill each Home's Match Reasons and always show the line, so every result explains itself; the skeleton hides the empty line | #1 Walking skeleton | Nothing is matched before criteria exist | — |
| 7 | Roadmap #5: add the fullscreen side panel with the two-column grid; the skeleton shows only an inline carousel | #1 Walking skeleton | The side panel is feature 5 | — |
| 8 | Before the demo (with #5 or #6): a deployed server URL in place of the ngrok dev tunnel, and the full demo README beyond the "Run it in ChatGPT" section | #1 Walking skeleton | The skeleton only needs to run on the developer's machine | — |
| 9 | Roadmap #9: widen Status beyond for sale and for rent to sold and off-market | #1 Walking skeleton | RentCast Listings only carry for-sale and for-rent Homes | — |
| 10 | Roadmap #5: text typed into the widget's own search bar is sent to ChatGPT as a chat message so the model parses it and calls `search_homes` (one parser, no LLM key of our own), not parsed by our own server-side LLM call | #1 Walking skeleton | No in-app search bar exists before feature 5 | — |
| 11 | Roadmap #3: cache with an expiry. When the criteria map to a provider request already in the cache and not expired, serve the cache; when the request is new or expired, query the provider; when that call fails, serve the expired copy with its age. To settle at #3: the expiry length; caching broad per-city requests (`limit=500`) and filtering in code so new criteria rarely need a new request; and a monthly request cap in the running app, since the user's `allow api` gate covers only requests Claude sends during development | #1 Walking skeleton | The skeleton makes no provider requests | — |
| 12 | Roadmap #4: give Home's id, price and square feet their own branded types (CODING_STANDARDS §3) | #1 Walking skeleton, review of #2 | Nothing computes with these values until #4 filters by price and size; branding now only adds casts to test fixtures | — |
| 13 | Roadmap #4: stop ChatGPT filtering Homes in its own reply. Seen in #2's ChatGPT check: with no filters applied by code, the model said it "found 6 matching sample properties", listed 5 and drew its own empty map. `search_homes` should return the applied criteria with the matched Homes, and its description and result text should tell the model not to re-filter or re-list the Homes the widget shows | #1 Walking skeleton, ChatGPT check of #2 | Needs the typed criteria and code-side matching that #4 builds | — |
| 14 | Roadmap #2 widens from "Redfin handoff" to "open one Home". Research and prove, with real addresses: asking Redfin's or Zillow's app in ChatGPT to show one Home; per-home links to Redfin and Zillow (both key home pages by their own home ids or address paths, so check how to reach one from an address without scraping); which photo sources we are allowed to use; and, if none works, building our own property page (vision end-state 7) with photos we may show. Every option must open exactly one Home, never a list | #1 Walking skeleton (ticket #5, moved) | A spike's job, and it needs real addresses from roadmap #3 to show anything working | — |
