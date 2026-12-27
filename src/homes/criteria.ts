import type { CoveredCity } from "./covered-cities.ts";
import type { Dollars, Home, PropertyType, SquareFeet, Status } from "./home.ts";

/** Both bounds included. "3+ beds" is { min: 3 }; "3 beds" is { min: 3, max: 3 }. */
export type Bounds<T extends number = number> = { min?: T; max?: T };

/**
 * One fact's Criterion, with its priority and, for a must-have, an optional wish within it: "3+ beds, ideally 4" is
 * { min: 3, priority: "must", ideally: { min: 4, max: 4 } }. Every kind of Criterion takes a wish this one way.
 */
export type Wishful<V> = V & ({ priority: "must"; ideally?: V } | { priority: "nice"; ideally?: never });

/** A range of a count, a size or a price. */
export type Range<T extends number = number> = Wishful<Bounds<T>>;

/** A range of prices: a total for sale, or a rent per month. */
export type PriceRange = Range<Dollars>;

/**
 * A search's Criteria (GLOSSARY.md: Criterion), after the tool's arguments are parsed. Every search has one Status
 * (ADR 0005), so its price is a sale total or a monthly rent.
 */
export type Criteria = {
  city: CoveredCity;
  /** 5-digit ZIPs, any of which a Home may be in. */
  zips?: Wishful<{ codes: string[] }>;
  beds?: Range;
  baths?: Range;
  squareFeet?: Range<SquareFeet>;
  /** The property types, any of which a Home may be. */
  propertyTypes?: Wishful<{ types: PropertyType[] }>;
  status: Status;
  price?: PriceRange;
};

/** Whether a Criterion must be met (GLOSSARY.md: Must-have) or only ranks Homes (Nice-to-have). */
export type Priority = "must" | "nice";

/**
 * One chip above the cards, as the model is told it too: a Criterion, such as "Under $600k" or "Bonus: Townhouse", or an
 * Unchecked Request, such as "Can't check: charming".
 */
export type Chip = { label: string; priority: Priority | "unchecked" };

/** One Criterion of a search: its words and priority, the check matching runs, and how a Match Reason names it. */
export type Criterion = {
  /** The part of the Criteria it comes from. */
  field: keyof Criteria;
  label: string;
  priority: Priority;
  /** Whether a Home meets it. A fact the Home doesn't have on record never meets it. */
  meets: (home: Home) => boolean;
  /**
   * The words a Match Reason uses for a Home meeting it, such as "3+ bd" or "Townhouse". Null for city, ZIP and Status,
   * which hold for every Home shown, so naming them would say nothing.
   */
  reason: ((home: Home) => string) | null;
  /** A wish within this must-have: a nice-to-have on the same fact, shown in this Criterion's chip. */
  wish?: Criterion;
  /**
   * How far a Home that doesn't meet it misses, for Similar Homes; null when the Home meets it. Absent for city, ZIP and
   * Status, which a Similar Home always meets.
   */
  miss?: (home: Home) => Miss | null;
};

/** How far a Home misses one Criterion (GLOSSARY.md: Similar Home). */
export type Miss = {
  /** The miss as a share of its bound, such as 0.05 for $630k against "Under $600k". */
  share: number;
  /** Whether it's within the limit step 1 of Similar Homes allows (GLOSSARY.md: Miss). */
  withinLimit: boolean;
  /** How a card names it, such as "2 bd, 3+ wanted"; null when the fact is unknown, which a card shows as "? … unknown". */
  words: string | null;
};

/** The limits on Similar Homes (spec #22): how far a Miss may go in step 1, and how far any Similar Home may stray. */
export const similarLimits = {
  /** Step 1: price up to 10% past a bound. */
  priceShare: 0.1,
  /** Step 1: beds or baths off by 1. */
  countGap: 1,
  /** Step 1: square feet within 10%. */
  sizeShare: 0.1,
  /** Never more than 25% over a must-have maximum price. */
  priceCap: 0.25,
  /** At least floor(X × 0.5) of the X must-haves other than city, ZIP and Status are met. */
  metShare: 0.5,
  /** A property type that isn't a neighbor counts as a whole miss in step 2's sum. */
  farTypeShare: 1,
} as const;

/** Property types close enough to stand in for each other in step 1; land, multi-family and manufactured have none. */
const neighborTypes: Partial<Record<PropertyType, PropertyType[]>> = {
  singleFamily: ["townhouse"],
  townhouse: ["singleFamily", "condo"],
  condo: ["townhouse", "apartment"],
  apartment: ["condo"],
};

/** How a Status reads on a chip and on a card's tag. */
export const statusLabels: Record<Status, string> = { forSale: "For sale", forRent: "For rent" };

/** A search's Criteria in the order the card's chips show them and Match Reasons name them. */
export function criteriaOf(criteria: Criteria): Criterion[] {
  const { city, zips, status, price, beds, baths, squareFeet, propertyTypes } = criteria;
  const inZips = ({ codes }: { codes: string[] }, priority: Priority): Criterion => ({
    field: "zips",
    label: orList(codes),
    priority,
    reason: null,
    meets: (home) => codes.includes(home.address.zip),
  });
  const inCity: Criterion = { field: "city", label: city, priority: "must", reason: null, meets: () => true };
  // ZIPs wished for with no ZIPs needed lie within the city, so they are the city's wish ("ideally the Domain").
  const list: Criterion[] = [zips?.priority === "nice" ? { ...inCity, wish: inZips(zips, "nice") } : inCity];
  if (zips?.priority === "must") list.push(wishful(zips, inZips));
  list.push({
    field: "status",
    label: statusLabels[status],
    priority: "must",
    reason: null,
    meets: (home) => home.status === status,
  });
  if (price) {
    const priced: Measure<Dollars> = {
      labelOf: (bounds) => priceLabel(status, bounds),
      fact: (home) => home.price.dollars,
      withinLimit: ({ share }) => share <= similarLimits.priceShare,
      missed: (_, { gap, side, bound }) =>
        `${priceAmount(status, gap)} ${side} ${priceAmount(status, bound)}${perMonth(status)}`,
    };
    list.push(rangeCriterion("price", price, priced));
  }
  if (beds)
    list.push(
      rangeCriterion(
        "beds",
        beds,
        counted("bd", (home) => home.beds),
      ),
    );
  if (baths)
    list.push(
      rangeCriterion(
        "baths",
        baths,
        counted("ba", (home) => home.baths),
      ),
    );
  if (squareFeet) {
    const sized: Measure<SquareFeet> = {
      ...counted("sq ft", (home) => home.squareFeet),
      withinLimit: ({ share }) => share <= similarLimits.sizeShare,
    };
    list.push(rangeCriterion("squareFeet", squareFeet, sized));
  }
  if (propertyTypes) {
    list.push(
      wishful(propertyTypes, ({ types }, priority) => ({
        field: "propertyTypes",
        label: capitalized(orList(types.map((type) => typeNames[type]))),
        priority,
        // Only a Home of a known type meets it, so the fallback never shows.
        reason: (home) => capitalized(home.propertyType ? typeNames[home.propertyType] : "unknown type"),
        meets: (home) => home.propertyType !== null && types.includes(home.propertyType),
        miss: ({ propertyType }) => {
          if (propertyType === null) return { share: 0, withinLimit: true, words: null };
          if (types.includes(propertyType)) return null;
          const withinLimit = types.some((type) => neighborTypes[type]?.includes(propertyType) ?? false);
          const words = `${capitalized(typeNames[propertyType])}, not ${orList(types.map((type) => typeNames[type]))}`;
          return { share: withinLimit ? 0 : similarLimits.farTypeShare, withinLimit, words };
        },
      })),
    );
  }
  return list;
}

/** The chips for a search's Criteria, in the order the card shows them. A wish reads inside its need's chip. */
export function chipsFor(criteria: Criteria, uncheckedRequests: string[]): Chip[] {
  return [
    ...criteriaOf(criteria).map(({ label, priority, wish }) => ({ label: chipLabel(label, priority, wish), priority })),
    ...uncheckedRequests.map((request) => ({ label: uncheckedLabel(request), priority: "unchecked" as const })),
  ];
}

/** How an Unchecked Request reads on its chip, such as "Can't check: charming". */
export const uncheckedLabel = (request: string) => `Can't check: ${request}`;

/** How a property type reads on its own, such as "Single-family". */
export const typeLabel = (type: PropertyType) => capitalized(typeNames[type]);

/** A search as the Results Panel refines it and refine_search runs it: its Criteria and Unchecked Requests. */
export type RefinedSearch = { criteria: Criteria; uncheckedRequests: string[] };

/** What a chip shows: one part of the Criteria, or an Unchecked Request. */
export type ChipSource = { field: keyof Criteria } | { request: string };

/** The part of the search the chip with this label shows, or null for a label no chip has. */
export function chipSource({ criteria, uncheckedRequests }: RefinedSearch, label: string): ChipSource | null {
  const request = uncheckedRequests.find((each) => uncheckedLabel(each) === label);
  if (request !== undefined) return { request };
  const chip = criteriaOf(criteria).find(({ label: own, priority, wish }) => chipLabel(own, priority, wish) === label);
  return chip ? { field: chip.field } : null;
}

/**
 * The search without the chip with this label, as the chip's × removes it: null for City and Status, which every
 * search needs, and for a label no chip has.
 */
export function withoutChip(search: RefinedSearch, label: string): RefinedSearch | null {
  const source = chipSource(search, label);
  const { criteria, uncheckedRequests } = search;
  if (!source) return null;
  if ("request" in source) {
    return { criteria, uncheckedRequests: uncheckedRequests.filter((each) => each !== source.request) };
  }
  if (source.field === "city" || source.field === "status") return null;
  const rest = { ...criteria };
  delete rest[source.field];
  return { criteria: rest, uncheckedRequests };
}

/**
 * What changed from one search's Criteria to the next, in the chips' words: "Under $600k" to "Under $540k", a
 * priority change such as "2+ bd" to "Bonus: 2+ bd", an added "2+ ba" or a removed "Condo".
 */
export type Change = { added: string[]; removed: string[]; changed: { from: string; to: string }[] };

/** A Change as the model reads it, one part each: "Under $600k → Under $540k", "added 2+ ba", "removed Condo". */
export function changeParts({ added, removed, changed }: Change): string[] {
  return [
    ...changed.map(({ from, to }) => `${from} → ${to}`),
    ...added.map((words) => `added ${words}`),
    ...removed.map((words) => `removed ${words}`),
  ];
}

/** The change from the previous Criteria to these, each fact paired with its own. */
export function changeBetween(previous: Criteria, criteria: Criteria): Change {
  const [before, after] = [wordsByField(previous), wordsByField(criteria)];
  const change: Change = { added: [], removed: [], changed: [] };
  for (const [field, to] of after) {
    const from = before.get(field);
    if (from === undefined) change.added.push(to);
    else if (from !== to) change.changed.push({ from, to });
  }
  for (const [field, from] of before) if (!after.has(field)) change.removed.push(from);
  return change;
}

// Each fact's chip words. A ZIP wished for with no ZIP needed shares the city's chip, so it is split back out here.
function wordsByField(criteria: Criteria): Map<Criterion["field"], string> {
  const words = new Map<Criterion["field"], string>();
  for (const { field, label, priority, wish } of criteriaOf(criteria)) {
    const own = wish?.field === field ? wish : undefined;
    words.set(field, chipLabel(label, priority, own));
    if (wish && !own) words.set(wish.field, chipLabel(wish.label, wish.priority));
  }
  return words;
}

function chipLabel(label: string, priority: Priority, wish?: Criterion): string {
  const words = wish ? `${label}, ideally ${lowercased(wish.label)}` : label;
  return priority === "nice" ? `Bonus: ${words}` : words;
}

// The one rule for every kind of Criterion: the wish is built the same way as its need, from ideally, as a
// nice-to-have, so a kind added later gets wishes with no code of its own.
function wishful<V>(value: Wishful<V>, make: (value: V, priority: Priority) => Criterion): Criterion {
  const need = make(value, value.priority);
  return value.ideally ? { ...need, wish: make(value.ideally, "nice") } : need;
}

/** How a Home misses a range: by how much, on which side, past which bound. */
type Gap = { gap: number; share: number; side: "under" | "over"; bound: number };

/** One range Criterion's fact, its chip words, and how a miss of it is judged and named. */
type Measure<T extends number> = {
  labelOf: (bounds: Bounds<T>) => string;
  fact: (home: Home) => T | null;
  withinLimit: (gap: Gap) => boolean;
  missed: (value: T, gap: Gap, bounds: Bounds<T>) => string;
};

// A count: off by at most countGap is within the limit, and a miss reads "2 bd, 3+ wanted".
function counted<T extends number>(unit: string, fact: (home: Home) => T | null): Measure<T> {
  return {
    labelOf: (bounds) => rangeLabel(bounds, unit),
    fact,
    withinLimit: ({ gap }) => gap <= similarLimits.countGap,
    missed: (value, _, bounds) => `${count.format(value)} ${unit}, ${lowercased(rangeLabel(bounds, "").trim())} wanted`,
  };
}

// A range Criterion over one of a Home's facts, with its wish; a Home without the fact on record never meets it.
function rangeCriterion<T extends number>(
  field: Criterion["field"],
  range: Range<T>,
  { labelOf, fact, withinLimit, missed }: Measure<T>,
): Criterion {
  return wishful(range, ({ min, max }, priority) => {
    const bounds = { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
    const label = labelOf(bounds);
    const gapOf = (value: number): Gap | null => {
      if (min !== undefined && value < min) {
        return { gap: min - value, share: (min - value) / Math.max(min, 1), side: "under", bound: min };
      }
      if (max !== undefined && value > max) {
        return { gap: value - max, share: (value - max) / Math.max(max, 1), side: "over", bound: max };
      }
      return null;
    };
    return {
      field,
      label,
      priority,
      reason: () => label,
      meets: (home) => {
        const value = fact(home);
        return value !== null && gapOf(value) === null;
      },
      miss: (home) => {
        const value = fact(home);
        if (value === null) return { share: 0, withinLimit: true, words: null };
        const gap = gapOf(value);
        return gap && { share: gap.share, withinLimit: withinLimit(gap), words: missed(value, gap, bounds) };
      },
    };
  });
}

/** How a property type reads inside a sentence; a chip or a Match Reason capitalizes its first word. */
export const typeNames: Record<PropertyType, string> = {
  singleFamily: "single-family",
  condo: "condo",
  townhouse: "townhouse",
  multiFamily: "multi-family",
  apartment: "apartment",
  manufactured: "manufactured",
  land: "land",
};

/** How a property type reads as the title's noun. */
const typePlurals: Record<PropertyType, string> = {
  singleFamily: "single-family homes",
  condo: "condos",
  townhouse: "townhouses",
  multiFamily: "multi-family homes",
  apartment: "apartments",
  manufactured: "manufactured homes",
  land: "land",
};

/**
 * The Results Panel's title, such as "3+ bed homes for sale in Austin, TX under $600k": the must-haves only, since they
 * are what a Match meets; a nice-to-have or a wish only ranks the Homes, and its chip says so.
 */
export function titleFor(criteria: Criteria): string {
  const { city, zips, status, price, beds, baths, squareFeet, propertyTypes } = criteria;
  const must = <V extends { priority: Priority }>(value: V | undefined) => (value?.priority === "must" ? value : null);
  const sized = (range: Range | undefined, unit: string) => {
    const need = must(range);
    // Lower case inside the sentence; the title's first word is capitalized at the end.
    return need ? [lowercased(rangeLabel(need, unit))] : [];
  };
  const sizes = [...sized(beds, "bed"), ...sized(baths, "bath"), ...sized(squareFeet, "sq ft")];
  const lead = sizes.length > 0 ? `${sizes.join(", ")} ` : "";
  const types = must(propertyTypes);
  const noun = types ? orList(types.types.map((type) => typePlurals[type])) : "homes";
  const inZips = must(zips);
  const place = inZips ? `${city} ${orList(inZips.codes)}` : city;
  const priced = must(price);
  const cost = priced ? ` ${pricePhrase(status, priced)}` : "";
  return capitalized(`${lead}${noun} ${lowercased(statusLabels[status])} in ${place}${cost}`);
}

// "under $600k", "over $2,000/mo", "at $400k–$650k": the price chip's words, set inside the title's sentence.
function pricePhrase(status: Status, bounds: Bounds): string {
  const label = priceLabel(status, bounds);
  return bounds.min !== undefined && bounds.max !== undefined ? `at ${label}` : lowercased(label);
}

/** "78704", "78704 or 78745", "single-family, townhouse or condo". */
export function orList(items: string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}

export function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function lowercased(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

const full = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const decimals = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const count = new Intl.NumberFormat("en-US");

// "3+ bd", "Up to 2 ba", "1,500–2,000 sq ft", or "3 bd" for exactly 3.
function rangeLabel({ min, max }: Bounds, unit: string): string {
  if (min !== undefined && max !== undefined) {
    return min === max ? `${count.format(min)} ${unit}` : `${count.format(min)}–${count.format(max)} ${unit}`;
  }
  if (min !== undefined) return `${count.format(min)}+ ${unit}`;
  return `Up to ${count.format(max ?? 0)} ${unit}`;
}

// Sale prices read as people say them ("$600k", "$1.25M") when that form is exact, otherwise in full ("$598,543"), so
// a chip never states a limit other than the one applied. Rents are always in full, per month ("$2,500/mo").
function saleAmount(dollars: number): string {
  if (dollars >= 1_000_000 && dollars % 1_000 === 0) return `$${decimals.format(dollars / 1_000_000)}M`;
  if (dollars >= 1_000 && dollars % 100 === 0) return `$${decimals.format(dollars / 1_000)}k`;
  return full.format(dollars);
}

export function priceAmount(status: Status, dollars: number): string {
  return status === "forRent" ? full.format(dollars) : saleAmount(dollars);
}

export function perMonth(status: Status): string {
  return status === "forRent" ? "/mo" : "";
}

function priceLabel(status: Status, { min, max }: Bounds): string {
  const amount = (dollars: number) => priceAmount(status, dollars);
  const month = perMonth(status);
  if (min !== undefined && max !== undefined) return `${amount(min)}–${amount(max)}${month}`;
  if (max !== undefined) return `Under ${amount(max)}${month}`;
  return `Over ${amount(min ?? 0)}${month}`;
}
