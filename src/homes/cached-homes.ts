import { cityNames } from "./covered-cities.ts";
import type { Home, HomeFacts, HomeId } from "./home.ts";
import { homesFromRentCast } from "./rentcast-listing.ts";
import { createRentCastProvider, type NoSnapshot, type Snapshot } from "./rentcast-snapshots.ts";

/** Every Home in the cached Snapshots of every covered city, and each one's facts for the Quick Look. */
export type CachedListings = { homes: Home[]; facts: Map<HomeId, HomeFacts> };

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
  // shortcut: parses every cached Listing on each call (about 1,000 per city), fine for 10 cards a search; keep the
  // parsed Homes in memory until the next refresh if map requests ever get frequent.
  return async () => {
    const cities = await Promise.all(
      cityNames.map(async (city) => {
        const [sale, rental] = await Promise.all([provider.snapshot(city, "sale"), provider.snapshot(city, "rental")]);
        return homesFromRentCast({ forSale: listings(sale), forRent: listings(rental) });
      }),
    );
    return {
      homes: cities.flatMap(({ homes }) => homes),
      facts: new Map(cities.flatMap(({ facts }) => [...facts])),
    };
  };
}

/** Every Home in the cached Snapshots of every covered city, as cachedListings reads them. */
export function cachedHomes(settings: { cacheDir: string; now?: () => Date }): () => Promise<Home[]> {
  const read = cachedListings(settings);
  return async () => (await read()).homes;
}
