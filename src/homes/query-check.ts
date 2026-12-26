import type { Criteria } from "./criteria.ts";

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

/** A field whose stated numbers none of the Criteria's bounds agree with, and the sentence that says so. */
export type Mismatch = { field: "price" | "beds"; message: string };

/**
 * Checks the prices and bed counts the person's request states against ChatGPT's Criteria. A field the request doesn't
 * mention isn't checked, so "cheaper" passes. A stated number agrees when it equals a bound, lies inside a two-sided
 * range ("around $500k" as $450k–$550k), or is one past a one-sided range's bound ("more than 3 beds" as 4+). Pure.
 */
export function checkQuery(query: string, criteria: Criteria): Mismatch | null {
  const fields = [
    { field: "price", stated: statedPrices(query), range: criteria.price, says: dollars, words: priceWords },
    { field: "beds", stated: statedBeds(query), range: criteria.beds, says: beds, words: bedWords },
  ] as const;
  for (const { field, stated, range, says, words } of fields) {
    if (stated.length === 0 || stated.some((value) => agrees(value, range))) continue;
    const applied = range ? words(range) : "not set";
    const message = `The request states ${stated.map(says).join(" and ")}, but criteria.${field} is ${applied}.`;
    return { field, message };
  }
  return null;
}

type Bounds = { min?: number; max?: number };

function agrees(value: number, range: Bounds | undefined): boolean {
  if (!range) return false;
  const { min, max } = range;
  if (min !== undefined && max !== undefined) return min <= value && value <= max;
  // One past is "more than 3" as 4+ or "fewer than 3" as up to 2, which only a one-sided range says.
  const bound = min ?? max;
  return bound !== undefined && Math.abs(value - bound) <= 1;
}

// "$600k", "600,000", "$1.2M", "$2,500/mo", "2.5k a month": a number with a dollar sign, thousands commas or a
// k or M, and not a size such as "1,500+ sq ft". A bare number such as a ZIP is not a price.
const PRICE = /(\$)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|m|million|thousand)?\b/gi;
const SIZE_AFTER = /^\+?\s*(?:sq|square|sf\b|ft\b|feet|acres?\b)/i;
const SCALE: Record<string, number> = { k: 1_000, thousand: 1_000, m: 1_000_000, million: 1_000_000 };

function statedPrices(query: string): number[] {
  return [...query.matchAll(PRICE)].flatMap((match) => {
    const [whole, sign, digits = "", scale] = match;
    const after = query.slice(match.index + whole.length);
    if (SIZE_AFTER.test(after) || !(sign || scale || digits.includes(","))) return [];
    return [Math.round(Number(digits.replaceAll(",", "")) * (scale ? (SCALE[scale.toLowerCase()] ?? 1) : 1))];
  });
}

// "3 bed", "3br", "3-bedroom", "three bedrooms", "4+ beds": one to ten.
const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const BEDS = new RegExp(`\\b(\\d{1,2}|${WORDS.join("|")})\\+?\\s*-?\\s*(?:bed(?:room)?s?|br|bd|bdrm)\\b`, "gi");

function statedBeds(query: string): number[] {
  return [...query.matchAll(BEDS)].flatMap(([, number = ""]) => {
    const value = WORDS.includes(number.toLowerCase()) ? WORDS.indexOf(number.toLowerCase()) + 1 : Number(number);
    return value >= 1 && value <= 10 ? [value] : [];
  });
}

const full = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const dollars = (value: number) => full.format(value);
const beds = (value: number) => `${value} ${value === 1 ? "bed" : "beds"}`;

// "under $450,000", "$450,000–$550,000", "over $500,000", or "$500,000" for exactly that.
function priceWords({ min, max }: Bounds): string {
  if (min !== undefined && max !== undefined) return min === max ? dollars(min) : `${dollars(min)}–${dollars(max)}`;
  if (min !== undefined) return `over ${dollars(min)}`;
  return max === undefined ? "not set" : `under ${dollars(max)}`;
}

// "2 bd", "2–4 bd", "3+ bd", "up to 2 bd".
function bedWords({ min, max }: Bounds): string {
  if (min !== undefined && max !== undefined) return min === max ? `${min} bd` : `${min}–${max} bd`;
  if (min !== undefined) return `${min}+ bd`;
  return max === undefined ? "not set" : `up to ${max} bd`;
}
