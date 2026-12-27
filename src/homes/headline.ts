import { median } from "./cheaper-max.ts";
import {
  type CommuteId,
  type Criteria,
  type Criterion,
  type CriterionId,
  criteriaOf,
  isCommute,
  perMonth,
  priceAmount,
  similarLimits,
  statusLabels,
  withoutCriterion,
} from "./criteria.ts";
import type { Home, PropertyType, Status } from "./home.ts";
import { consideredHomes, matchHomes, PLACES } from "./match-homes.ts";

/** A loosened must-have is named only when the Matches are fewer than this. */
export const HEADLINE_FEW_MATCHES = 10;
/** A loosened must-have is named only when it adds at least this many Matches. */
export const HEADLINE_ADDS_AT_LEAST = 3;
/** A standout's price per square foot is at least this many percent below the median of the Homes like it. */
export const STANDOUT_PERCENT_BELOW = 15;
/** A standout is compared with at least this many Matches shown of its Status and property type, itself included. */
export const STANDOUT_COMPARED = 5;

/**
 * The one fact ChatGPT's reply adds to the cards, and whether it already offers a next step, so the reply skips its
 * own question.
 */
export type Headline = { fact: string; suggestsChange: boolean };

// The must-haves a headline may suggest changing: city, ZIPs and Status say where and what to search.
type Changeable = Exclude<CriterionId, "city" | "zips" | "status">;

/**
 * The first headline that applies (spec #22): what single must-have to drop when nothing matches; with fewer than 10
 * Matches, one that loosened as far as Similar Homes' step 1 allows adds 3 or more; a standout price per square foot
 * among the Matches shown; the Matches' price range; the ZIP with the most Matches. Stated as facts, never as a "best
 * deal". Pure.
 */
export function headlineFor(homes: Home[], criteria: Criteria, matches: Home[]): Headline {
  const musts = criteriaOf(criteria).filter(({ priority }) => priority === "must");
  const changeable = musts.filter(
    (one): one is Criterion & { id: Changeable } => isCommute(one.id) || one.id in loosenedBy,
  );

  if (matches.length === 0) {
    // Counted by running the search without it, so the count is what the person would get.
    const [best] = mostFirst(
      changeable,
      ({ id }) => matchHomes(homes, withoutCriterion(criteria, id), 0).matches.length,
    );
    if (!best || best.count === 0) return { fact: "No single change finds a match.", suggestsChange: false };
    return { fact: `Dropping "${best.item.label}" finds ${matchCount(best.count)}.`, suggestsChange: true };
  }
  if (matches.length < HEADLINE_FEW_MATCHES) {
    const considered = consideredHomes(homes, criteria);
    const added = (loosened: Criterion) =>
      considered.filter((home) => {
        const missed = loosened.miss?.(home);
        const othersMet = musts.every((one) => one === loosened || one.meets(home));
        return missed?.withinLimit === true && missed.words !== null && othersMet;
      }).length;
    const [best] = mostFirst(changeable, added);
    if (best && best.count >= HEADLINE_ADDS_AT_LEAST) {
      const fact = `Loosening "${best.item.label}" ${isCommute(best.item.id) ? placeLoosened : loosenedBy[best.item.id]} adds ${matchCount(best.count)}.`;
      return { fact, suggestsChange: true };
    }
  }
  const fact = standoutAmong(matches.slice(0, PLACES)) ?? priceRange(matches, criteria.status) ?? zipWithMost(matches);
  return { fact, suggestsChange: false };
}

// How far Similar Homes' step 1 lets each kind of must-have be missed, in words.
const placeLoosened = `by up to ${Math.round(similarLimits.placeShare * 100)}%`;
const loosenedBy: Record<Exclude<Changeable, CommuteId>, string> = {
  price: `by up to ${Math.round(similarLimits.priceShare * 100)}%`,
  beds: `by ${similarLimits.countGap}`,
  baths: `by ${similarLimits.countGap}`,
  squareFeet: `by up to ${Math.round(similarLimits.sizeShare * 100)}%`,
  propertyTypes: "to neighboring types",
  "nearby:gym": placeLoosened,
  "nearby:grocery": placeLoosened,
  "nearby:school": placeLoosened,
  "nearby:laundry": placeLoosened,
};

// Each item with its count, most first; ties keep their order, so the Criteria order decides.
function mostFirst<T>(items: T[], countOf: (item: T) => number): { item: T; count: number }[] {
  return items.map((item) => ({ item, count: countOf(item) })).sort((a, b) => b.count - a.count);
}

function matchCount(count: number): string {
  return `${count} ${count === 1 ? "match" : "matches"}`;
}

const statusWords = (status: Status) => statusLabels[status].toLowerCase();
const typesWords: Record<PropertyType, string> = {
  singleFamily: "single-family homes",
  condo: "condos",
  townhouse: "townhouses",
  multiFamily: "multi-family homes",
  apartment: "apartments",
  manufactured: "manufactured homes",
  land: "lots",
};

// The Match with the lowest price per square foot among at least 5 shown of its Status and property type, when it is
// at least 15% below their median; of several, the furthest below.
function standoutAmong(shown: Home[]): string | null {
  const groups = new Map<string, { home: Home; perFoot: number }[]>();
  for (const home of shown) {
    if (!home.propertyType || !home.squareFeet) continue;
    const key = `${home.status} ${home.propertyType}`;
    groups.set(key, [...(groups.get(key) ?? []), { home, perFoot: home.price.dollars / home.squareFeet }]);
  }
  const found = [...groups.values()].flatMap((group) => {
    if (group.length < STANDOUT_COMPARED) return [];
    const middle = median(group.map(({ perFoot }) => perFoot));
    const lowest = group.reduce((low, one) => (one.perFoot < low.perFoot ? one : low));
    const below = Math.floor((1 - lowest.perFoot / middle) * 100);
    return below >= STANDOUT_PERCENT_BELOW ? [{ ...lowest, middle, below, compared: group.length }] : [];
  });
  const best = found.sort((a, b) => b.below - a.below)[0];
  if (!best) return null;
  const { home, perFoot, middle, below, compared } = best;
  // A rent per square foot is a few dollars a month, so it keeps its cents.
  const money = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: home.status === "forRent" ? 2 : 0,
    maximumFractionDigits: home.status === "forRent" ? 2 : 0,
  });
  const likeHomes = `${compared} ${typesWords[home.propertyType ?? "singleFamily"]} ${statusWords(home.status)}`;
  const perMonth = home.status === "forRent" ? " a month" : "";
  return (
    `${home.address.line} has the lowest price per square foot of the ${likeHomes} shown: ${money.format(perFoot)} per ` +
    `sq ft${perMonth}, ${below}% below their median of ${money.format(middle)}.`
  );
}

// "Matches for sale run from $449k to $615k.", or null when every Match has one price, so there is no range to tell.
function priceRange(matches: Home[], status: Status): string | null {
  const prices = matches.map(({ price }) => price.dollars);
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  if (low === high) return null;
  const to = `${priceAmount(status, high)}${perMonth(status)}`;
  return `Matches ${statusWords(status)} run from ${priceAmount(status, low)} to ${to}.`;
}

function zipWithMost(matches: Home[]): string {
  const counts = new Map<string, number>();
  for (const { address } of matches) counts.set(address.zip, (counts.get(address.zip) ?? 0) + 1);
  const most = Math.max(...counts.values());
  const top = [...counts].filter(([, count]) => count === most).map(([zip]) => zip);
  if (matches.length === 1) return `The one match is in ${top[0]}.`;
  if (most === matches.length) return `All ${matches.length} matches are in ${top[0]}.`;
  if (top.length > 1) return `${top.slice(0, -1).join(", ")} and ${top.at(-1)} have the most matches, ${most} each.`;
  return `Most matches are in ${top[0]}: ${most} of ${matches.length}.`;
}
