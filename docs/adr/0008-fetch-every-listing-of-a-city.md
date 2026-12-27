# Fetch every Listing of a city from RentCast, page by page, and match in code

The RentCast adapter never sends a person's criteria. Each **Snapshot** holds every Active **Listing** of one city
and kind, sale or long-term rental. They are fetched 500 at a time with `offset` (RentCast's most per request), and
all of them are matched and ranked in our code. The first page asks for `includeTotalCount=true`, and its
`X-Total-Count` says how many more pages to fetch. Searching only part of a city hid Homes that met everything a person
asked for. The owner's RentCast plan now allows far more requests than the free 50 a month, and the owner set no cap
(spec #98).

## Considered Options

- One request of 500 per city and kind, the rest of the city left out as a **Sample** (ADR 0002, superseded): 2
  requests a city, but in Austin 500 of 4,162 for sale and 500 of 5,450 for rent.
- Paging up to 4 requests, with one wide price band past 2,000 Listings (FOLLOWUPS row 20): bounded, but still a
  Sample in any large city.
- Sending each search's criteria to RentCast: one request per new search, and results that depend on RentCast's
  matching rather than ours.

## Consequences

- A city costs one request per 500 Listings of each kind, every 14 days: about 20 for Austin. The app counts them
  but doesn't cap them.
- Pages after the first are sent a few at a time. A failed page stops all requests until a restart, as any failed
  request does, and the pages that arrived are served as a Sample that says so, unless a saved Snapshot holds as many
  Listings or more: that one is kept and served with its age. A Sample is fetched again whole, pages it has included.
- The Results Panel's next Matches come from the cache alone, counted on from the last Match it holds, so loading
  them never sends a RentCast request.
- RentCast sorts by `lastSeenDate`, so a Listing can move between pages while they are fetched, and appear twice or
  not at all. Homes are kept once per property, and a Snapshot counts as complete once it holds every page its first
  page counted.
- `status=Active` is still the only filter, because RentCast takes one status per request.
