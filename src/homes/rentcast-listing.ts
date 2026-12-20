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
});

/** RentCast's sale and long-term rental listings responses, as returned by its two endpoints. */
export type RentCastListings = { forSale: unknown; forRent: unknown };

/** Turns RentCast's sale and rental listings responses into Homes, sales first. */
export function homesFromRentCast({ forSale, forRent }: RentCastListings): Home[] {
  return [...toHomes(forSale, "forSale"), ...toHomes(forRent, "forRent")];
}

function toHomes(response: unknown, status: Status): Home[] {
  return z
    .array(listing)
    .parse(response)
    .map((record) => ({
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
    }));
}
