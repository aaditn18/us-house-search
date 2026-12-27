import type { CoveredCity } from "./covered-cities.ts";
import type { Dollars, Home, Miles, Minutes, PlaceKind, PropertyType, SquareFeet, Status } from "./home.ts";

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

/** Being near one kind of Everyday Place (GLOSSARY.md): at most this many miles by road to the closest one. */
export type Nearby = { kind: PlaceKind; maxMiles: Miles; priority: Priority };

/**
 * One Commute Location (GLOSSARY.md): at most this many minutes' drive to an address or landmark the person gave. No
 * two in a search share a name, ignoring case.
 */
export type Commute = { name: string; address: string; maxMinutes: Minutes; priority: Priority };

/** A Commute Location's name as it is told apart from the others, ignoring case and extra spaces. */
export const commuteKey = (name: string) => name.replaceAll(/\s+/g, " ").trim().toLowerCase();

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
  /** One per kind of Everyday Place, each a Criterion of its own. */
  nearby?: Nearby[];
  /** The Commute Locations, each a Criterion of its own. */
  commutes?: Commute[];
};

/** What tells one Criterion of a search from every other: its part of the Criteria, and for one of several, which. */
export type CriterionId = Exclude<keyof Criteria, "nearby" | "commutes"> | `nearby:${PlaceKind}` | CommuteId;

/** A Commute Location's id, from its name. */
export type CommuteId = `commute:${string}`;
export const commuteId = (name: string): CommuteId => `commute:${commuteKey(name)}`;

/** Whether a Criterion must be met (GLOSSARY.md: Must-have) or only ranks Homes (Nice-to-have). */
export type Priority = "must" | "nice";

/**
 * One chip above the cards, as the model is told it too: a Criterion, such as "Under $600k" or "Preferred: Townhouse", or an
 * Unchecked Request, such as "Can't check: charming".
 */
export type Chip = { label: string; priority: Priority | "unchecked" };

/** One Criterion of a search: its words and priority, the check matching runs, and how a Match Reason names it. */
export type Criterion = {
  id: CriterionId;
  label: string;
  /** What it means beyond its label, so a change to that alone is still a Change: a Commute Location's address. */
  detail?: string;
  /** What a card and a "Can't check" chip call it, when not by its label: "Commute to office" and "office". */
  names?: { unknown: string; unchecked: string };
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
  /** Step 1: the distance to an Everyday Place, or the drive to a Commute Location, up to 20% over. */
  placeShare: 0.2,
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
  const { city, zips, status, price, beds, baths, squareFeet, propertyTypes, nearby, commutes } = criteria;
  const inZips = ({ codes }: { codes: string[] }, priority: Priority): Criterion => ({
    id: "zips",
    label: orList(codes),
    priority,
    reason: null,
    meets: (home) => codes.includes(home.address.zip),
  });
  const inCity: Criterion = { id: "city", label: city, priority: "must", reason: null, meets: () => true };
  // ZIPs wished for with no ZIPs needed lie within the city, so they are the city's wish ("ideally the Domain").
  const list: Criterion[] = [zips?.priority === "nice" ? { ...inCity, wish: inZips(zips, "nice") } : inCity];
  if (zips?.priority === "must") list.push(wishful(zips, inZips));
  list.push({
    id: "status",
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
        id: "propertyTypes",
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
  for (const { kind, maxMiles, priority } of nearby ?? []) {
    const name = capitalized(placeNames[kind]);
    const place = (home: Home) => home.nearby?.[kind] ?? null;
    const measure: Measure<Miles> = {
      labelOf: ({ max }) => `${name} within ${count.format(max ?? maxMiles)} mi`,
      fact: (home) => place(home)?.miles ?? null,
      withinLimit: withinPlaceShare,
      met: (home, miles) => {
        const at = place(home)?.name;
        return `${name} ${milesWords(miles, maxMiles)}${at ? ` · ${at}` : ""}`;
      },
      missed: (miles) => `${name} ${milesWords(miles, maxMiles)}, up to ${count.format(maxMiles)} wanted`,
    };
    list.push(rangeCriterion(`nearby:${kind}`, { max: maxMiles, priority }, measure));
  }
  for (const { name, address, maxMinutes, priority } of commutes ?? []) {
    const measure: Measure<Minutes> = {
      labelOf: ({ max }) => `≤ ${max} min to ${name}`,
      fact: (home) => home.commutes?.[commuteKey(name)] ?? null,
      withinLimit: withinPlaceShare,
      met: (_, minutes) => `${minutes} min to ${name}`,
      missed: (minutes) => `${minutes} min to ${name}, up to ${maxMinutes} wanted`,
    };
    list.push({
      ...rangeCriterion(commuteId(name), { max: maxMinutes, priority }, measure),
      detail: address,
      names: { unknown: `Commute to ${name}`, unchecked: name },
    });
  }
  return list;
}

// Rounded, so a Home exactly 20% over isn't lost to floating point (3.6 mi against 3).
const withinPlaceShare = ({ share }: Gap) => Number(share.toFixed(4)) <= similarLimits.placeShare;

/**
 * Why no Home could be checked against a Criterion in one search: its data is still loading or can't be had now, or a
 * Commute Location's address matched nothing sure enough near the city.
 */
export type WhyNot = "loading" | "unavailable" | "addressNotFound";

/** The Criteria one search couldn't check, by id. They stay in the search, so the next one tries again. */
export type NotChecked = Partial<Record<CriterionId, WhyNot>>;

const whyNotWords: Record<WhyNot, string> = {
  loading: "still loading",
  unavailable: "not available right now",
  addressNotFound: "address not found",
};

/** A Criterion that couldn't be checked, in words: "gym within 1 mi, still loading" or "office, address not found". */
const notCheckedWords = ({ label, names }: Pick<Criterion, "label" | "names">, why: WhyNot) =>
  `${why === "addressNotFound" && names ? names.unchecked : lowercased(label)}, ${whyNotWords[why]}`;

/** Each Criterion a search couldn't check, in words, in the chips' order. */
export function notCheckedIn(criteria: Criteria, notChecked: NotChecked): string[] {
  return criteriaOf(criteria).flatMap((criterion) => {
    const why = notChecked[criterion.id];
    return why ? [notCheckedWords(criterion, why)] : [];
  });
}

/**
 * The chips for a search's Criteria, in the order the card shows them. A wish reads inside its need's chip, and a
 * Criterion the search couldn't check reads "Can't check".
 */
export function chipsFor(criteria: Criteria, uncheckedRequests: string[], notChecked: NotChecked = {}): Chip[] {
  return [
    ...criteriaOf(criteria).map((criterion): Chip => {
      const { id, label, priority, wish } = criterion;
      const why = notChecked[id];
      return why
        ? { label: uncheckedLabel(notCheckedWords(criterion, why)), priority: "unchecked" }
        : { label: chipLabel(label, priority, wish), priority };
    }),
    ...uncheckedRequests.map((request) => ({ label: uncheckedLabel(request), priority: "unchecked" as const })),
  ];
}

/** How an Unchecked Request reads on its chip, such as "Can't check: charming". */
export const uncheckedLabel = (request: string) => `Can't check: ${request}`;

/** How a property type reads on its own, such as "Single-family". */
export const typeLabel = (type: PropertyType) => capitalized(typeNames[type]);

/** A search as the Results Panel refines it and refine_search runs it: its Criteria and Unchecked Requests. */
export type RefinedSearch = { criteria: Criteria; uncheckedRequests: string[] };

/** What a chip shows: one Criterion, or an Unchecked Request. */
export type ChipSource = { id: CriterionId } | { request: string };

/** The part of the search the chip with this label shows, or null for a label no chip has. */
export function chipSource({ criteria, uncheckedRequests }: RefinedSearch, label: string): ChipSource | null {
  const request = uncheckedRequests.find((each) => uncheckedLabel(each) === label);
  if (request !== undefined) return { request };
  const whys = Object.keys(whyNotWords) as WhyNot[];
  const chip = criteriaOf(criteria).find(
    (criterion) =>
      chipLabel(criterion.label, criterion.priority, criterion.wish) === label ||
      whys.some((why) => uncheckedLabel(notCheckedWords(criterion, why)) === label),
  );
  return chip ? { id: chip.id } : null;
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
  if (source.id === "city" || source.id === "status") return null;
  return { criteria: withoutCriterion(criteria, source.id), uncheckedRequests };
}

/** The Criteria without this one Criterion; the others of its kind stay. */
export function withoutCriterion(criteria: Criteria, id: Exclude<CriterionId, "city" | "status">): Criteria {
  if (isNearby(id)) {
    const { nearby = [], ...others } = criteria;
    const kept = nearby.filter(({ kind }) => id !== `nearby:${kind}`);
    return kept.length > 0 ? { ...others, nearby: kept } : others;
  }
  if (isCommute(id)) {
    const { commutes = [], ...others } = criteria;
    const kept = commutes.filter(({ name }) => id !== commuteId(name));
    return kept.length > 0 ? { ...others, commutes: kept } : others;
  }
  const rest = { ...criteria };
  delete rest[id];
  return rest;
}

const isNearby = (id: CriterionId): id is `nearby:${PlaceKind}` => id.startsWith("nearby:");
export const isCommute = (id: CriterionId): id is CommuteId => id.startsWith("commute:");

/**
 * What changed from one search's Criteria to the next, in the chips' words: "Under $600k" to "Under $540k", a
 * priority change such as "2+ bd" to "Preferred: 2+ bd", an added "2+ ba" or a removed "Condo".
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

/** The change from the previous Criteria to these, each Criterion paired with its own. */
export function changeBetween(previous: Criteria, criteria: Criteria): Change {
  const [before, after] = [wordsById(previous), wordsById(criteria)];
  const change: Change = { added: [], removed: [], changed: [] };
  for (const [id, to] of after) {
    const from = before.get(id);
    if (from === undefined) change.added.push(to.words);
    else if (from.detail !== to.detail) {
      change.changed.push({ from: `${from.words} (${from.detail})`, to: `${to.words} (${to.detail})` });
    } else if (from.words !== to.words) change.changed.push({ from: from.words, to: to.words });
  }
  for (const [id, { words }] of before) if (!after.has(id)) change.removed.push(words);
  return change;
}

// Each Criterion's chip words. A ZIP wished for with no ZIP needed shares the city's chip, so it is split back out here.
function wordsById(criteria: Criteria): Map<CriterionId, { words: string; detail?: string | undefined }> {
  const words = new Map<CriterionId, { words: string; detail?: string | undefined }>();
  for (const { id, label, detail, priority, wish } of criteriaOf(criteria)) {
    const own = wish?.id === id ? wish : undefined;
    words.set(id, { words: chipLabel(label, priority, own), detail });
    if (wish && !own) words.set(wish.id, { words: chipLabel(wish.label, wish.priority) });
  }
  return words;
}

function chipLabel(label: string, priority: Priority, wish?: Criterion): string {
  const words = wish ? `${label}, ideally ${lowercased(wish.label)}` : label;
  return priority === "nice" ? `Preferred: ${words}` : words;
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
  /** How a card names meeting it, when not by its label. */
  met?: (home: Home, value: T) => string;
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
  id: CriterionId,
  range: Range<T>,
  { labelOf, fact, withinLimit, missed, met }: Measure<T>,
): Criterion {
  return wishful(range, ({ min, max }, priority) => {
    const bounds = { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
    const label = labelOf(bounds);
    const gapOf = (value: number): Gap | null => {
      if (min !== undefined && value < min) {
        return { gap: min - value, share: (min - value) / (min || 1), side: "under", bound: min };
      }
      if (max !== undefined && value > max) {
        return { gap: value - max, share: (value - max) / (max || 1), side: "over", bound: max };
      }
      return null;
    };
    return {
      id,
      label,
      priority,
      reason: (home) => {
        const value = fact(home);
        return met && value !== null ? met(home, value) : label;
      },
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

/** How a kind of Everyday Place reads inside a sentence. */
export const placeNames: Record<PlaceKind, string> = {
  gym: "gym",
  grocery: "grocery store",
  school: "school",
  laundry: "laundry",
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
 * The Results Panel's title, such as "Townhouses for sale in Austin, TX": only the must-have Property Types (or Homes),
 * the Status and the city, the owner's decision in #71; the chips show every other Criterion.
 */
export function titleFor({ city, status, propertyTypes }: Criteria): string {
  const types = propertyTypes?.priority === "must" ? propertyTypes.types : null;
  const noun = types ? orList(types.map((type) => typePlurals[type])) : "homes";
  return capitalized(`${noun} ${lowercased(statusLabels[status])} in ${city}`);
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

// To a tenth of a mile, unless that lands on the limit's other side: 1.04 mi against 1 never reads as "1 mi, up to 1".
function milesWords(miles: Miles, most: Miles): string {
  if (miles < 0.05) return "under 0.1 mi";
  const tenth = Number(miles.toFixed(1));
  return `${count.format(tenth > most === miles > most ? tenth : miles)} mi`;
}

function priceLabel(status: Status, { min, max }: Bounds): string {
  const amount = (dollars: number) => priceAmount(status, dollars);
  const month = perMonth(status);
  if (min !== undefined && max !== undefined) return `${amount(min)}–${amount(max)}${month}`;
  if (max !== undefined) return `Under ${amount(max)}${month}`;
  return `Over ${amount(min ?? 0)}${month}`;
}
