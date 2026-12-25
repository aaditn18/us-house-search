// Fills one covered city's RentCast Snapshots through the app's own adapter, so the saved files are exactly what the
// running app reads. Run: npm run fill-snapshots -- "Austin, TX". Each Snapshot missing or older than 14 days costs
// one RentCast request, counted against the app's cap of 45 in 31 days; a fresh one costs nothing.

import { cachedHomes } from "../homes/cached-homes.ts";
import { cityNames, isCoveredCity } from "../homes/covered-cities.ts";
import { CAP, createRentCastProvider, type ListingKind } from "../homes/rentcast-snapshots.ts";
import { createMaps } from "../maps/geoapify-maps.ts";
import { readSettings } from "./settings.ts";

const city = process.argv[2];
if (!(city && isCoveredCity(city))) {
  console.error(`Name one covered city: ${cityNames.join(" or ")}.`);
  process.exit(1);
}
const { rentCast, maps } = readSettings();
if (!rentCast.apiKey) {
  console.error("Set RENTCAST_API_KEY (see .env.example) to fetch Snapshots.");
  process.exit(1);
}

const provider = createRentCastProvider({ ...rentCast, live: true });
for (const kind of ["sale", "rental"] satisfies ListingKind[]) {
  const found = await provider.snapshot(city, kind);
  if ("missing" in found) {
    console.error(`${city} ${kind}: not fetched. ${found.error ?? ""}`);
    continue;
  }
  const records = Array.isArray(found.listings) ? found.listings.length : 0;
  const part = found.complete ? "" : ", only part of the city's";
  const stale = found.error ? ` Kept the ${found.ageDays}-day-old Snapshot: ${found.error}` : "";
  console.log(`${city} ${kind}: ${records} Listings (${found.source}${part}).${stale}`);
}
// The refill may have dropped Homes, so their saved maps go too.
const mapImages = createMaps({ ...maps, cacheDir: rentCast.cacheDir, homes: cachedHomes(rentCast), log: () => {} });
await mapImages?.prune();
console.log(`RentCast requests in the last ${CAP.days} days: ${await provider.requestsUsed()} of ${CAP.requests}.`);
