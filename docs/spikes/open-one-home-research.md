# Research plan: open one Home, with its photos

Feature 2 (roadmap #2), design interview, 2026-12-27. This file lists the research to do before any prototype is
built, what each part must answer, and which prototype it feeds. The findings are in the sections after the tables,
and the spike's answers are in `docs/spikes/open-one-home.md`.

## What we need to find out

1. **Photos first.** How a **Home Card** can show the Home's own photo in place of the map, or, failing that, how a
   click on a card can open the Home's details with every photo to swipe through.
2. **Open exactly one Home.** Which **Handoff** opens that one Home, never a list: another app in ChatGPT, a link to
   one home on a listing site, or our own view of the Home in the **Results Panel**.
3. **Where it opens.** In the chat, in our side panel, or in the person's browser, and how many clicks it costs.

## Rules the research works within

- `docs/VISION.md` principles: "No scraping. Only APIs and data we are allowed to use", and out of scope "Writing
  our own listing photos or scraping them from other sites". The owner asked on 2026-12-27 for scraping to be
  researched and prototyped once (P6) as a fallback that is not ideal; the vision is the owner's to update.
  P6 stays on its throwaway branch, and its live request needs the site added to the hooks (`unlock harness`) and
  the owner's permission.
- "Swappable providers": a photo source and the **Handoff Target** each sit behind one interface.
- RentCast **Listings** carry no photos. They do carry `mlsName` and `mlsNumber` (some `mlsName` values are
  "Zillow", with a hashed `mlsNumber`), `formattedAddress`, `addressLine2` for units, and latitude and longitude.
- Every request a prototype sends to a new provider needs that provider added to the hooks' API permissions
  (`unlock harness`) and the owner's `allow <provider> <n>`. Desk research (reading docs, terms and prices) sends
  nothing from the app.
- The widget runs in ChatGPT's sandbox: images load only from domains in its CSP `resourceDomains`, and frames only
  from `frameDomains`.

## Tracks

| # | Track | Questions to answer | Feeds | Findings |
|---|---|---|---|---|
| A | Other apps in ChatGPT | Which home apps exist in ChatGPT (Redfin since 2026-02-06, Zillow since 2025-10, Realtor.com, Homes.com, others)? What do their tool descriptions and widgets show for one address: one home with photos, or a list? Can a widget tell whether the person has connected one? What happens when they haven't? Does their widget take ChatGPT's side panel from our Results Panel, and does ChatGPT then call `search_homes` again? | P1 | |
| B | Links to one home | For Zillow (`/homes/<address>_rb/`), Realtor.com, Homes.com, Trulia and Redfin: is there a documented or stable address-only link that lands on the one home, unit included, for sale and for rent? Can Redfin's numeric id be reached by any allowed means? Does `openai/widgetCSP.redirect_domains` skip ChatGPT's "Open external link?" dialog, and what does its added `?redirectUrl=` do to each site? | P2 | |
| C | Embedding a listing site in our panel | Do Zillow, Redfin and Realtor.com allow framing (`X-Frame-Options`, CSP `frame-ancestors`)? Does ChatGPT allow `frameDomains`, and what does its app review say about frames? Do any of them offer an embeddable widget or partner embed? | P3 | |
| D | Photo sources we may use | **Listing photos:** MLS and IDX feeds (who may get them: a broker licence?), RESO Web API vendors (Bridge, Trestle, Spark, SimplyRETS, Repliers), Realtor.com or Zillow partner APIs; their display, caching and attribution terms, cost, free tier, and Austin coverage. **Street-level and aerial:** Google Street View Static (terms, free monthly use, caching), Mapillary (licence, coverage), satellite tiles (Esri, Mapbox, Geoapify). For each: does it show *this* Home, can the widget load it under the CSP, and what does one card cost | P4, P5 | See **Findings: D** below |
| E | Scraping, as a fallback | Which sites hold photos (and extra facts) for one address: Zillow, Redfin, Realtor.com, Homes.com, Trulia, Apartments.com and Zumper for rentals, Movoto, Compass, the Austin MLS's public sites (Unlock MLS, ABoR), brokers' IDX sites. For each: how one address reaches its page, where the photos and facts sit in it (page data, JSON in the page, an image CDN), bot protection, terms of use and robots.txt. Also US case law (hiQ v. LinkedIn, Meta v. Bright Data), the copyright in listing photos (the photographer's or broker's), and "Zillow API" resellers that scrape for you. Picks the site P6 scrapes once | P6, owner's decision | |
| F | Our own view of one Home in the panel | How a card click opens one Home inside the Results Panel without a new widget (as a Refinement does today), with the photo gallery on the left and the Home's facts on the right; a swipeable gallery in the widget (touch, keys, lazy loading); how it lays out when the panel is narrow; what ChatGPT's app design guidelines say about galleries and detail views; how the person gets back to the grid. The facts come first from RentCast: address and unit, county, Status, price, Property Type, beds, baths, square feet, lot size, year built, HOA fee, listing type (standard, new construction, foreclosure), listed date, days on market, the price and listing history, MLS name and number, and the listing agent and office; then any facts a source from D or E adds | P5 | |

## Prototypes the research feeds

All of them are one spike ticket, by the owner's choice: throwaway code on a `prototype/open-one-home` branch, built
in the `build` phase, and checked by the owner in ChatGPT on the six test Homes below.

| # | Prototype | Answers |
|---|---|---|
| P1 | Widget chat messages asking Redfin's app, then Zillow's app (and any other from track A), to show one address | Does another app open exactly one Home, with photos? Where does it open, and what happens to our panel? |
| P2 | `openLink` to each address-only link from track B, with and without `redirect_domains` | Does the link land on the one Home, and does `redirect_domains` skip the dialog? |
| P3 | A listing site framed in our side panel, only if track C finds one that allows it | Can the Home open in place, in our panel? |
| P4 | A card showing a photo from the best allowed source in place of the map | Is the photo of this Home, and does it load inside ChatGPT? |
| P5 | Our own view of one Home in the Results Panel: swipeable gallery on the left, the Home's facts on the right | Does a card click open one Home with all its photos and facts, and does it feel right? |
| P6 | Scrape one test Home's page once, from the site track E picks, and show its photos in P4's card and P5's view | What scraping would give (photos, extra facts), how fragile it is, and whether it is worth keeping as a fallback |

## Test Homes and the pass rule

- Six real Austin Homes from the cached **Snapshots** (no request): two single-family homes for sale, a condo with a
  unit number for sale, a townhouse for sale, and two rentals, one with a unit number.
- A **Handoff** passes only if all six open that Home's own page or a single-home view, with the right unit. A search
  list, the wrong unit, a "no results" page or a question back to the person fails it. One extra confirm click is
  noted, not failed.
- A photo source passes on a Home when the picture shows that Home (for street-level imagery, its front).

## Findings: A to C, handoffs (desk research, 2026-12-27)

Labels: **documented** (the source's own docs or terms), **reported** (a third party), **unknown**.

- **Home apps in ChatGPT:** Zillow (2025-10-06), Redfin (2026-02-06), Zumper (2026-02) and Apartments.com (2026-08),
  all documented; Realtor.com (2026-03-30, a listing preview that sends people to realtor.com), reported. No
  Homes.com app found.
- **Zillow's one-address tool is for off-market homes only.** Zillow's MCP server, as Claude's Zillow connector
  loads it, describes `zillow_property_details_by_address_or_name` as "CURRENTLY SUPPORTS OFF-MARKET PROPERTIES ONLY",
  with no widget for them; its search tool returns lists with photos and a map (documented for that connector;
  whether ChatGPT's Zillow app is the same server is unknown). Nothing says Redfin's app opens one address (unknown).
- **OpenAI's app rules work against asking another app.** Submission guideline 6.2a: "Do not instruct the model to
  invoke another plugin or connector"; 3.4: an app must not steer how the model picks other apps (documented,
  developers.openai.com/apps-sdk/app-submission-guidelines). A widget can't tell which apps the person connected
  (documented by absence). A widget's chat message often fails to start tools even in its own app (reported).
- **No address-only link is documented on any site.** Zillow's stable page is `/homedetails/<slug>/<zpid>_zpid/`;
  `/homes/<address>_rb/` is reported to redirect to it, not shown for units or rentals. Trulia, Realtor.com, Homes.com
  and Redfin all key their home pages by their own ids (reported). Redfin's terms forbid automated querying and
  scraping (documented, §2.3.5, §2.9.4).
- **`redirect_domains`** lives only under the legacy `_meta["openai/widgetCSP"]`, not `_meta.ui.csp`; ChatGPT adds
  `?redirectUrl=…` to those links unless `openExternal` passes `redirectUrl: false` (documented). Developers report
  the "Check this link is safe" dialog is skipped once the domain is in `openai/widgetCSP` and the link opens with
  `openExternal` (reported). Whether MCP Apps' `openLink` acts the same in ChatGPT is unknown.
- **Framing a listing site can't work:** a framed page must allow ChatGPT and the widget sandbox in its
  `frame-ancestors`, which listing sites don't; third-party frames need a justification and extra review
  (documented, developers.openai.com/apps-sdk/mcp-apps-in-chatgpt). A page from our own server's domain may be framed.
  No official one-listing embed or partner deep link exists at Zillow, Redfin or Realtor.com (reported).
- **Guidelines 3.5a to c forbid scraping external sites without permission and "unofficial connectors"**
  (documented), so P6 could not ship in an app submitted to OpenAI.

## Findings: D, photo sources (desk research, 2026-12-27)

- **Only an MLS licence gives every photo of the exact Home, and it needs a broker.** Unlock MLS (Austin) licenses
  data only with "at least one active Unlock MLS subscriber ready to sign up", delivered through MLS Grid, Trestle or
  Bridge (documented, unlockmls.com/data-licensing). SFAR (San Francisco) needs an onboarding form and a Data License
  Agreement, through Bridge since 2024 (reported). MLS Grid's photo URLs must not be used in an app, so the photos
  would be ours to host (documented, docs.mlsgrid.com). Bridge is invite-only (documented). Spark costs $50 a month
  per MLS plus the MLS's fee (documented). RentCast has no photo field on any plan (documented).
- **Sample listings with real photo sets, no licence:** Repliers gives an instant key with a sandbox of sample MLS
  data. Live data costs about $199 a month per MLS, needs MLS approval, and Repliers has a reported partnership with
  Unlock MLS (documented, docs.repliers.io; reported, HousingWire). SimplyRETS has a public demo login with sample
  Homes (documented). Both show sample Homes, never our Austin Homes.
- **Google Street View Static** shows the front of most addresses from the street, which may be the wrong house or
  blocked by trees, and only the building for a unit. It costs $7 per 1,000 after 10,000 free a month. Its metadata
  check (is there a panorama here?) is free (documented). Only `pano_id` may be cached. Images may not be stored or
  rehosted (Maps Platform Terms 3.2.3(a)), and Google's attribution must show. **3.2.3(e) forbids "display Street View
  imagery and non-Google Maps on the same screen"**, so a Street View photo can't sit beside our Geoapify maps
  (documented, cloud.google.com/maps-platform/terms, checked on 2026-12-27).
- **Mapillary**: free, CC BY-SA with credit to each photographer, and image links expire. Residential Austin coverage
  is unknown (documented; expiry reported).
- **Aerial:** Mapbox Static Images shows the exact roof, 50,000 free a month, then $1 per 1,000; whether its satellite
  style works there is unverified. Esri World Imagery needs a "Powered by Esri" credit. Google satellite has the same
  terms as Street View. Geoapify has no satellite style (reported). Apple Look Around has no static image (documented),
  and Bing's static imagery is closing (documented).
- **Loading in the widget:** each image domain goes in the CSP's `resourceDomains`, unless our server proxies it as it
  does Geoapify maps. Google's terms rule out a proxy that stores images.

## Findings: E, scraping (desk research, 2026-12-27)

- **Where the photos sit (all reported by scraper writers):**
  - **Zillow:** in `__NEXT_DATA__` on `/homedetails/…_zpid/`, served from `photos.zillowstatic.com`. Behind PerimeterX (HUMAN) and Cloudflare.
  - **Redfin:** an address reaches its `/home/<id>` page through `/stingray/do/location-autocomplete`. Photos sit in the page, on `ssl.cdn-redfin.com`. Rentals go through a separate private API. Behind Cloudflare.
  - **Realtor.com:** in `__NEXT_DATA__`, on `ap.rdcpix.com`. Behind Akamai or Kasada.
  - **Homes.com and Apartments.com (CoStar):** behind Akamai.
  - **Movoto:** behind PerimeterX.
  - **Zumper, the Austin MLS's public site and brokers' IDX sites:** unknown.
- **Terms:**
  - **Redfin:** §2.3.5 forbids automated crawling or querying (documented), and its robots.txt disallows `/stingray/` (reported).
  - **Zillow and Realtor.com:** both forbid automated collection (reported).
  - **CoStar:** sued Zillow in July 2025 over about 47,000 photos (documented).
  - **OpenAI:** guidelines 3.5a and c forbid scraping without permission and getting around access controls (documented).
- **Law in brief:**
  - **hiQ v. LinkedIn:** public pages are likely not "without authorization" under the CFAA, but hiQ lost on breach of LinkedIn's user agreement and settled for $500k (documented, then reported).
  - **Meta v. Bright Data (2024):** logged-off scraping of public data didn't breach Meta's terms (reported).
  - **The real risk is photo copyright:** VHT v. Zillow ended with about $1.9M, one award for each of roughly 2,700 photos (documented).
  - **Hotlinking** (showing an image from the site's own server) is protected in the Ninth Circuit, but a New York court rejected that rule in 2018 (reported).
- **Resellers that scrape for you:**
  - **SerpApi's Zillow Property API:** takes one `address`, `zpid` or `lot_id` and returns `images[]`, floor plans, and price and tax history. 250 free searches a month, then $25 per 1,000. It calls itself a scraper (documented, serpapi.com/zillow-property-api).
  - **Apify actors:** about $1 to $4 per 1,000 homes. They scrape too (reported).
- **The single P6 scrape:**
  - **SerpApi's Zillow address lookup** is one documented request, and we would get around no bot wall ourselves.
  - **Redfin directly** is the runner-up: two requests, against its terms and its robots.txt.
  - Either way, the photos are shown from the site's own servers and never copied, and the one response is cached under `.cache/api/`.

## Findings: F, our own view of one Home (desk research, 2026-12-27)

- **Opening a Home:** a view state inside the Results Panel's widget (the open Home, or none for the grid). A card
  click opens it. "Back to results" and Escape return to the grid, keeping "Show more", the scroll position, and focus
  on the card. Photos and extra facts load through a widget-only tool, as `refine_search` does, and
  `updateModelContext` tells the model which Home is open. No browser history (`pushState`): ChatGPT's back button is
  undocumented. ChatGPT's composer covers the bottom of fullscreen, so no controls go there. The open Home is lost when
  the widget restarts.
- **OpenAI's guidelines:** fullscreen is for "browsing detailed content (for example, real estate listings)". Carousel
  items "should always include an image". Imagery keeps fixed aspect ratios, with alt text. Nothing is said about
  galleries (documented, developers.openai.com/apps-sdk/concepts/design-guidelines).
- **Gallery:** plain CSS scroll-snap does it: swipe and trackpad for free, previous and next buttons, arrow keys,
  an "n / N" counter, and lazy images after the first. A library adds little (reported). Each photo domain joins the
  CSP's `resourceDomains` (today only our own origin, `src/server/create-server.ts:228`).
- **Layout:** a container query on the view. The gallery and facts stack by default. From about 720 px, the gallery
  sits left (3 parts) and the facts right (2 parts, at least 280 px, sticky). Feature 5's panel measured 832 px. Facts
  sit in groups, each missing one shown as "unknown".
- **Open:** what a click does in an earlier search's inline carousel, since asking for the panel there takes it from
  the newest search (ADR 0004).

## Hand tests in Chrome (2026-12-27)

Run by Claude in the owner's Chrome, on the six test Homes. The screenshots are in `docs/spikes/open-one-home/`, named
`p1-…`, `p2-…` and `p4-…`.

| Test Home | Zillow `/homes/<address>_rb/` (P2) | Street View at its lat/lng (P4) |
|---|---|---|
| 2006 De Verne St, 78704 (single-family) | **One Home**, 70 photos with interiors (Zillow marks it off market) | The house, partly blurred, behind a car |
| 6301 Windslow Ct, 78723 (single-family) | **One Home**, 5 photos, a 3D tour and a floor plan | April 2013, from the corner; the house is far off |
| 222 West Ave, Unit 2304, 78701 (condo) | **One Home, right unit**, 14 photos | Someone's photo inside the building's gym |
| 11716 Norwegian Wood Dr, 78758 (townhouse) | **One Home**, 35 photos | A different street (Bittern Hollow) |
| 4909 Duval St, 78751 (rental) | **One Home**, 4 photos with interiors | The street, not aimed at the house |
| 3000 Duval St, Apt 303, 78705 (rental) | **One Home, right unit**, 24 photos | The building, from the street |

- **P2:** Zillow's address link passed on all six Homes, unit numbers included (`UNIT-2304`, `APT-303`), each
  redirecting to its `/homedetails/…_zpid/` page. Realtor.com's address search URL opened a list of 185 homes in the
  ZIP. Redfin answered with "Let's confirm you are human", so it was stopped there.
- **P4:** Street View showed the right house well on none of the six. The API's camera heading could aim better, but
  the 2013 picture, the wrong street and the gym photo can't be fixed. Interior photos exist only on the listing sites.
- **P1:** neither Zillow's nor Redfin's app is connected in the owner's ChatGPT. "Use Zillow to show me the home at
  6301 Windslow Ct…" and "Use Redfin to show me the home at 222 West Ave, Unit 2304…" were answered by ChatGPT's own
  web search:
  - **Zillow:** one Home's facts, an empty photo box, and "I couldn't verify a direct property-detail URL".
  - **Redfin:** the building's photos, a Redfin link for the unit, and "off market", while Zillow lists it for sale.
- **SerpApi law, checked on 2026-12-27:**
  - Google sued SerpApi in December 2025, claiming it got around Google's anti-scraping system. A judge dismissed the DMCA claims on 2026-07-20, and Google amended its complaint on 2026-08-10 (searchengineland.com, searchenginejournal.com).
  - Reddit's DMCA claims against SerpApi go on (2026-07-31).
  - SerpApi's "U.S. Legal Shield" covers collecting public data, not how the data is used, and only from its Production plan up, not the free plan (serpapi.com/us-legal-shield).
  - Whether `engine=zillow_property` returns photos is documented by one source and not by another. The spike answered it: yes, for all six test Homes
(`docs/spikes/open-one-home.md`, section 2).

## Design decisions (interview, 2026-12-27)

The owner settled these in the design interview (Q1 to Q34). Layout references are `docs/vision/open-one-home-quick-look.png`
and `docs/vision/Sample questions to ask ChatGPT about the home.png`.

- **Handoff:** the **Handoff Target** is zillow.com, and the button reads "See property on Zillow". It opens
  `zillow.com/homes/<address>_rb/` and appears on the **Quick Look**, on grid cards, and on carousel cards of earlier
  searches, but not on the compact cards. An earlier search's carousel cards get only this button, with no Quick Look
  (ADR 0004).
- **Redfin and other apps:** there is no handoff to another ChatGPT app. Redfin is reached only through the sample
  question "Can you open this house on Redfin?".
- **Quick Look:** clicking a grid card in the **Results Panel** turns the panel into two columns.
  - **Left:** compact cards with the picture, price, beds, baths, square feet and street, no **Match Reasons**, and
    the open Home highlighted.
  - **Right:** the Home: "Back to results"; "Home n of N" with previous and next arrows; the picture; the **Status**
    tag and listed date; price, address, beds, baths and square feet; "Why it matched"; a grid of facts; "See property
    on Zillow"; "Ask ChatGPT about it"; and Zillow's facts when SerpApi answers.
  - "Back to results" returns to the grid where the person left it. Below about 720 px only the Home shows.
  - The model is told which Home is open.
- **Pictures:** the map is the default everywhere.
  - Opening a Home sends one SerpApi `zillow_property` request through a widget-only tool. When it answers, the
    picture becomes a swipeable gallery of every photo, with an "n / N" counter and a Map tab.
  - Once a Home's photos are fetched, its cards show its first photo. No request is ever made only to fill a card.
  - When the request fails, hits the cap, or the Home has no photos, the picture is the map alone, with no error shown.
  - The rules for the SerpApi request (one per opened Home, a 14-day cache, at most 200 in 31 days, the
    `serpapi`/`none` setting) are in ADR 0006.
- **Facts:** RentCast's always show, each missing one as "unknown": property type, year built, lot, HOA, price per
  square foot, days on market, MLS, county, and the listing history. A "From Zillow" section adds only what RentCast
  lacks (the description, the tax history, schools, and Zillow's price history beyond RentCast's), and only when
  SerpApi answers. No fact shows twice.
- **Ask ChatGPT about it:** a label, then three question chips: "Can you open this house on Redfin?", "What's the
  neighborhood like?" and "Is this price fair?". Each one goes to the chat as the person's own message, with the full
  address added, while the Quick Look stays open.
- **Street View, aerial, Mapbox and licensed MLS photos** are out. No follow-up row was added for MLS photos, by the
  owner's choice.
- **Tickets, in order:**
  1. **Spike.**
     - Does `openai/widgetCSP` skip the link dialog in ChatGPT?
     - SerpApi on the six test Homes, for photos and facts.
     - A throwaway Quick Look.
     - The screenshots, plus `docs/spikes/open-one-home.md`.
     - `serpapi` added to the hooks.
  2. **"See property on Zillow":** `detailsUrl`, and the button on grid and carousel cards.
  3. **Quick Look with RentCast data:** the list, Back and the arrows, the map, the facts, the narrow layout, and the
     model told which Home is open.
  4. **Photos through SerpApi:** the open tool, the cache, the cap, the setting, the gallery, and first photos on
     cards.
  5. **The "From Zillow" facts.**
  6. **The "Ask ChatGPT about it" chips.**

  Tickets 2 to 6 may change after the spike, through the spec's Plan Changes and with the owner's re-approval.

## Output

- This file's findings sections, written before the design interview went on.
- `docs/spikes/open-one-home.md`: each prototype's answers with screenshots, as `docs/spikes/chatgpt-platform.md`
  records feature 5's spike.
