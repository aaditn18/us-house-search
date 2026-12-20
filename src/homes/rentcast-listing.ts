import { z } from "zod";
import type { Home } from "./home.ts";

// The fields we use from one RentCast sale listing record (developers.rentcast.io, property listings schema).
const saleListing = z.object({
  id: z.string().min(1),
  addressLine1: z.string().min(1),
  city: z.string(),
  state: z.string(),
  zipCode: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  bedrooms: z.number(),
  bathrooms: z.number(),
  squareFootage: z.number(),
  price: z.number(),
});

/** Turns a RentCast sale listings response into Homes. */
export function homesFromRentCast(listings: unknown): Home[] {
  return z
    .array(saleListing)
    .parse(listings)
    .map((listing) => ({
      id: listing.id,
      status: "forSale",
      price: { dollars: listing.price, per: "total" },
      beds: listing.bedrooms,
      baths: listing.bathrooms,
      squareFeet: listing.squareFootage,
      address: { line: listing.addressLine1, city: listing.city, state: listing.state, zip: listing.zipCode },
      location: { lat: listing.latitude, lng: listing.longitude },
      photoUrl: null,
      matchReasons: [],
    }));
}
