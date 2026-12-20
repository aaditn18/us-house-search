/** One property the app shows in results (GLOSSARY.md: Home). */
export type Home = {
  id: string;
  status: "forSale";
  price: { dollars: number; per: "total" };
  beds: number;
  baths: number;
  squareFeet: number;
  address: { line: string; city: string; state: string; zip: string };
  location: { lat: number; lng: number };
  photoUrl: null;
  matchReasons: string[];
};

/** What search_homes returns as structured content, and what the widget renders. */
export type SearchResult = { query: string; homes: Home[] };
