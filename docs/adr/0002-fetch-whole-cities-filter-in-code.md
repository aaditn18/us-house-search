# Fetch whole cities from RentCast, match in code

RentCast's free plan allows 50 requests a month and does not stop at that number: it charges for every request past
it. So the RentCast adapter never sends a person's criteria. Each **Snapshot** is one broad request for a whole city:
`city`, `state`, `status=Active`, `limit=500` and `includeTotalCount=true`, on the sale or the long-term rental
endpoint. Our code matches and ranks Homes over the cached Snapshots (roadmap #4). One request per distinct search
would use up the month in a day of testing, and would put matching inside the provider, against "the model
understands, code decides".

`status=Active` is the only filter, because RentCast takes one status per request and defaults to `Active`. Inactive
Listings are fetched only when a search asks for them. A Snapshot whose `X-Total-Count` is over 500 is a **Sample**,
and results say so.

## Considered Options

- Sending each search's criteria (price, beds, baths) to RentCast: precise, but one request per new search, and
  results that depend on RentCast's matching rather than ours.
- Fetching Active and Inactive Listings for every city: no status filter at all, but twice the requests, for Homes
  most searches don't want.
- Paging with `offset` up to 4 requests, plus one wide price band over 2,000 Listings: complete cities, but deferred
  until roadmap #4 settles how Homes are spread across the results (FOLLOWUPS row 20).

## Consequences

- Criteria RentCast could filter on (beds, baths, price) still cost nothing extra, because they run in code over
  the cache. A new city costs 2 requests, one per endpoint.
- Matching can only be as complete as the cache: results from a Sample are labelled as one.
