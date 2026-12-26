import { median } from "./cheaper-max.ts";
import { type Criteria, type Criterion, criteriaOf, priceAmount, similarLimits } from "./criteria.ts";
import type { Home, PropertyType, Status } from "./home.ts";
import { isLandLike, PLACES } from "./match-homes.ts";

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

/**
 * The first headline that applies (spec #22): what single must-have to drop when nothing matches; with fewer than 10
 * Matches, one that loosened as far as Similar Homes' step 1 allows adds 3 or more; a standout price per square foot
 * among the Matches shown; the Matches' price range; the ZIP with the most Matches. Stated as facts, never as a "best
 * deal". Pure.
 */
export function headlineFor(homes: Home[], criteria: Criteria, matches: Home[], shown: Home[]): Headline | null {
  const landAsked = criteria.propertyTypes?.types.includes("land") ?? false;
  const considered = homes.filter((home) => landAsked || !isLandLike(home));
  const musts = criteriaOf(criteria).filter(({ priority }) => priority === "must");
  // City, ZIPs and Status say where and what to search, so a headline never suggests dropping them.
  const droppable = musts.filter(({ field }) => field !== "city" && field !== "zips" && field !== "status");
  const meetsAllBut = (home: Home, skipped: Criterion) => musts.every((one) => one === skipped || one.meets(home));

  if (matches.length === 0) {
    const [best] = mostFirst(droppable, (dropped) => considered.filter((home) => meetsAllBut(home, dropped)).length);
    if (!best || best.count === 0) return { fact: "No single change finds a match.", suggestsChange: false };
    return { fact: `Dropping "${best.item.label}" finds ${matches_(best.count)}.`, suggestsChange: true };
  }
  if (matches.length < PLACES) {
    const added = (loosened: Criterion) =>
      considered.filter((home) => {
        const missed = loosened.miss?.(home);
        return missed?.withinLimit === true && missed.words !== null && meetsAllBut(home, loosened);
      }).length;
    const [best] = mostFirst(droppable, added);
    if (best && best.count >= HEADLINE_ADDS_AT_LEAST) {
      const by = loosenedBy[best.item.field] ?? "a little";
      const fact = `Loosening "${best.item.label}" ${by} adds ${matches_(best.count)}.`;
      return { fact, suggestsChange: true };
    }
  }
  const standout = standoutAmong(shown.filter((home) => !home.similar));
  if (standout) return { fact: standout, suggestsChange: false };
  const range = priceRange(matches);
  if (range) return { fact: range, suggestsChange: false };
  return { fact: zipWithMost(matches), suggestsChange: false };
}

// How far Similar Homes' step 1 lets each kind of must-have be missed, in words.
const loosenedBy: Partial<Record<Criterion["field"], string>> = {
  price: `by up to ${Math.round(similarLimits.priceShare * 100)}%`,
  beds: `by ${similarLimits.countGap}`,
  baths: `by ${similarLimits.countGap}`,
  squareFeet: `by up to ${Math.round(similarLimits.sizeShare * 100)}%`,
  propertyTypes: "to neighboring types",
};

// Each item with its count, most first; ties keep their order, so the Criteria order decides.
function mostFirst<T>(items: T[], countOf: (item: T) => number): { item: T; count: number }[] {
  return items.map((item) => ({ item, count: countOf(item) })).sort((a, b) => b.count - a.count);
}

function matches_(count: number): string {
  return `${count} ${count === 1 ? "match" : "matches"}`;
}

const statusWords: Record<Status, string> = { forSale: "for sale", forRent: "for rent" };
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
function standoutAmong(matches: Home[]): string | null {
  const groups = new Map<string, { home: Home; perFoot: number }[]>();
  for (const home of matches) {
    if (!home.propertyType || !home.squareFeet) continue;
    const key = `${home.status} ${home.propertyType}`;
    groups.set(key, [...(groups.get(key) ?? []), { home, perFoot: home.price.dollars / home.squareFeet }]);
  }
  const found = [...groups.values()].flatMap((group) => {
    if (group.length < STANDOUT_COMPARED) return [];
    const middle = median(group.map(({ perFoot }) => perFoot));
    const lowest = group.reduce((low, one) => (one.perFoot < low.perFoot ? one : low));
    const below = Math.floor((1 - lowest.perFoot / middle) * 100);
    return below >= STANDOUT_PERCENT_BELOW ? [{ ...lowest, middle, below, count: group.length }] : [];
  });
  const best = found.sort((a, b) => b.below - a.below)[0];
  if (!best) return null;
  const { home, perFoot, middle, below, count } = best;
  // A rent per square foot is a few dollars a month, so it keeps its cents.
  const money = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: home.status === "forRent" ? 2 : 0,
  });
  const kind = `${count} ${typesWords[home.propertyType ?? "singleFamily"]} ${statusWords[home.status]}`;
  const perMonth = home.status === "forRent" ? " a month" : "";
  return (
    `${home.address.line} has the lowest price per square foot of the ${kind} shown: ${money.format(perFoot)} per ` +
    `sq ft${perMonth}, ${below}% below their median of ${money.format(middle)}.`
  );
}

// "Matches for sale run from $449k to $615k."; with both Statuses, each in its own words. Null when every Match of
// each Status has one price, so there is no range to tell.
function priceRange(matches: Home[]): string | null {
  const ranges = (["forSale", "forRent"] as const).flatMap((status) => {
    const prices = matches.filter((home) => home.status === status).map(({ price }) => price.dollars);
    if (prices.length === 0) return [];
    const [low, high] = [Math.min(...prices), Math.max(...prices)];
    const perMonth = status === "forRent" ? "/mo" : "";
    return [
      { status, low, high, words: `from ${priceAmount(status, low)} to ${priceAmount(status, high)}${perMonth}` },
    ];
  });
  if (ranges.every(({ low, high }) => low === high)) return null;
  const [only] = ranges;
  if (ranges.length === 1 && only) return `Matches ${statusWords[only.status]} run ${only.words}.`;
  return `Matches run ${ranges.map(({ status, words }) => `${words} ${statusWords[status]}`).join(" and ")}.`;
}

function zipWithMost(matches: Home[]): string {
  const counts = new Map<string, number>();
  for (const { address } of matches) counts.set(address.zip, (counts.get(address.zip) ?? 0) + 1);
  const [zip, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  if (matches.length === 1) return `The one match is in ${zip}.`;
  return count === matches.length
    ? `All ${matches.length} matches are in ${zip}.`
    : `Most matches are in ${zip}: ${count} of ${matches.length}.`;
}
