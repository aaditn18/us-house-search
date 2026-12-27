import { z } from "zod";
import { handoffUrl } from "./handoff.ts";
import type {
  Dollars,
  Home,
  HomeFacts,
  HomeId,
  IsoDateTime,
  ListingEvent,
  PropertyType,
  SquareFeet,
  Status,
} from "./home.ts";

// A fact RentCast may leave out of a record; we keep it as null so the card can say "unknown".
const optionalFact = z
  .number()
  .nullish()
  .transform((value) => value ?? null);

// A date RentCast may leave out or garble: kept as null, never a reason to skip the record. Both date fields share it,
// so they stay equally lenient.
const optionalDate = z.iso.datetime().nullish().catch(null);

// A fact only the Quick Look shows: one RentCast leaves out or garbles is unknown, never a reason to skip the record.
const lenientNumber = z
  .number()
  .nullish()
  .catch(null)
  .transform((value) => value ?? null);
const lenientText = z
  .string()
  .min(1)
  .nullish()
  .catch(null)
  .transform((value) => value ?? null);

// One event of RentCast's history, keyed by the day it was listed; an unreadable one is left out, not the record.
const historyEvent = z.object({
  event: z.string().min(1),
  price: lenientNumber,
  removedDate: optionalDate.transform((date) => date ?? null),
});
const history = z
  .record(z.string(), z.unknown())
  .nullish()
  .catch(null)
  .transform((events): ListingEvent[] | null => {
    if (!events) return null;
    const read = Object.entries(events).flatMap(([date, value]) => {
      const parsed = historyEvent.safeParse(value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !parsed.success) return [];
      const { event, price, removedDate } = parsed.data;
      return [{ date, event, price: price as Dollars | null, removedDate: removedDate as IsoDateTime | null }];
    });
    // ISO days sort as text; newest first.
    return read.length === 0 ? null : read.sort((a, b) => b.date.localeCompare(a.date));
  });

// RentCast's property types, as its listings schema spells them.
const propertyTypes = new Map<string, PropertyType>([
  ["Single Family", "singleFamily"],
  ["Condo", "condo"],
  ["Townhouse", "townhouse"],
  ["Multi-Family", "multiFamily"],
  ["Apartment", "apartment"],
  ["Manufactured", "manufactured"],
  ["Land", "land"],
]);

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
  // A type we don't know, none, or one that isn't text, is unknown rather than a reason to skip the record.
  propertyType: z
    .string()
    .nullish()
    .catch(null)
    .transform((type) => (type ? propertyTypes.get(type) : undefined) ?? null),
  listedDate: optionalDate.transform((date) => date ?? null),
  // RentCast's listing status (such as "Active"), not a Home's Status, which comes from the endpoint.
  // Read only to require it: a record without one is skipped. The request asks for Active ones only (ADR 0008).
  status: z.string().min(1),
  // When RentCast last saw the Listing active. A record without a readable date sorts last instead of being skipped.
  lastSeenDate: optionalDate
    // 0 (1970), not -Infinity, so two undated records compare as equal rather than NaN.
    .transform((date) => (date ? Date.parse(date) : 0)),
  yearBuilt: lenientNumber,
  lotSize: lenientNumber,
  hoa: z
    .object({ fee: z.number() })
    .nullish()
    .catch(null)
    .transform((hoa) => hoa?.fee ?? null),
  daysOnMarket: lenientNumber,
  mlsName: lenientText,
  mlsNumber: lenientText,
  county: lenientText,
  history,
});

/** RentCast's sale and long-term rental listings responses, as returned by its two endpoints. */
export type RentCastListings = { forSale: unknown; forRent: unknown };

/**
 * The Homes parsed from RentCast, each one's facts for the Quick Look, how many records were skipped for lacking a
 * field a Home needs, and the distinct field paths that made them skip (never the values, so a log line holds no
 * address).
 */
export type ParsedListings = {
  homes: Home[];
  facts: Map<HomeId, HomeFacts>;
  skipped: number;
  skippedFields: string[];
};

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
    if (result.success) {
      const { data } = result;
      return [{ seen: data.lastSeenDate, home: toHome(data, status), facts: toFacts(data) }];
    }
    for (const issue of result.error.issues) skippedFields.add(issue.path.join(".") || "(record)");
    return [];
  });
  // A stable sort keeps sales before rentals on a tie, so the first Listing kept per id is the one that wins.
  parsed.sort((a, b) => b.seen - a.seen);
  const byId = new Map<HomeId, (typeof parsed)[number]>();
  for (const kept of parsed) if (!byId.has(kept.home.id)) byId.set(kept.home.id, kept);
  const kept = [...byId.values()];
  return {
    homes: kept.map(({ home }) => home),
    facts: new Map(kept.map(({ home, facts }) => [home.id, facts])),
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

// The parse above is where these values cross the trust boundary, so this is the one place they get their brands.
function toHome(record: z.infer<typeof listing>, status: Status): Home {
  // The unit (addressLine2) keeps two apartments in one building apart.
  const address = {
    line: [record.addressLine1, record.addressLine2].filter(Boolean).join(", "),
    city: record.city,
    state: record.state,
    zip: record.zipCode,
  };
  return {
    id: record.id as HomeId,
    status,
    propertyType: record.propertyType,
    listedDate: record.listedDate as IsoDateTime | null,
    price: { dollars: record.price as Dollars, per: status === "forRent" ? "month" : "total" },
    beds: record.bedrooms,
    baths: record.bathrooms,
    squareFeet: record.squareFootage as SquareFeet | null,
    address,
    location: { lat: record.latitude, lng: record.longitude },
    photoUrl: null,
    mapUrl: null,
    detailsUrl: handoffUrl(address),
    matchReasons: [],
    similar: false,
  };
}

function toFacts(record: z.infer<typeof listing>): HomeFacts {
  const { price, squareFootage } = record;
  return {
    yearBuilt: record.yearBuilt,
    lotSize: record.lotSize as SquareFeet | null,
    hoaFee: record.hoa as Dollars | null,
    pricePerSquareFoot: squareFootage ? ((Math.round((price / squareFootage) * 100) / 100) as Dollars) : null,
    daysOnMarket: record.daysOnMarket,
    mlsName: record.mlsName,
    mlsNumber: record.mlsNumber,
    county: record.county,
    history: record.history,
  };
}
