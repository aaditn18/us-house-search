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
  matchReasons: string[];
};

/** What search_homes returns as structured content, and what the widget renders. */
export type SearchResult = { query: string; homes: Home[] };
