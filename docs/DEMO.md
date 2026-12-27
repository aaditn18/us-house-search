# Demo script

A five-minute walk through the app in ChatGPT, over three cities: Austin, TX, Denver, CO and Raleigh, NC. Any US city
works the same way; these three are only the ones warmed up ahead.

## Warm-up, an hour before

A city's first search fetches its Listings, then works out each Home's closest Everyday Places in the background. Do
both ahead of time, so nothing in the demo waits.

1. Check the server's settings: `RENTCAST_API_KEY`, `GEOAPIFY_API_KEY` and `OPENROUTESERVICE_API_KEY` set,
   `RENTCAST_LIVE=on`, and `PUBLIC_URL` the server's own HTTPS address (README, Settings and Deploy).
2. Fill the three cities, where the server's cache lives (`fly ssh console` for a Fly.io deploy):

   ```bash
   npm run fill-snapshots -- "Austin, TX"
   npm run fill-snapshots -- "Denver, CO"
   npm run fill-snapshots -- "Raleigh, NC"
   ```

   Each costs 1 RentCast request per 500 Listings of each kind (about 20 for Austin) and 1 Geoapify city lookup, or
   nothing while its Snapshots are under 14 days old.
   Each line ends with the count of RentCast requests in the last 31 days.
3. Restart the server (`fly apps restart`, or `npm run dev` again). At startup it works out the Everyday Places of every
   cached city; the log shows a `place_list` line for each list of places, then `road_miles` lines for the
   distances. Wait until the log goes quiet.
4. In ChatGPT, refresh the app's tools in its settings, then run one search per city in a throwaway chat.

## The demo

Run parts 1 to 3 in one new chat, since each builds on the last, and part 4 in another.

### 1. A search in words

> 3 bed homes for sale in Austin under $600k near a grocery store, something charming

- The Results Panel opens with up to 10 cards. The chips show the Criteria ChatGPT chose: "Under $600k" and
  "3+ bd" as required, the grocery store as required, and "Can't check: charming", since no filter covers it.
- Each card lists the filters it meets (✓), misses (✗) and can't tell (?). Point out a Similar Home, if any, and why
  it is not called a match.

### 2. Refine from the panel

- Click "Under $600k" and lower it to $500k in All filters, then Apply. The cards update, and ChatGPT's next reply
  knows what changed by hand.
- Press Next page: the panel swaps in the next 10 Homes, and the count reads "Showing 11 to 20 of N matches";
  Previous page goes back. Past the 50th, the next 50 load from the city's whole cache, and the map follows each page
  ("51–60 of N").
- ChatGPT shows the Results Map after each search with Homes: the same Homes as pins. Click a pin, then open the Quick Look for its facts
  and listing history.

### 3. A commute and a second city

> Now Denver instead, 25 minutes or less to Union Station, and a school within a mile

- The city changes, the ZIPs and Commute Locations of the old one go, and the drive time shows on each card.

### 4. Any city, and what happens at the edges

> Homes for rent in Raleigh under $2,500 a month

- A third city, already warm.

> Homes for sale in Austn, TX

- "No US city called Austn, TX. Check the spelling." No RentCast request was sent.

> Homes for sale in Springfield

- ChatGPT asks which state, because the app needs the city with its state.

A city that was not warmed up still works, but its first search waits for RentCast (a few seconds) and its first
search near a place may say the place is still loading. Each such city costs 1 RentCast request per 500 of its
Listings of each kind, which RentCast bills past the plan's requests.
