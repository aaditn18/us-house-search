/** Where a Home stands on the market (GLOSSARY.md: Status); sold and off-market arrive with roadmap #9. */
export type Status = "forSale" | "forRent";

/** One property the app shows in results (GLOSSARY.md: Home). A null fact is unknown, never guessed. */
export type Home = {
  id: string;
  status: Status;
  /** A sale price in total, or a rent per month. */
  price: { dollars: number; per: "total" | "month" };
  beds: number | null;
  baths: number | null;
  squareFeet: number | null;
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
