# Spike: filter Homes by the places in a person's life

Desk research and one live test on 2026-12-27, for roadmap #6 (commute to several places) and #7 (nearby and custom
places). Provider plans and terms are as their docs state them; what we saw work is under **Live test**. No app code
was written.

## Answer

It is feasible. Travel times come from **OpenRouteService** (a new provider); address lookup and everyday places come
from Geoapify, which we already use for maps. The first version of this spike used Geoapify for travel times too; the
owner ruled that out on 2026-12-27, because 10 addresses in a day would pass its free limit.

| The person says | How it works | Card shows |
|---|---|---|
| "25 min to my office", or any named address | Geocode the address, then ask OpenRouteService's Matrix for the travel time from every cached Home to it, in one request | "✓ 22 min to office" |
| "near a gym", school, grocery, laundry, park | Fetch the city's gyms once, cache them, and compute each Home's closest one in our code | "✓ Gym 0.8 mi" |

## Why not draw a radius or a travel-time area

- **A plain radius** is free and instant, but ignores roads, rivers and highways. It is right for "gym within 1 mi"
  and wrong for "25 minutes to the office".
- **A travel-time area (isochrone)** is the shape reachable in N minutes, the idea in the roadmap. Two problems:
  - Geoapify's free plan limits isochrones to **15 minutes**, so "25 minutes" is not possible on it.
  - It only says inside or outside. The vision's card reads "✓ 22 min", and Similar Homes need to know how far a Home
    misses by ("31 min, up to 25 wanted"). Neither comes from a shape.
- **A travel-time matrix** returns the minutes for each Home, so it does both. It also measures Home to office, the
  direction of the morning commute.

An isochrone could still be drawn on a results map later. The app has no such map today, only one small map per card.

## Travel-time providers, by new addresses a day

One new address means 500 travel times: one Snapshot of 500 Homes, and a search reads only one (ADR 0005). The plan and
limit figures for OpenRouteService, TravelTime, TomTom and Mapbox's Matrix were read in Chrome on 2026-12-27.

| Provider | How it counts | New addresses a day, free | Traffic | Transit | Catch |
|---|---|---|---|---|---|
| **OpenRouteService** | Per request: 500 matrix requests a day, 40 a minute, up to 3,500 pairs each | **About 500** | No | No | Times ignore congestion. Results are CC BY-SA 4.0 and need a credit line |
| **TravelTime** | Per search: 120 a minute, up to 2,000 Homes each; its limits page states no daily cap | **No daily cap stated** | Yes, modeled | Yes, US | Free key is "not for commercial use". Paid is an annual contract with no public price |
| **Mapbox** Matrix | Per travel time: 100,000 a month | About 6 | On a separate profile | No | 25 points a request, so about 21 requests an address |
| **Geoapify** | 500 of 3,000 credits | About 5 | Approximated | Unproven | Shares its credits with our card maps |
| **TomTom** Matrix | Per transaction: 2,500 a month | Under 1 | Yes | No | How a 500-to-1 matrix is billed was not confirmed |
| **HERE** Matrix | 2,500 free a month (reported) | Unknown | Yes | Unknown | Billing page would not load |
| **Google** Routes and Isochrones | 10,000 free a month each; Isochrones is a free preview now | Not usable | n/a | Routes only | Terms restrict storing results, and forbid Routes results with a non-Google map, which our cards use |

**Decision (owner, 2026-12-27): OpenRouteService.** This is a demo and an estimate is good enough. TravelTime is the
backup, tested only if OpenRouteService doesn't work out.

- Ten addresses are 10 of its 500 daily requests. One request can carry up to 7 addresses for 500 Homes.
- Paging Austin fully (about 4,000 Homes per Status, FOLLOWUPS row 20) would still be only 2 requests an address.
- Changing "25 min" to "35 min", or any other filter, costs nothing, because the minutes are already saved.
- **Use the new address**, `https://api.heigit.org/openrouteservice/v2/matrix/driving-car`. The old
  `api.openrouteservice.org`, still in many examples, was due to shut down in November 2026.
- It had an outage of about two days in July 2026, so saved times and the "unknown" fallback matter.
- If it is ever outgrown, OpenRouteService is open source and can run on our own server with no quota.

**The main weakness is traffic.** OpenRouteService's team says live traffic is not covered by the free API, so a
rush-hour drive will look shorter than it is. The owner accepts that, and the chip does not mention traffic.
TravelTime has traffic, "arrive by 9 am" and US transit, but its free key is not for commercial use. Until a transit
source is chosen, "by bus" stays a "Can't check" chip.

## Address lookup and everyday places

| Request to Geoapify | Credits (of 3,000 a day) | How often |
|---|---|---|
| Geocode one address | 1 | Once per new address |
| One kind of place across a city | 1 to 26 per page of up to 500 | Once per kind and city, then refreshed rarely |

- Geoapify's docs allow storing places without limits.
- **OpenRouteService's places search** covers at most 50 km² a request, too small for a city.
- **OpenStreetMap's public Overpass server**, the roadmap's idea, strongly discourages use as an app's backend.
- **NCES school locations**, a US government file of public schools, is a fallback if Geoapify's schools are patchy.

## How it fits the code

Most of the machinery exists:

- Every cached Home already has `location: { lat, lng }`.
- `rangeCriterion` in `src/homes/criteria.ts` already gives chips, must-have or nice-to-have, wishes, Misses and
  "unknown" to any numeric fact. Minutes and miles are two more numeric facts.
- `src/cache/api-cache.ts` already caches provider responses.

What is new:

1. **`search_homes` arguments**, two lists: `commutes` (address, short name, mode, max minutes, priority) and `nearby`
   (kind, max miles, priority).
2. **A step before matching** that adds each Home's minutes and miles. `matchHomes` stays pure and makes no requests.
3. **Several Criteria of one kind.** Today each part of the Criteria makes one chip, and `changeBetween`, `chipSource`
   and `withoutChip` pair chips by field name. Office plus gym plus school needs an identity per place. This is the
   largest code change.
4. **Editor rows** to add, edit and remove a place.

Behavior that follows from the vision:

- **"My office" with no address:** ChatGPT asks for it.
- **An address the geocoder is unsure of:** shown as a "Can't check" chip, never a guess.
- **A failed or capped request:** the fact reads "unknown", and Homes are not hidden as if they had failed.
- **"Near a gym" with no distance:** a default such as 1 mi, shown on the chip so the person can change it.
- **"Good schools":** only distance to a school can be checked. Ratings are a separate source (roadmap #10).

**Privacy.** An office address is personal. It must not reach the logs, and ADR 0003 keeps a chat's Criteria out of
files. The normal disk cache would save the address inside the geocoding URL, so that response should stay in memory;
saved travel times should be keyed by rounded coordinates, with no address or chat id. OpenRouteService's terms forbid
sending personal data, so it gets coordinates only, never the address, its name ("office") or anything about the person.

## Live test (2026-12-27): it works

The owner ran four requests, against the 500 cached Austin Homes for sale. The answers are in `.cache/api/`.

| # | Request | Result |
|---|---|---|
| 1 | OpenRouteService: 500 Homes to the Texas Capitol, driving | 1.3 s. Every Home got a time. 170 within 15 min, 371 within 25, 424 within 35 |
| 2 | OpenRouteService: the same Homes to 7 places at once | 0.5 s. All 3,500 times came back, so the documented limit holds. It counted as 1 request (498 of 500 left) |
| 3 | Geoapify: geocode 1100 Congress Ave | 1.5 s. Confidence 1, 0.13 mi from the point we used for the Capitol |
| 4 | Geoapify: gyms across Austin | 5.4 s. 129 gyms, 9 with no name. 196 Homes have one within 1 mi, 303 within 2 mi |

- **OpenRouteService is confirmed as the provider.** TravelTime was not needed.
- **Minutes beat a radius.** 2934-2938 Westlake Cv is 3.5 mi from the Capitol but 20 min away; 7051 Meadow Lake Blvd is
  6.9 mi away but only 16 min.
- **Not checked:** the minutes against another maps app, and whether 129 gyms is all of them. The data is
  OpenStreetMap's, so some are probably missing, and a Home may have a closer gym than its card says.
- **Gyms are too slow to fetch during a search** (5.4 s). So the owner decided that each covered city's grocery stores,
  gyms and schools are fetched in the background when the server starts:
  - The server answers searches meanwhile; a place kind not loaded yet reads "unknown" on the cards.
  - A list already cached is not fetched again, so a restart costs nothing. Two cities and three kinds are 6 lists, each
    1 request per 500 places.
  - Laundry and parks could be fetched the same way for 4 more lists; the design interview decides.
- **Cache folder:** `prune()` in `src/maps/geoapify-maps.ts` deletes every JSON file directly in `.cache/api/geoapify/`
  that isn't a current Home's map. Saved places must live elsewhere; the test used `geoapify/places/`.

## Design decisions (design interview, 2026-12-27)

These replace anything above that disagrees. The terms are in `GLOSSARY.md`.

**What a person can ask for**
- A **Commute Location** has a name, an address, a longest drive in minutes, and Required or Preferred. By car only:
  walking, cycling and transit are "Can't check" (FOLLOWUPS row 38). With no time given, 30 minutes.
- An **Everyday Place** is a gym, grocery store, school or laundry, in miles by road to the closest one. "Near" is 1 mi
  and "walking distance" 0.5 mi. Parks are "Can't check" (FOLLOWUPS row 37).
- A Commute Location is told apart by its name and an Everyday Place by its kind, each with one Criterion and one Chip.
  At most 5 Commute Locations, and every one counts, never "either".
- Said plainly is Required, said softly is Preferred. "Bonus" becomes "Preferred" everywhere the person reads it.
- "Within X mi of an address" goes back to roadmap #13, and is "Can't check" until then.
- "Kid-friendly" and similar may become Preferred Criteria such as a school within 1 mi, never Required and never about
  who lives nearby (FOLLOWUPS row 18).

**Adding one by hand**
- "+ Add commute location" ends the Chip row and opens the Criteria Editor at its "Commute locations" section: name,
  address, "Within __ min", Required or Preferred, remove. A "Nearby" section has a row per Everyday Place.
- Changing the city clears Commute Locations, as it clears ZIPs.

**Addresses**
- A search with no address yet ("my office") runs on everything else, shows "Can't check: 25 min to my office", and
  ChatGPT asks for the address next.
- A street address or named landmark counts only when Geoapify is confident and it is within 100 miles of the city.
  Otherwise the Chip reads "Can't check: office, address not found" and opens its row. The row shows the matched address.
- Addresses and their travel times stay in memory (ADR 0007).

**Everyday Place distances**
- Each city's four lists load in the background at server start, are kept on disk, and refresh after 90 days. A failed
  refresh keeps the old list.
- Miles by road also come from OpenRouteService, worked out in the background per Snapshot and kept on disk. For each
  Home only the few places closest in a straight line are measured, with nearby Homes and all four kinds sharing a
  request: an estimated 15 requests per 500 Homes, not yet measured. Only new Homes are measured after a refresh.
- Only travel times were tested live, so the first ticket that needs road miles checks them with one request.

**On the cards**
- Met: "✓ 22 min to office", "✓ Gym 0.8 mi · 24 Hour Fitness" (no name when the data has none). Missed: "31 min to
  office, up to 25 wanted". Unknown: "? Commute to office unknown". Chips: "≤ 25 min to office", "Gym within 1 mi".
- Similar Homes' step 1 allows 20% over for both. The order of Matches doesn't change. The Headline may suggest
  dropping or loosening one of these.
- The Results Panel's title leaves both kinds out. The note under the grid credits OpenRouteService and OpenStreetMap
  when their data is used.

**When something fails**
- A search gives up on travel times after 5 seconds and shows them as "Can't check".
- A Criterion that can't be worked out for any Home (a provider down, a list still loading) becomes a "Can't check" Chip
  for that search, and the rest still match. "Unknown" on a card means only that Home's value is missing.
- No request caps and no pause after a failure, by the owner's decision: use is expected to stay far below the free
  plans. A failed request is not repeated; the next search tries again.

**Not in this feature:** the demo README and deployed URL. The build starts after feature 2 (open one Home); its
tickets may be created earlier.

## Suggested build order

1. **Live test:** done, above.
2. **Nearby everyday places** (gym, grocery, laundry, park, school) in miles. Cheapest, with no per-search request.
3. **One custom address by travel time** (drive, walk, bike).
4. **Several addresses at once**, plus "within X mi of an address" from roadmap #13, which uses the same geocoding.
5. **Later:** transit through TravelTime, school ratings, a results map with the area drawn.

On 2026-12-27 the owner merged roadmap #7 and the address part of #13 into #6, to be built right after #2 (FOLLOWUPS
row 34).

## Sources

Read on 2026-12-27.

- Geoapify: [isolines](https://apidocs.geoapify.com/docs/isolines/), [route matrix](https://apidocs.geoapify.com/docs/route-matrix/),
  [places](https://apidocs.geoapify.com/docs/places/), [routing modes](https://apidocs.geoapify.com/docs/routing/),
  [geocoding](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/), [pricing](https://www.geoapify.com/pricing/)
- OpenRouteService: [plans and quotas](https://account.heigit.org/info/plans),
  [limits per request](https://giscience.github.io/openrouteservice/hosted-api-restrictions),
  [terms](https://account.heigit.org/info/tos),
  [new API address](https://ask.openrouteservice.org/t/deprecating-api-openrouteservice-org-in-favour-of-api-heigit-org/7912),
  [July outage](https://ask.openrouteservice.org/t/matrix-directions-return-502-dns-lookup-failure-for-heigitsv03-heigit-org/7977),
  [traffic](https://ask.openrouteservice.org/t/can-ors-support-traffic/6139)
- TravelTime: [matrix](https://docs.traveltime.com/api/reference/travel-time-distance-matrix),
  [limits](https://docs.traveltime.com/api/overview/usage-limits),
  [countries](https://docs.traveltime.com/api/overview/supported-countries), [pricing](https://traveltime.com/pricing)
- Mapbox: [matrix](https://docs.mapbox.com/api/navigation/matrix/), [pricing](https://www.mapbox.com/pricing)
- TomTom: [pricing](https://docs.tomtom.com/pricing)
- HERE: [pricing](https://developer.here.com/pricing), seen only through a search result
- Google: [route matrix](https://developers.google.com/maps/documentation/routes/compute_route_matrix),
  [isochrones billing](https://developers.google.com/maps/documentation/isochrones/usage-and-billing) and
  [policies](https://developers.google.com/maps/documentation/isochrones/policies),
  [service terms](https://cloud.google.com/maps-platform/terms/maps-service-terms)
- OpenStreetMap: [Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API)
- NCES: [school locations](https://nces.ed.gov/programs/edge/Geographic/SchoolLocations)

The gym category names work, as request 4 showed. The laundry one came from a partial read of the places page and is
still to check.
