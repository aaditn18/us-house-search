/** Where a Home stands on the market (GLOSSARY.md: Status); sold and off-market arrive with roadmap #9. */
export type Status = "forSale" | "forRent";

/** What kind of building, or land, a Home is. */
export type PropertyType =
  "singleFamily" | "condo" | "townhouse" | "multiFamily" | "apartment" | "manufactured" | "land";

// A brand keeps two values of one primitive type apart, so a price can never be passed where square feet belong.
declare const brand: unique symbol;
type Branded<T, Name extends string> = T & { readonly [brand]: Name };

/** A Home's provider id, such as RentCast's "4217-Berkman-Dr,-Austin,-TX-78723". */
export type HomeId = Branded<string, "HomeId">;
/** An amount in US dollars. */
export type Dollars = Branded<number, "Dollars">;
/** An area in square feet. */
export type SquareFeet = Branded<number, "SquareFeet">;
/** A date and time in ISO 8601 form, such as "2026-11-02T00:00:00.000Z". */
export type IsoDateTime = Branded<string, "IsoDateTime">;

/** One property the app shows in results (GLOSSARY.md: Home). A null fact is unknown, never guessed. */
export type Home = {
  id: HomeId;
  status: Status;
  propertyType: PropertyType | null;
  /** When the Listing was first listed. */
  listedDate: IsoDateTime | null;
  /** A sale price in total, or a rent per month. */
  price: { dollars: Dollars; per: "total" | "month" };
  beds: number | null;
  baths: number | null;
  squareFeet: SquareFeet | null;
  address: { line: string; city: string; state: string; zip: string };
  location: { lat: number; lng: number };
  photoUrl: null;
  /** Where the card loads a map of the Home's location, or null when maps are off. */
  mapUrl: string | null;
  matchReasons: string[];
};

/**
 * What search_homes returns as structured content, and what the widget renders. The summary is the line the model
 * also gets, such as "10 of 987 Homes in Austin, TX, newest first", so the widget and the chat say the same thing.
 */
export type SearchResult = {
  query: string;
  city: string | null;
  summary: string;
  homes: Home[];
  /** How many Homes the shown ones were picked from. */
  drawnFrom: number;
  /** Whether those are only part of the city's Listings (GLOSSARY.md: Sample). */
  sample: boolean;
  /** The age in days of prices served past their expiry, or null when they are fresh. */
  staleDays: number | null;
};
