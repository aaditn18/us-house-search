import { z } from "zod";
import type { Home, Status } from "./home.ts";

// A fact RentCast may leave out of a record; we keep it as null so the card can say "unknown".
const optionalFact = z
  .number()
  .nullish()
  .transform((value) => value ?? null);

// The fields we use from one RentCast listing record. Sale and rental listings share this schema
// (developers.rentcast.io, property listings schema); `price` is the sale price or the monthly rent.
const listing = z.object({
  id: z.string().min(1),
  addressLine1: z.string().min(1),
  addressLine2: z.string().nullish(),
  city: z.string(),
  state: z.string(),
  zipCode: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  bedrooms: optionalFact,
  bathrooms: optionalFact,
  squareFootage: optionalFact,
  price: z.number(),
  // RentCast's listing status (such as "Active"), not a Home's Status, which comes from the endpoint.
  // Read only to require it: a record without one is skipped. The request asks for Active ones only (ADR 0002).
  status: z.string().min(1),
  // When RentCast last saw the Listing active. A record without a readable date sorts last instead of being skipped.
  lastSeenDate: z.iso
    .datetime()
    .nullish()
    .catch(null)
    // 0 (1970), not -Infinity, so two undated records compare as equal rather than NaN.
    .transform((date) => (date ? Date.parse(date) : 0)),
});

/** RentCast's sale and long-term rental listings responses, as returned by its two endpoints. */
export type RentCastListings = { forSale: unknown; forRent: unknown };

/**
 * The Homes parsed from RentCast, how many records were skipped for lacking a field a Home needs, and the distinct
 * field paths that made them skip (never the values, so a log line holds no address).
 */
export type ParsedListings = { homes: Home[]; skipped: number; skippedFields: string[] };

/**
 * Turns RentCast's sale and rental listings responses into Homes, the most recently seen first.
 * One Home per property: a property listed both for sale and for rent shares one RentCast id, and the Listing seen
 * more recently wins (a tie keeps the sale). A record lacking a field a Home needs (its id, address, location, price
 * or listing status) is skipped and counted, so one bad record never hides the rest. A response that is not a list
 * at all still throws.
 */
export function homesFromRentCast({ forSale, forRent }: RentCastListings): ParsedListings {
  const records = [...tagged(forSale, "forSale"), ...tagged(forRent, "forRent")];
  const skippedFields = new Set<string>();
  const parsed = records.flatMap(({ record, status }) => {
    const result = listing.safeParse(record);
    if (result.success) return [{ seen: result.data.lastSeenDate, home: toHome(result.data, status) }];
    for (const issue of result.error.issues) skippedFields.add(issue.path.join(".") || "(record)");
    return [];
  });
  // A stable sort keeps sales before rentals on a tie, so the first Listing kept per id is the one that wins.
  parsed.sort((a, b) => b.seen - a.seen);
  const byId = new Map<string, Home>();
  for (const { home } of parsed) if (!byId.has(home.id)) byId.set(home.id, home);
  return {
    homes: [...byId.values()],
    skipped: records.length - parsed.length,
    skippedFields: [...skippedFields].sort(),
  };
}

function tagged(response: unknown, status: Status) {
  return z
    .array(z.unknown())
    .parse(response)
    .map((record) => ({ record, status }));
}

function toHome(record: z.infer<typeof listing>, status: Status): Home {
  return {
    id: record.id,
    status,
    price: { dollars: record.price, per: status === "forRent" ? "month" : "total" },
    beds: record.bedrooms,
    baths: record.bathrooms,
    squareFeet: record.squareFootage,
    // The unit (addressLine2) keeps two apartments in one building apart.
    address: {
      line: [record.addressLine1, record.addressLine2].filter(Boolean).join(", "),
      city: record.city,
      state: record.state,
      zip: record.zipCode,
    },
    location: { lat: record.latitude, lng: record.longitude },
    photoUrl: null,
    mapUrl: null,
    matchReasons: [],
  };
}
