// Fills one covered city's RentCast Snapshots through the app's own adapter, so the saved files are exactly what the
// running app reads. Run: npm run fill-snapshots -- "Austin, TX". Each Snapshot not yet cached costs one RentCast
// request of the month's 50; one already cached costs nothing.
import { cityNames, isCoveredCity } from "../homes/covered-cities.ts";
import { createRentCastProvider, type ListingKind } from "../homes/rentcast-snapshots.ts";
import { readSettings } from "./settings.ts";

const city = process.argv[2];
if (!(city && isCoveredCity(city))) {
  console.error(`Name one covered city: ${cityNames.join(" or ")}.`);
  process.exit(1);
}
const { rentCast } = readSettings();
if (!rentCast.apiKey) {
  console.error("Set RENTCAST_API_KEY (see .env.example) to fetch Snapshots.");
  process.exit(1);
}

const provider = createRentCastProvider({ ...rentCast, live: true });
for (const kind of ["sale", "rental"] satisfies ListingKind[]) {
  const snapshot = await provider.snapshot(city, kind);
  const records = Array.isArray(snapshot?.listings) ? snapshot.listings.length : 0;
  console.log(`${city} ${kind}: ${records} Listings cached${snapshot?.complete ? "" : ", a Sample of the city"}.`);
}
