import type { CoveredCity } from "./covered-cities.ts";
import type { Dollars } from "./home.ts";

/** The Status a search asks for: one of a Home's, or either. */
export type StatusCriterion = "forSale" | "forRent" | "either";

/** A range of prices, both bounds included: a total for sale, or a rent per month. */
export type PriceRange = { min?: Dollars; max?: Dollars };

/**
 * A search's Criteria (GLOSSARY.md: Criterion), after the tool's arguments are parsed. All are Must-haves for now. A
 * price needs one Status, since a sale total and a monthly rent can't share a range.
 */
export type Criteria = { city: CoveredCity } & (
  | { status: "either"; price?: never }
  | { status: "forSale" | "forRent"; price?: PriceRange }
);

/** Whether a Criterion must be met (GLOSSARY.md: Must-have) or only ranks Homes (Nice-to-have). */
export type Priority = "must" | "nice";

/** One Criterion as the card's chip shows it, and as the model is told it, such as "Under $600k". */
export type Chip = { label: string; priority: Priority };

/** How a Status reads on a chip and on a card's tag. */
export const statusLabels: Record<StatusCriterion, string> = {
  forSale: "For sale",
  forRent: "For rent",
  either: "For sale or rent",
};

/** The chips for a search's Criteria, in the order the card shows them. */
export function chipsFor(criteria: Criteria): Chip[] {
  const price = priceLabel(criteria);
  const labels = [criteria.city, statusLabels[criteria.status], ...(price ? [price] : [])];
  return labels.map((label) => ({ label, priority: "must" }));
}

const full = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const decimals = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

// Sale prices read as people say them ("$600k", "$1.25M") when that form is exact, otherwise in full ("$598,543"), so
// a chip never states a limit other than the one applied. Rents are always in full, per month ("$2,500/mo").
function saleAmount(dollars: number): string {
  if (dollars >= 1_000_000 && dollars % 1_000 === 0) return `$${decimals.format(dollars / 1_000_000)}M`;
  if (dollars >= 1_000 && dollars % 100 === 0) return `$${decimals.format(dollars / 1_000)}k`;
  return full.format(dollars);
}

function priceLabel({ status, price }: Criteria): string | null {
  const { min, max } = price ?? {};
  const amount = (dollars: number) => (status === "forRent" ? full.format(dollars) : saleAmount(dollars));
  const perMonth = status === "forRent" ? "/mo" : "";
  if (min !== undefined && max !== undefined) return `${amount(min)}–${amount(max)}${perMonth}`;
  if (max !== undefined) return `Under ${amount(max)}${perMonth}`;
  if (min !== undefined) return `Over ${amount(min)}${perMonth}`;
  return null;
}
