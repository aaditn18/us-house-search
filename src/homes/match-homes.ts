import { type Criteria, type Criterion, criteriaOf, type Miss, similarLimits, statusLabels } from "./criteria.ts";
import type { Home } from "./home.ts";

/** How many Homes a search shows: Matches first, then Similar Homes to fill the rest. */
export const PLACES = 10;

/** How many Matches the widget gets, for the Results Panel's "Show more"; the model still gets the first PLACES. */
export const PANEL_HOMES = 50;

/**
 * What matching found: every Match (GLOSSARY.md), most nice-to-haves met first, then newest listed; and the Similar
 * Homes that fill the places the Matches leave.
 */
export type Matched = { matches: Home[]; similar: Home[] };

/** Matches Homes against a search's Criteria, and finds Similar Homes for the places left. Pure. */
export function matchHomes(homes: Home[], criteria: Criteria, places = PLACES): Matched {
  const list = criteriaOf(criteria);
  const considered = consideredHomes(homes, criteria);
  const musts = list.filter(({ priority }) => priority === "must");
  // A wish is a nice-to-have on its need's fact, so it ranks like any other.
  const wishes = list.flatMap(({ wish }) => (wish ? [wish] : []));
  const nices = [...list.filter(({ priority }) => priority === "nice"), ...wishes];
  // Nice-to-haves never exclude a Home; they only rank the Matches.
  const isMatch = (home: Home) => musts.every(({ meets }) => meets(home));
  const matches = considered.filter(isMatch);
  const niceMet = new Map(matches.map((home) => [home.id, nices.filter(({ meets }) => meets(home)).length]));
  const ranked = matches.sort(
    (a, b) => (niceMet.get(b.id) ?? 0) - (niceMet.get(a.id) ?? 0) || listedTime(b) - listedTime(a),
  );
  const similar = similarHomes(
    considered.filter((home) => !isMatch(home)),
    musts,
    criteria,
    places - ranked.length,
  );
  return {
    matches: ranked.map((home) => ({ ...home, matchReasons: matchReasons(home, list, criteria) })),
    similar: similar.map(({ home }) => ({
      ...home,
      similar: true,
      matchReasons: matchReasons(home, list, criteria),
    })),
  };
}

/** A Home that misses some must-haves, with each miss and the Criterion it misses, in Criteria order. */
type Candidate = { home: Home; misses: (Miss & { of: Criterion })[] };

// Homes close to the search (spec #22): city, must-have ZIPs and Status always met, at least half the other must-haves met,
// never far over the maximum price. Step 1 takes Homes with one Miss within its limit, in turns across the must-haves missed;
// step 2 the rest, fewest and smallest misses first. Unknown-only misses come after known ones of the same rank.
function similarHomes(rest: Home[], musts: Criterion[], criteria: Criteria, places: number): Candidate[] {
  if (places <= 0) return [];
  const fixed = musts.filter(({ miss }) => miss === undefined);
  const missable = musts.flatMap((criterion) => (criterion.miss ? [{ criterion, miss: criterion.miss }] : []));
  const leastMet = Math.floor(missable.length * similarLimits.metShare);
  const { price } = criteria;
  const cap = price?.priority === "must" && price.max !== undefined ? price.max * (1 + similarLimits.priceCap) : null;
  const candidates = rest
    .filter((home) => fixed.every(({ meets }) => meets(home)) && (cap === null || home.price.dollars <= cap))
    .map(
      (home): Candidate => ({
        home,
        misses: missable.flatMap(({ criterion, miss }) => {
          const missed = miss(home);
          return missed ? [{ ...missed, of: criterion }] : [];
        }),
      }),
    )
    .filter(({ misses }) => misses.length > 0 && missable.length - misses.length >= leastMet);

  const unknownOnly = ({ misses }: Candidate) => misses.every(({ words }) => words === null);
  const summed = ({ misses }: Candidate) => misses.reduce((sum, { share }) => sum + share, 0);
  const byRank = (a: Candidate, b: Candidate) =>
    Number(unknownOnly(a)) - Number(unknownOnly(b)) || summed(a) - summed(b) || listedTime(b.home) - listedTime(a.home);

  const isStepOne = ({ misses }: Candidate) => misses.length === 1 && misses[0]?.withinLimit === true;
  // Step 1: one queue per must-have known to be missed, in Criteria order, each smallest Miss first; then one from
  // each in turn. Homes whose only Miss is an unknown fact follow them all, newest first (spec #22 Plan Changes).
  const known = (one: Candidate) => isStepOne(one) && !unknownOnly(one);
  const queues = missable
    .map(({ criterion }) => candidates.filter((one) => known(one) && one.misses[0]?.of === criterion).sort(byRank))
    .filter((queue) => queue.length > 0);
  const stepOne: Candidate[] = [];
  for (let turn = 0; queues.some((queue) => turn < queue.length); turn++) {
    for (const queue of queues) {
      const next = queue[turn];
      if (next) stepOne.push(next);
    }
  }
  const stepTwo = candidates
    .filter((one) => !isStepOne(one))
    .sort((a, b) => a.misses.length - b.misses.length || byRank(a, b));
  const unknownLast = candidates.filter((one) => isStepOne(one) && unknownOnly(one)).sort(byRank);
  return [...stepOne, ...unknownLast, ...stepTwo].slice(0, places);
}

// Every Criterion but city, ZIP and Status, in five groups, each in Criteria order: met must-haves and met
// nice-to-haves (✓), missed must-haves and missed nice-to-haves (✗, naming the Home's own fact), then facts the Home
// has no record of ("? 2,000+ sq ft unknown"). A met wish reads in its need's place ("✓ 4 bd"); a wish missed while
// its need is met is a missed nice-to-have, by its own label ("✗ 4 bd wanted"). With nothing to list, it gets its Status and city.
function matchReasons(home: Home, list: Criterion[], criteria: Criteria): string[] {
  const metMust: string[] = [];
  const metNice: string[] = [];
  const missedMust: string[] = [];
  const missedNice: string[] = [];
  const unknown: string[] = [];
  const add = ({ label, names, priority, reason, miss }: Criterion) => {
    // Every Criterion with a reason says how a Home misses it.
    if (!reason || !miss) return;
    const missed = miss(home);
    if (missed === null) (priority === "must" ? metMust : metNice).push(`✓ ${reason(home)}`);
    else if (missed.words === null) unknown.push(`? ${names?.unknown ?? label} unknown`);
    else (priority === "must" ? missedMust : missedNice).push(`✗ ${missed.words}`);
  };
  for (const criterion of list) {
    const { wish } = criterion;
    // City, ZIPs and Status have no reason: a card never lists them, or their wishes.
    if (!criterion.reason) continue;
    if (!wish || !criterion.meets(home)) add(criterion);
    else if (wish.meets(home)) add({ ...wish, priority: criterion.priority });
    else {
      add(criterion);
      // The need already names the Home's fact, so the wish names only what was wanted.
      missedNice.push(`✗ ${wish.label} wanted`);
    }
  }
  const reasons = [...metMust, ...metNice, ...missedMust, ...missedNice, ...unknown];
  return reasons.length > 0 ? reasons : [`✓ ${statusLabels[home.status]} in ${criteria.city}`];
}

/** The Homes a search looks at: every one, but lots unless the search asks for land. */
export function consideredHomes(homes: Home[], criteria: Criteria): Home[] {
  const landAsked = criteria.propertyTypes?.types.includes("land") ?? false;
  return homes.filter((home) => landAsked || !isLandLike(home));
}

// With none of the facts a building has, a Home is most likely a bare lot, whatever its listing says.
function isLandLike(home: Home): boolean {
  return home.beds === null && home.baths === null && home.squareFeet === null;
}

// An undated Home counts as listed in 1970, so it sorts after every dated one.
function listedTime(home: Home): number {
  return home.listedDate ? Date.parse(home.listedDate) : 0;
}
