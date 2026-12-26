import { type Criteria, type Criterion, criteriaOf, statusLabels } from "./criteria.ts";
import type { Home } from "./home.ts";

// Vision end-state 4: at most two "why it matched" bullets per Home Card.
const MATCH_REASONS = 2;

/** What matching found: every Match (GLOSSARY.md), newest listed first. */
export type Matched = { matches: Home[] };

/** Matches Homes against a search's Criteria. Pure: the caller decides how many to show. */
export function matchHomes(homes: Home[], criteria: Criteria): Matched {
  const list = criteriaOf(criteria);
  const landAsked = criteria.propertyTypes?.types.includes("land") ?? false;
  const matches = homes.filter(
    (home) => (landAsked || !isLandLike(home)) && list.every((criterion) => criterion.meets(home)),
  );
  const ranked = matches.sort((a, b) => listedTime(b) - listedTime(a));
  return { matches: ranked.map((home) => ({ ...home, matchReasons: matchReasons(home, list, criteria) })) };
}

// The first met criteria in Criteria order, or, when the search had nothing beyond city, ZIP and Status, those.
function matchReasons(home: Home, list: Criterion[], criteria: Criteria): string[] {
  const met = list.flatMap(({ reason, meets }) => (reason && meets(home) ? [`✓ ${reason(home)}`] : []));
  return met.length > 0 ? met.slice(0, MATCH_REASONS) : [`✓ ${statusLabels[home.status]} in ${criteria.city}`];
}

// With none of the facts a building has, a Home is most likely a bare lot, whatever its listing says.
function isLandLike(home: Home): boolean {
  return home.beds === null && home.baths === null && home.squareFeet === null;
}

// An undated Home counts as listed in 1970, so it sorts after every dated one.
function listedTime(home: Home): number {
  return home.listedDate ? Date.parse(home.listedDate) : 0;
}
