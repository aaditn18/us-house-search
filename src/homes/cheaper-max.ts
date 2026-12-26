import type { Dollars, Home, Status } from "./home.ts";

/** "Cheaper" means this many percent below the median price of the Homes shown. */
export const CHEAPER_PERCENT_BELOW = 10;
/** Rounded down to these steps, so the new max reads as a round number: a sale total, or a rent per month. */
export const CHEAPER_ROUNDED_TO: Record<Status, number> = { forSale: 5000, forRent: 50 };

/** The max price ChatGPT passes for "cheaper", one per Status shown. */
export type CheaperMax = Partial<Record<Status, Dollars>>;

/**
 * For each Status among the Matches shown, 10% below their median price, rounded down to $5,000 or $50. Similar Homes
 * never count: they may cost more than the max, and "cheaper" must never raise it (spec #22 Plan Changes). Pure.
 */
export function cheaperMax(shown: Home[]): CheaperMax {
  const cheaper: CheaperMax = {};
  for (const status of ["forSale", "forRent"] as const) {
    const prices = shown.filter((home) => !home.similar && home.status === status).map(({ price }) => price.dollars);
    if (prices.length === 0) continue;
    const step = CHEAPER_ROUNDED_TO[status];
    // Whole percents keep the arithmetic exact, so a result on a step never rounds down a step too far.
    const below = (median(prices) * (100 - CHEAPER_PERCENT_BELOW)) / 100;
    cheaper[status] = (Math.floor(below / step) * step) as Dollars;
  }
  return cheaper;
}

/** The middle value, or halfway between the middle two. */
export function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
