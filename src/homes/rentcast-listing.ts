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
  // Read only to require it: a record without one is skipped. Filtering by it is roadmap #3 (FOLLOWUPS row 2).
  status: z.string().min(1),
});

/** RentCast's sale and long-term rental listings responses, as returned by its two endpoints. */
export type RentCastListings = { forSale: unknown; forRent: unknown };

/** The Homes parsed from RentCast, and how many records were skipped for lacking a field a Home needs. */
export type ParsedListings = { homes: Home[]; skipped: number };

/**
 * Turns RentCast's sale and rental listings responses into Homes, sales first.
 * A record lacking a field a Home needs (its id, address, location, price or listing status) is skipped and counted,
 * so one bad record never hides the rest. A response that is not a list at all still throws.
 */
export function homesFromRentCast({ forSale, forRent }: RentCastListings): ParsedListings {
  const records = [...tagged(forSale, "forSale"), ...tagged(forRent, "forRent")];
  const homes = records.flatMap(({ record, status }) => {
    const parsed = listing.safeParse(record);
    return parsed.success ? [toHome(parsed.data, status)] : [];
  });
  return { homes, skipped: records.length - homes.length };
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
    matchReasons: [],
  };
}
