import { z } from "zod";
import { type City, cityOf } from "./cities.ts";
import { type Bounds, type Criteria, commuteKey, type Priority, type Range } from "./criteria.ts";
import { type Dollars, type Miles, type Minutes, placeKinds, propertyTypes, type SquareFeet } from "./home.ts";
import { SALE_PRICE_FROM } from "./query-check.ts";

// The trust boundary where a search's Criteria arrive, from ChatGPT (search_homes) or from the Results Panel
// (refine_search, and the "All filters" editor, which checks its Criteria here before it sends them): one schema, so
// the panel can never send Criteria the tools reject.

const count = new Intl.NumberFormat("en-US");

// How ChatGPT picks the one Status of a search (ADR 0005); the query check rejects a price that contradicts it.
export const statusOrder =
  "criteria.status is forSale or forRent, never both: the person's words decide ('rent', 'lease' or 'a month' mean " +
  "forRent; 'buy', 'for sale' or 'mortgage' mean forSale and win over 'a month'), otherwise the price " +
  `($${count.format(SALE_PRICE_FROM)} or more is forSale, less is forRent), otherwise forSale.`;

/** What ChatGPT is told when criteria.city isn't a US city and its state. */
export const CITY_RULE =
  "criteria.city must be a US city and its two-letter state, as 'City, ST': fill the state in from the person's words, " +
  "or ask them which state they mean.";

/** The highest price a search takes, in dollars. */
export const PRICE_MOST = 100_000_000;
const dollars = z.number().int("criteria.price must be whole dollars").positive().max(PRICE_MOST);

// must: a Home has to meet it. nice: it only ranks the Homes that meet every must-have.
const priority = z
  .enum(["must", "nice"])
  .describe(
    "must when the person needs it; nice when they would like it, however they say so ('ideally', 'I'd love').",
  );

const IDEALLY =
  "A wish within this must-have, in the same shape: '3+ beds, ideally 4' is beds { min: 3, priority: 'must', " +
  "ideally: { min: 4, max: 4 } }.";

// The two rules every wish follows, whatever its kind: only a must-have takes one, and it lies within that must-have.
const mustOnly = ({ priority, ideally }: { priority: Priority; ideally?: unknown }) =>
  ideally === undefined || priority === "must";
const mustOnlyError = (name: string) => ({
  message: `criteria.${name}.ideally needs priority must; a nice-to-have takes no wish`,
});
const withinError = (name: string) => ({ message: `criteria.${name}.ideally must lie within criteria.${name}` });

export type Bound = { min?: number | undefined; max?: number | undefined };
const ordered = ({ min, max }: Bound) => min === undefined || max === undefined || min <= max;
// A bound the wish leaves open is its need's, since the need already filters on it: "1,500–2,500 sq ft, ideally
// 2,000+" wishes for 2,000–2,500.
export const insideRange = (need: Bound, wish: Bound) => {
  const [min, max] = [wish.min ?? need.min, wish.max ?? need.max];
  return (
    (need.min === undefined || (min !== undefined && min >= need.min)) &&
    (need.max === undefined || (max !== undefined && max <= need.max)) &&
    ordered({ min, max })
  );
};
export const insideList = (need: string[], wish: string[]) => wish.every((item) => need.includes(item));

// A min-max pair, both optional, with min ≤ max, a priority and an optional wish: the shape of every range Criterion.
function rangeInput<T extends z.ZodType<number>>(name: string, bound: T, [least, most]: [string, string]) {
  const pair = { min: bound.optional().describe(least), max: bound.optional().describe(most) };
  return z
    .object({
      ...pair,
      priority,
      ideally: z
        .object(pair)
        .refine(ordered, { message: `criteria.${name}.ideally.min must be at most criteria.${name}.ideally.max` })
        .optional()
        .describe(IDEALLY),
    })
    .refine(ordered, { message: `criteria.${name}.min must be at most criteria.${name}.max` })
    .refine(mustOnly, mustOnlyError(name))
    .refine((range) => range.ideally === undefined || insideRange(range, range.ideally), withinError(name))
    .optional();
}

/** The most bedrooms or bathrooms a search takes. */
export const ROOMS_MOST = 20;
/** The largest size a search takes, in square feet. */
export const SQUARE_FEET_MOST = 100_000;
/** The shortest and longest distance to an Everyday Place a search takes, in miles. */
export const PLACE_MILES = { least: 0.1, most: 10 } as const;
/** The most Commute Locations a search takes. */
export const COMMUTES_MOST = 5;
/** The longest a Commute Location's name and address may be, in characters. */
export const COMMUTE_TEXT = { name: 40, address: 200 } as const;
/** The shortest and longest drive a search takes, in minutes, and the one used when the person gives none. */
export const COMMUTE_MINUTES = { least: 1, most: 120, usual: 30 } as const;
/** The most ZIPs a search takes. */
export const ZIPS_MOST = 10;

const zipList = z
  .array(z.string().regex(/^\d{5}$/, "each of criteria.zips must be 5 digits"))
  .min(1)
  .max(ZIPS_MOST, `criteria.zips takes at most ${ZIPS_MOST} ZIPs`);
const typeList = z.array(z.enum(propertyTypes)).min(1).max(propertyTypes.length);

// A Commute Location's name or address, on one line.
const commuteText = (field: keyof typeof COMMUTE_TEXT) =>
  z
    .string()
    .max(COMMUTE_TEXT[field], `each of criteria.commutes takes a ${field} of at most ${COMMUTE_TEXT[field]} characters`)
    .transform((text) => text.replaceAll(/\s+/g, " ").trim())
    .pipe(z.string().min(1, `each of criteria.commutes needs a ${field}`));

// The tool's criteria argument: the trust boundary where ChatGPT's reading of the request becomes typed Criteria.
export const criteriaInput = z.object({
  city: z
    .string()
    .max(100, "criteria.city must be at most 100 characters")
    // An empty city is none, which the tools then ask for.
    .transform((text, context) => {
      if (text.trim() === "") return undefined;
      const city = cityOf(text);
      if (!city) context.addIssue({ code: "custom", message: CITY_RULE });
      return city ?? z.NEVER;
    })
    .optional()
    .describe(
      "The US city the person asked for, with its two-letter state, as 'City, ST'. Leave out when they named none.",
    ),
  zips: z
    .object({ codes: zipList, priority, ideally: z.object({ codes: zipList }).optional().describe(IDEALLY) })
    .refine(mustOnly, mustOnlyError("zips"))
    .refine(({ codes, ideally }) => ideally === undefined || insideList(codes, ideally.codes), withinError("zips"))
    .optional()
    .describe(
      "5-digit ZIP codes the person named, or that cover a neighborhood or area they named; as a must-have, a " +
        "Home in any qualifies.",
    ),
  status: z.enum(["forSale", "forRent"], { error: statusOrder }).describe(statusOrder),
  price: rangeInput("price", dollars, [
    "The lowest price in dollars: a total for sale, or a rent per month.",
    "The highest price in dollars: a total for sale, or a rent per month.",
  ]),
  beds: rangeInput("beds", z.number().int("criteria.beds must be whole").min(0).max(ROOMS_MOST), [
    "The fewest bedrooms wanted.",
    "The most bedrooms wanted; 0 is a studio.",
  ]),
  baths: rangeInput(
    "baths",
    z.number().multipleOf(0.5, "criteria.baths must be whole or half baths").min(0).max(ROOMS_MOST),
    ["The fewest bathrooms wanted.", "The most bathrooms wanted."],
  ),
  squareFeet: rangeInput(
    "squareFeet",
    z.number().int("criteria.squareFeet must be whole").min(1).max(SQUARE_FEET_MOST),
    ["The smallest size wanted, in square feet.", "The largest size wanted, in square feet."],
  ),
  propertyTypes: z
    .object({ types: typeList, priority, ideally: z.object({ types: typeList }).optional().describe(IDEALLY) })
    .refine(mustOnly, mustOnlyError("propertyTypes"))
    .refine(
      ({ types, ideally }) => ideally === undefined || insideList(types, ideally.types),
      withinError("propertyTypes"),
    )
    .optional()
    .describe("The property types the person accepts; a Home of any of them qualifies. Land only when asked for."),
  nearby: z
    .array(
      z.object({
        kind: z.enum(placeKinds).describe("gym, grocery (a supermarket), school, or laundry (a laundromat)."),
        maxMiles: z
          .number()
          .min(PLACE_MILES.least)
          .max(PLACE_MILES.most)
          .describe("The most miles by road to the closest one: 1 for 'near', 0.5 for 'walking distance'."),
        priority,
      }),
    )
    .max(placeKinds.length)
    .refine((places) => new Set(places.map(({ kind }) => kind)).size === places.length, {
      message: "criteria.nearby takes one entry per kind",
    })
    .optional()
    .describe("Everyday places the person wants close by, one entry per kind, each checked on its own."),
  commutes: z
    .array(
      z.object({
        name: commuteText("name").describe("A short name in the person's words, such as 'office' or 'gym'."),
        address: commuteText("address").describe("The street address or landmark the person gave, never a guess."),
        maxMinutes: z
          .number()
          .int("each of criteria.commutes takes whole minutes")
          .min(COMMUTE_MINUTES.least)
          .max(COMMUTE_MINUTES.most)
          .default(COMMUTE_MINUTES.usual)
          .describe("The longest drive there, in minutes; 30 when the person gives none."),
        priority,
      }),
    )
    .max(COMMUTES_MOST, `criteria.commutes takes at most ${COMMUTES_MOST}`)
    .refine((commutes) => new Set(commutes.map(({ name }) => commuteKey(name))).size === commutes.length, {
      message: "each of criteria.commutes needs a different name",
    })
    .optional()
    .describe("Places the person drives to, such as an office, each checked on its own; at most 5."),
});

export const uncheckedInput = z
  .array(
    z
      .string()
      .trim()
      .min(1, "each of uncheckedRequests must have text")
      .max(60, "each of uncheckedRequests is at most 60 characters"),
  )
  .max(5, "uncheckedRequests takes at most 5")
  .optional()
  // Parsed once here, so no tool shows one request's chip twice.
  .transform((requests) => [...new Set(requests ?? [])])
  .describe("What the person asked for that no criterion can express, in their words, such as 'charming'.");

// An empty range is no bound at all, and an absent bound leaves no key behind. A minimum of 0 holds for every Home with
// the fact on record, so it filters on nothing; kept, it would only hide the Homes whose fact is unknown.
function boundsOf<T extends number>(range: Bound | undefined): Bounds<T> | undefined {
  const min = range?.min === 0 ? undefined : range?.min;
  const max = range?.max;
  if (min === undefined && max === undefined) return undefined;
  return { ...(min === undefined ? {} : { min: min as T }), ...(max === undefined ? {} : { max: max as T }) };
}

// A range with its wish. A need with no bounds but a wish is the wish alone, as a nice-to-have ("ideally 4 beds").
function rangeOf<T extends number>(
  range: (Bound & { priority: Priority; ideally?: Bound | undefined }) | undefined,
): Range<T> | undefined {
  if (!range) return undefined;
  const [need, wish] = [boundsOf<T>(range), boundsOf<T>(range.ideally)];
  if (!need) return wish ? { ...wish, priority: "nice" } : undefined;
  if (range.priority === "nice") return { ...need, priority: "nice" };
  return { ...need, priority: "must", ...(wish ? { ideally: wish } : {}) };
}

const once = <V>(items: V[]) => [...new Set(items)];

/** The parsed argument as Criteria: ranges without empty bounds, prices as Dollars, ZIPs and types without repeats. */
export function toCriteria(city: City, input: z.output<typeof criteriaInput>): Criteria {
  const { status, price, zips, beds, baths, squareFeet, propertyTypes, nearby, commutes } = input;
  const zipCodes: Criteria["zips"] = zips && {
    codes: once(zips.codes),
    ...(zips.priority === "nice"
      ? { priority: "nice" }
      : { priority: "must", ...(zips.ideally ? { ideally: { codes: once(zips.ideally.codes) } } : {}) }),
  };
  const types: Criteria["propertyTypes"] = propertyTypes && {
    types: once(propertyTypes.types),
    ...(propertyTypes.priority === "nice"
      ? { priority: "nice" }
      : {
          priority: "must",
          ...(propertyTypes.ideally ? { ideally: { types: once(propertyTypes.ideally.types) } } : {}),
        }),
  };
  const [bedRange, bathRange, sizeRange] = [rangeOf(beds), rangeOf(baths), rangeOf<SquareFeet>(squareFeet)];
  const facts = {
    ...(zipCodes ? { zips: zipCodes } : {}),
    ...(bedRange ? { beds: bedRange } : {}),
    ...(bathRange ? { baths: bathRange } : {}),
    ...(sizeRange ? { squareFeet: sizeRange } : {}),
    ...(types ? { propertyTypes: types } : {}),
    ...(nearby?.length ? { nearby: nearby.map((place) => ({ ...place, maxMiles: place.maxMiles as Miles })) } : {}),
    ...(commutes?.length
      ? { commutes: commutes.map((commute) => ({ ...commute, maxMinutes: commute.maxMinutes as Minutes })) }
      : {}),
  };
  const priced = rangeOf<Dollars>(price);
  return { city, status, ...facts, ...(priced ? { price: priced } : {}) };
}
