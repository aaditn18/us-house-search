import type { Criteria, Range } from "./criteria.ts";

/** Why ChatGPT's Criteria may on purpose differ from a number the person stated (ADR 0003). */
export const mismatchReasons = [
  "income",
  "monthlyPayment",
  "otherCost",
  "limitRemoved",
  "approximate",
  "other",
] as const;
export type MismatchReason = (typeof mismatchReasons)[number];

/**
 * A price this high or higher is a sale total, and a lower one a monthly rent (ADR 0005): in the cached Austin
 * listings the highest rent is $19,945 a month and the lowest sale price $32,000, so the boundary sits in the gap.
 */
export const SALE_PRICE_FROM = 25_000;

/**
 * A field whose stated numbers none of the Criteria's bounds agree with, or a Status its price contradicts, and the
 * sentence that says so.
 */
export type Mismatch = { field: "price" | "beds" | "status"; message: string };

/**
 * Checks the prices and bed counts the person's request states against ChatGPT's Criteria. A field the request doesn't
 * mention isn't checked, so "cheaper" passes. A stated number agrees when it equals a bound, lies inside a two-sided
 * range ("around $500k" as $450k–$550k), or is one past a bound in the direction its words say ("more than 3 beds" as
 * 4+, "fewer than 3" as up to 2). Then checks the Status against the price: a bound across SALE_PRICE_FROM from it is
 * a mismatch of criteria.status. Pure.
 */
export function checkQuery(query: string, criteria: Criteria): Mismatch | null {
  const fields = [
    { field: "price", stated: statedPrices(query), range: criteria.price, says: dollars, words: priceWords },
    { field: "beds", stated: statedBeds(query), range: criteria.beds, says: beds, words: bedWords },
  ] as const;
  for (const { field, stated, range, says, words } of fields) {
    if (stated.length === 0 || stated.some((number) => agrees(number, range))) continue;
    const applied = range ? words(range) : "not set";
    const said = stated.map(({ value }) => says(value)).join(" and ");
    return { field, message: `The request states ${said}, but criteria.${field} is ${applied}.` };
  }
  return statusMismatch(criteria);
}

// A price bound on the other side of SALE_PRICE_FROM from the Status: a rent of $25,000 or more, or a sale under it.
function statusMismatch({ status, price }: Criteria): Mismatch | null {
  const forSale = status === "forSale";
  const bounds = [price?.min, price?.max].filter((bound) => bound !== undefined);
  const contradicting = bounds.find((bound) => bound >= SALE_PRICE_FROM !== forSale);
  if (contradicting === undefined) return null;
  const means = forSale
    ? `a price under ${dollars(SALE_PRICE_FROM)} is for rent`
    : `a price of ${dollars(SALE_PRICE_FROM)} or more is for sale`;
  const message = `criteria.status is ${status}, but criteria.price has a bound of ${dollars(contradicting)}: ${means}.`;
  return { field: "status", message };
}

/**
 * Whether a mismatchReason agrees with the price it explains: a reason that works a price out (income, a monthly
 * payment, another cost, a rounded figure) needs that price, and a removed limit needs none. Null when it agrees, or
 * for "other", which says nothing about the price; otherwise the sentence for ChatGPT. Pure.
 */
export function reasonDisagrees(reason: MismatchReason, criteria: Criteria): string | null {
  if (reason === "other") return null;
  if (reason === "limitRemoved") {
    return criteria.price
      ? "mismatchReason limitRemoved means the price limit is gone: leave criteria.price out."
      : null;
  }
  if (criteria.price) return null;
  const price =
    reason === "approximate" ? "the price the person roughly said" : "the price range it affords, as you judge";
  const rule = "A mismatchReason explains a price; it never replaces one.";
  return `mismatchReason ${reason} needs criteria.price: ${price}. ${rule}`;
}

type Bounds = Pick<Range, "min" | "max">;

/** A number the request states, and whether the words before it say more than or fewer than. */
type Stated = { value: number; more: boolean; fewer: boolean };

function agrees({ value, more, fewer }: Stated, range: Bounds | undefined): boolean {
  if (!range) return false;
  const { min, max } = range;
  if (min !== undefined && max !== undefined) return min <= value && value <= max;
  return value === min || value === max || (more && value + 1 === min) || (fewer && value - 1 === max);
}

const MORE_BEFORE = /\b(?:more than|greater than|over|above)\s*$/i;
const FEWER_BEFORE = /\b(?:fewer than|less than|under|below)\s*$/i;

function stated(query: string, match: RegExpMatchArray, value: number): Stated {
  const before = query.slice(0, match.index);
  return { value, more: MORE_BEFORE.test(before), fewer: FEWER_BEFORE.test(before) };
}

// "$600k", "600,000", "$1.2M", "$1.2 mil", "$2,500/mo", "2.5k a month": a number with a dollar sign or a scale, or
// with thousands commas when it is 10,000 or more or said per month, and not a size such as "1,500+ sq ft",
// "2,000-3,000 sq ft" or "a 2,000-square-foot home". A bare number such as a ZIP, or "ideally 2,000+" after a size,
// is not a price.
const PRICE = /(\$)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|mm|m|million|mil|thousand)?\b/gi;
const SIZE_AFTER = /^\+?\s*(?:(?:-|–|to|and)\s*[\d,.]+\s*k?\+?\s*)?-?\s*(?:sq|square|sf\b|ft\b|feet|foot|acres?\b)/i;
// "30m to my office" is a drive in minutes, though "1.2m to 1.5m" is two prices.
const DRIVE_AFTER = /^\s*(?:drive\b|commute\b|(?:to|from)\s+(?!\$?\d))/i;
const MONTHLY_AFTER = /^\s*(?:\/\s*mo\b|(?:a|per)\s+month\b|monthly\b)/i;
const SCALE: Record<string, number> = {
  k: 1_000,
  thousand: 1_000,
  m: 1_000_000,
  mm: 1_000_000,
  mil: 1_000_000,
  million: 1_000_000,
};

function statedPrices(query: string): Stated[] {
  return [...query.matchAll(PRICE)].flatMap((match) => {
    const [whole, sign, digits = "", scale] = match;
    const after = query.slice(match.index + whole.length);
    const value = Math.round(Number(digits.replaceAll(",", "")) * (scale ? (SCALE[scale.toLowerCase()] ?? 1) : 1));
    const commasOnly = !sign && !scale;
    if (SIZE_AFTER.test(after)) return [];
    if (!sign && scale?.toLowerCase() === "m" && DRIVE_AFTER.test(after)) return [];
    if (commasOnly && !(digits.includes(",") && (value >= 10_000 || MONTHLY_AFTER.test(after)))) return [];
    return [stated(query, match, value)];
  });
}

// "3 bed", "3br", "4 bds", "3-bedroom", "three bedrooms", "4+ beds": one to ten, never part of "1.5".
const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const BEDS = new RegExp(
  `(?<![\\d.])\\b(\\d{1,2}|${WORDS.join("|")})\\+?\\s*-?\\s*(?:bed(?:room)?s?|brs?|bds?|bdrms?)\\b`,
  "gi",
);

function statedBeds(query: string): Stated[] {
  return [...query.matchAll(BEDS)].flatMap((match) => {
    const number = (match[1] ?? "").toLowerCase();
    const value = WORDS.includes(number) ? WORDS.indexOf(number) + 1 : Number(number);
    return value >= 1 && value <= 10 ? [stated(query, match, value)] : [];
  });
}

const full = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const dollars = (value: number) => full.format(value);
const beds = (value: number) => `${value} ${value === 1 ? "bed" : "beds"}`;

// "under $450,000", "$450,000–$550,000", "over $500,000", or "$500,000" for exactly that. Ranges always have a bound.
function priceWords({ min, max }: Bounds): string {
  if (min !== undefined && max !== undefined) return min === max ? dollars(min) : `${dollars(min)}–${dollars(max)}`;
  return min !== undefined ? `over ${dollars(min)}` : `under ${dollars(max ?? 0)}`;
}

// "2 bd", "2–4 bd", "3+ bd", "up to 2 bd".
function bedWords({ min, max }: Bounds): string {
  if (min !== undefined && max !== undefined) return min === max ? `${min} bd` : `${min}–${max} bd`;
  return min !== undefined ? `${min}+ bd` : `up to ${max ?? 0} bd`;
}
