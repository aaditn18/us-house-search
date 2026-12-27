import { stat } from "node:fs/promises";
import { join } from "node:path";
import { cachedNames } from "../cache/api-cache.ts";
import type { Home, HomeFacts, HomeId } from "./home.ts";
import { homesFromRentCast } from "./rentcast-listing.ts";
import { cachedCities, createRentCastProvider, type NoSnapshot, type Snapshot } from "./rentcast-snapshots.ts";

/** Every Home in the cached Snapshots of every cached city, by its id, with its facts for the Quick Look. */
export type CachedListings = Map<HomeId, { home: Home; facts: HomeFacts }>;

/**
 * The cached Snapshots of every city in the cache, read with live fetching off, so looking a Home up (for its map or its
 * Quick Look) never costs a RentCast request. They are parsed again only when a saved answer changes.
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
  const dir = join(cacheDir, "rentcast");
  // Each saved answer's name and when it was last written: a new or refreshed Snapshot changes it. A file renamed
  // over between the listing and its stat is stamped as gone; the next lookup sees its new time.
  const stamp = async () => {
    const times = await Promise.all(
      (await cachedNames(dir)).map(async (name) => {
        const written = await stat(join(dir, name)).catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        return `${name}@${written?.mtimeMs ?? "gone"}`;
      }),
    );
    return times.sort().join();
  };
  let parsed: { stamp: string; listings: Promise<CachedListings> } | null = null;

  const read = async (): Promise<CachedListings> => {
    const cities = await Promise.all(
      (await cachedCities(cacheDir)).map(async (city) => {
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

  return async () => {
    const current = await stamp();
    if (parsed?.stamp !== current) {
      // A failed read is tried again on the next lookup, never kept.
      const reading = read().catch((error: unknown) => {
        if (parsed?.listings === reading) parsed = null;
        throw error;
      });
      parsed = { stamp: current, listings: reading };
    }
    return parsed.listings;
  };
}

/** Every Home that one cachedListings reader holds, so the maps and the Quick Look share one parsed copy. */
export function cachedHomes(read: () => Promise<CachedListings>): () => Promise<Home[]> {
  return async () => [...(await read()).values()].map(({ home }) => home);
}
