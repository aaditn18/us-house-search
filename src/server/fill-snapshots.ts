// Fills one city's RentCast Snapshots through the app's own adapter, so the saved files are exactly what the running
// app reads. Run: npm run fill-snapshots -- "<City>, <ST>". The city is looked up first, as a search does, so a
// misspelled one costs nothing. Each Snapshot missing or older than 14 days costs one RentCast request per 500 of its
// Listings; a fresh one costs nothing.

import { cachedHomes, cachedListings } from "../homes/cached-homes.ts";
import { cityOf } from "../homes/cities.ts";
import { COUNTED, createRentCastProvider, type ListingKind } from "../homes/rentcast-snapshots.ts";
import { createMaps } from "../maps/geoapify-maps.ts";
import { createCityLookup } from "../places/city-lookup.ts";
import { readSettings } from "./settings.ts";

const asked = cityOf(process.argv[2] ?? "");
if (!asked) {
  console.error('Name one US city and its two-letter state, as "City, ST".');
  process.exit(1);
}
const { rentCast, maps, places } = readSettings();
if (!rentCast.apiKey) {
  console.error("Set RENTCAST_API_KEY (see .env.example) to fetch Snapshots.");
  process.exit(1);
}

const lookup = createCityLookup({ geoapifyKey: places.geoapifyKey, cacheDir: rentCast.cacheDir, log: () => {} });
const found = await lookup.find(asked);
if ("notFound" in found) {
  console.error(`No US city called ${found.notFound}. Check the spelling.`);
  process.exit(1);
}
const { city } = found;
const provider = createRentCastProvider({ ...rentCast, live: true });
for (const kind of ["sale", "rental"] satisfies ListingKind[]) {
  const snapshot = await provider.snapshot(city, kind);
  if ("missing" in snapshot) {
    console.error(`${city} ${kind}: not fetched. ${snapshot.error ?? ""}`);
    continue;
  }
  const records = Array.isArray(snapshot.listings) ? snapshot.listings.length : 0;
  const part = snapshot.complete ? "" : ", only part of the city's";
  // A live Sample is the pages that arrived before one failed; anything else with an error is the old Snapshot, kept.
  const kept = snapshot.source === "live" ? "A page failed" : `Kept the ${snapshot.ageDays}-day-old Snapshot`;
  const stale = snapshot.error ? ` ${kept}: ${snapshot.error}` : "";
  console.log(`${city} ${kind}: ${records} Listings (${snapshot.source}${part}).${stale}`);
}
// The refill may have dropped Homes, so their saved maps go too.
const mapImages = createMaps({
  ...maps,
  cacheDir: rentCast.cacheDir,
  homes: cachedHomes(cachedListings(rentCast)),
  log: () => {},
});
await mapImages?.prune();
console.log(`RentCast requests in the last ${COUNTED.days} days: ${await provider.requestsUsed()}.`);
