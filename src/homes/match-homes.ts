import type { Criteria, PriceRange, StatusCriterion } from "./criteria.ts";
import type { Home } from "./home.ts";

/** What matching found: every Match (GLOSSARY.md), newest listed first. */
export type Matched = { matches: Home[] };

/** Matches Homes against a search's Criteria. Pure: the caller decides how many to show. */
export function matchHomes(homes: Home[], criteria: Criteria): Matched {
  const matches = homes.filter((home) => hasStatus(home, criteria.status) && inRange(home, criteria.price));
  return { matches: matches.sort((a, b) => listedTime(b) - listedTime(a)) };
}

function hasStatus(home: Home, status: StatusCriterion): boolean {
  return status === "either" || home.status === status;
}

function inRange(home: Home, price: PriceRange | undefined): boolean {
  const dollars = home.price.dollars;
  return (price?.min === undefined || dollars >= price.min) && (price?.max === undefined || dollars <= price.max);
}

// An undated Home counts as listed in 1970, so it sorts after every dated one.
function listedTime(home: Home): number {
  return home.listedDate ? Date.parse(home.listedDate) : 0;
}
