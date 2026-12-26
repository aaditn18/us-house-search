import { type Criteria, type Criterion, criteriaOf, statusLabels } from "./criteria.ts";
import type { Home } from "./home.ts";

// Vision end-state 4: at most two "why it matched" bullets per Home Card.
const MATCH_REASONS = 2;

/** What matching found: every Match (GLOSSARY.md), most nice-to-haves met first, then newest listed. */
export type Matched = { matches: Home[] };

/** Matches Homes against a search's Criteria. Pure: the caller decides how many to show. */
export function matchHomes(homes: Home[], criteria: Criteria): Matched {
  const list = criteriaOf(criteria);
  const landAsked = criteria.propertyTypes?.types.includes("land") ?? false;
  const musts = list.filter(({ priority }) => priority === "must");
  // A wish is a nice-to-have on its need's fact, so it ranks like any other.
  const wishes = list.flatMap(({ wish }) => (wish ? [wish] : []));
  const nices = [...list.filter(({ priority }) => priority === "nice"), ...wishes];
  // Nice-to-haves never exclude a Home; they only rank the Matches.
  const matches = homes.filter((home) => (landAsked || !isLandLike(home)) && musts.every(({ meets }) => meets(home)));
  const niceMet = new Map(matches.map((home) => [home.id, nices.filter(({ meets }) => meets(home)).length]));
  const ranked = matches.sort(
    (a, b) => (niceMet.get(b.id) ?? 0) - (niceMet.get(a.id) ?? 0) || listedTime(b) - listedTime(a),
  );
  return { matches: ranked.map((home) => ({ ...home, matchReasons: matchReasons(home, list, criteria) })) };
}

// Met must-haves (✓) before met nice-to-haves (•), each in Criteria order; or, when the search had nothing beyond
// city, ZIP and Status that the Home meets, those. A met wish names itself in its need's place ("✓ 4 bd").
function matchReasons(home: Home, list: Criterion[], criteria: Criteria): string[] {
  const met = (priority: Criterion["priority"], mark: string) =>
    list.flatMap((criterion) => {
      const { reason } = criterion.wish?.meets(home) ? criterion.wish : criterion;
      return reason && criterion.priority === priority && criterion.meets(home) ? [`${mark} ${reason(home)}`] : [];
    });
  const reasons = [...met("must", "✓"), ...met("nice", "•")];
  return reasons.length > 0 ? reasons.slice(0, MATCH_REASONS) : [`✓ ${statusLabels[home.status]} in ${criteria.city}`];
}

// With none of the facts a building has, a Home is most likely a bare lot, whatever its listing says.
function isLandLike(home: Home): boolean {
  return home.beds === null && home.baths === null && home.squareFeet === null;
}

// An undated Home counts as listed in 1970, so it sorts after every dated one.
function listedTime(home: Home): number {
  return home.listedDate ? Date.parse(home.listedDate) : 0;
}
