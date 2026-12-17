# Vision

> Owned by the user. Agents read this at the start of every feature and can never edit it.
> Put reference images, mockups and links in `docs/vision/` and point to them below.

## The product in one paragraph

US House Search is a smart home search that lives inside ChatGPT. Anyone looking for a home in the US
(a buyer, a renter or an investor) describes what they want in plain words, and the app turns that into precise,
visible filters, then shows the homes that match and says why each one matched. It searches every kind of home:
for sale, for rent, recently sold and off-market. It is built for criteria people actually decide on and that
listing sites don't filter for, starting with commute time to the places in their life. A chat assistant is the
right place for it because people already describe their needs there in sentences, and the app's job is to make
those sentences exact.

## The end-state experience

1. **One smart search bar, in two places.** The person can type a request to ChatGPT, or type it into the
   search bar at the top of the app's own card. Both run the same search. Inspired by HiringCafe's smart search,
   with our own colors and a layout built for homes.
2. **The prompt becomes filters the person can see.** "3 bed near good schools, under $600k, 25 minutes to my
   office in Austin and close to a gym" becomes filter chips: Location, Price, Beds, Schools, Commute, Nearby: gym.
   Each chip is marked as a must-have or a nice-to-have, and the person can edit, remove or add chips by hand or by
   chatting. Nothing the app understood is hidden.
3. **Results open side by side with the chat.** On desktop the app opens as a panel beside the conversation
   (ChatGPT's fullscreen mode), as HiringCafe's does. It holds a title and count, the search bar, the filter chips,
   and a two-column grid of home cards. A short version of the card appears in the chat itself. The layout
   reference is `docs/vision/` (side panel mockup, layout 1).

   ![Side panel mockup: chat on the left, results panel on the right](vision/side-panel-harbor.png)

4. **Home cards are crisp.** Each card shows the home's photo (or a map of its location when there is no photo), a status tag (for sale, for rent, sold, off-market), price
   or rent or estimated value, beds, baths, square feet, the address, and at most two very short "why it matched"
   bullets ("✓ 22 min", "• Gym 1.8 mi").
5. **Refine by talking.** "Drop the gym, and show cheaper ones" updates the chips and the results without starting
   over.
6. **Open a home.** Each card's one button, "See photos on Redfin", opens the home's full details. In ChatGPT it
   sends a chat message asking Redfin's app to show that home; where that isn't possible (no Redfin app connected)
   it opens the home's page on redfin.com. The handoff target is a setting, so it can switch to
   Zillow, Realtor.com or our own property page later without touching the rest of the app.
7. **Over time, a property view** like Zillow's and Redfin's: price and estimate, facts and features, price, sale
   and tax history, estimated monthly cost, rent estimate, schools, commute to each of the person's places, nearby
   places, and location risk.

### Filters the smart search can map to

- **Core:** location (city, ZIP, neighborhood, radius from an address, later draw-on-map); status (for sale, for
  rent, recently sold, off-market); price, rent or estimated value; beds, baths, square feet; property type
  (single-family, condo, townhouse, multi-family, land).
- **Home details:** lot size, year built, stories or single-level, garage or parking, pool, basement, yard, HOA
  (yes or no, maximum fee), updated or needs work.
- **Lifestyle and neighborhood:** commute time to one or more places by car or transit; distance to everyday places
  (gym, laundry, groceries, school, office, park) and to any custom place the person names; school ratings;
  walkability.
- **Location risk:** flood, fire, earthquake, crime and safety.
- **Money:** estimated monthly cost (mortgage, tax, insurance, HOA), property tax, price per square foot, price and
  sale history, rent estimate.
- **Off-market and investor:** last sale date and price, years owned, estimated equity, owner-occupied or absentee
  owner.

## What makes it different

- **You can see what it understood.** Zillow and Redfin in ChatGPT turn a sentence into results without showing
  the filters they used. We show every filter as a chip the person can change.
- **It explains every match.** Each home says which criteria it met and missed, so must-haves and nice-to-haves are
  ranked honestly instead of silently dropped.
- **It filters on the person's life, not only the house.** Commute to several places at once, distance to the gym
  or the laundromat, custom places, and location risk. Listing sites barely offer these.
- **Every home, not only listings.** For sale, for rent, sold and off-market homes in one search, for buyers,
  renters and investors alike.

## Principles

- **Visible criteria.** Every filter the app applies is shown and editable. The app never applies a filter the
  person can't see.
- **Every result explains itself.** No home appears without its "why it matched" line.
- **Honest about gaps.** When data for a criterion is missing (no school rating, no HOA data), the card says
  "unknown" instead of guessing or hiding the home.
- **The model understands, code decides.** The model turns words into structured filters. Matching and ranking are
  plain, tested code.
- **Swappable providers.** Listing data, place and commute data, and the "open details" target each sit behind one
  interface, so a free source can become a paid one, or Redfin can become Zillow, without changing the product.
- **No scraping.** Only APIs and data we are allowed to use.
- **Sleek and calm.** HiringCafe's density and clarity, home-first cards. Follow ChatGPT's design rules: its system
  font, text and background colors; our color only on accents.
- **Harbor palette.** Accent #0F6E78 (light mode) and #138290 (dark mode) on buttons, must-have chips and the
  for-sale tag; chips #DDF0F1 / #123437; status shown by tag style, not extra colors: for sale solid teal, for rent teal outline, sold solid gray #5F6B6D, off-market dashed gray outline. Works in light and dark mode.

## Out of scope

- Touring, contacting agents, making offers, mortgages or closing.
- Accounts, saved searches and alerts (for now).
- Non-US homes.
- Other assistants such as Claude: this is a ChatGPT app only.
- Writing our own listing photos or scraping them from other sites.
- A standalone website or mobile app: the product lives inside ChatGPT.

## Open decisions

- **Data source for the MVP (decided).** RentCast's free plan (50 requests a month) covers listings, rentals,
  property records and estimates. One request returns many homes: a listings search returns up to 500 listings
  per request (50 by default), and each page counts as one request. Cache the data from the latest successful
  call for each search and serve repeat searches from that cache; if a call fails, show the cached results and say
  how old they are. Demo one or two cities. Upgrade if it runs short.
- **Redfin handoff.** Whether ChatGPT reliably opens Redfin's app from our button is untested; prove it first.
- **Photos.** RentCast has none. The card rule is set: the home's photo when we have one, otherwise a map of
  its location. Open question: whether to add a photo source (such as a Street View image) or rely on the map and
  the Redfin handoff. Waiting on the interviewer's answer about handing off to other apps.
