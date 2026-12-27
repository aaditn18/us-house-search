import { cityNames } from "./covered-cities.ts";
import type { Home, HomeFacts, HomeId } from "./home.ts";
import { homesFromRentCast } from "./rentcast-listing.ts";
import { createRentCastProvider, type NoSnapshot, type Snapshot } from "./rentcast-snapshots.ts";

/** Every Home in the cached Snapshots of every covered city, by its id, with its facts for the Quick Look. */
export type CachedListings = Map<HomeId, { home: Home; facts: HomeFacts }>;

/**
 * The cached Snapshots of every covered city, read with live fetching off, so looking a Home up (for its map or its
 * Quick Look) never costs a RentCast request.
 */
export function cachedListings({
  cacheDir,
  now,
}: {
  cacheDir: string;
  now?: () => Date;
}): () => Promise<CachedListings> {
  const provider = createRentCastProvider({ cacheDir, apiKey: undefined, live: false, ...(now ? { now } : {}) });
  const listings = (found: Snapshot | NoSnapshot) => ("missing" in found ? [] : found.listings);
  // shortcut: parses every cached Listing on each call (about 1,000 per city), for each card's map and twice per Quick
  // Look step (open_home and its map): 11 to 18 ms warm on Austin's 1,000 on 2026-12-27. Keep the parsed Homes in
  // memory, keyed by the Snapshots' fetchedAt, when a step's open_home log shows it slow or more cities are cached.
  return async () => {
    const cities = await Promise.all(
      cityNames.map(async (city) => {
        const [sale, rental] = await Promise.all([provider.snapshot(city, "sale"), provider.snapshot(city, "rental")]);
        return homesFromRentCast({ forSale: listings(sale), forRent: listings(rental) });
      }),
    );
    // Every parsed Home has its facts, made from the same record.
    return new Map(
      cities.flatMap(({ homes, facts }) =>
        homes.map((home) => [home.id, { home, facts: facts.get(home.id) as HomeFacts }]),
      ),
    );
  };
}

/** Every Home in the cached Snapshots of every covered city, as cachedListings reads them. */
export function cachedHomes(settings: { cacheDir: string; now?: () => Date }): () => Promise<Home[]> {
  const read = cachedListings(settings);
  return async () => [...(await read()).values()].map(({ home }) => home);
}
