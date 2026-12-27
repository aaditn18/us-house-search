# Listing photos come from SerpApi's Zillow lookup, only when one Home opens

RentCast has no photos, and every licensed source of listing photos (an MLS feed through Unlock MLS, Bridge, Trestle,
Spark or Repliers) needs a broker who subscribes to the MLS. Street View showed the right house well on none of six
test Homes. So when the person opens one Home in the **Quick Look**, our server sends one request to SerpApi's
Zillow Property API (`engine=zillow_property`, by address) for its photos and its description. It caches
the answer for 14 days, sends at most 200 requests in 31 days (of the free plan's 250), and shows the photos from
Zillow's own image servers without copying them. The owner chose this on 2026-12-27, knowing that SerpApi scrapes
Zillow underneath (`docs/spikes/open-one-home-research.md`, tracks D and E).

## Considered Options

- A licensed MLS feed: every photo, legally, but it needs a broker sponsor and costs about $199 a month per MLS.
- Google Street View or aerial pictures: allowed, but they were poor on every test Home, show no interiors, and
  Google's terms forbid Street View on the same screen as our Geoapify maps.
- Fetching photos for every card in every search: photos everywhere, but a request per Home per search, which no
  free plan covers.
- Scraping Zillow or Redfin ourselves: no vendor between us, but it goes against their terms and their bot protection.

## Consequences

- This goes against `docs/VISION.md`'s "No scraping" principle until the owner changes it, and against OpenAI's app
  submission guideline 3.5. So the photo source is one setting (`serpapi` or `none`), to be switched off before the
  app is submitted to ChatGPT's app directory.
- The map stays the default picture everywhere. A card shows a photo only once its Home has been opened and SerpApi
  answered. A failed or capped request shows the map alone.
- Each fact shows once. Every fact is RentCast's, and the "From Zillow" section holds only Zillow's description of
  the Home (the owner's decision during #73, spec #68 Plan Changes).
- The legal risk is the photos' copyright (VHT v. Zillow), which SerpApi's Legal Shield does not cover, and which
  hotlinking reduces but does not remove.
