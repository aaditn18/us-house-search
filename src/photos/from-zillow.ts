import type { Dollars, HomeFacts } from "../homes/home.ts";
import type { School, TaxYear, ZillowFacts } from "./serpapi-photos.ts";

/**
 * What the Quick Look's "From Zillow" section shows: only the facts RentCast lacks, so none ever shows twice. No listing
 * history or status, which RentCast covers (spec #68, Plan Changes).
 */
export type FromZillow = {
  description: string | null;
  /** Zillow's HOA fee per month, only when RentCast has none. */
  hoaFee: Dollars | null;
  schools: School[];
  /** Newest first. */
  taxHistory: TaxYear[];
};

/**
 * RentCast first, Zillow only for what RentCast lacks (spec #68): the facts the "From Zillow" section shows, or null
 * when Zillow adds nothing.
 */
export function fromZillow(rentCast: HomeFacts, zillow: ZillowFacts): FromZillow | null {
  const shown: FromZillow = {
    description: zillow.description,
    hoaFee: rentCast.hoaFee === null ? zillow.monthlyHoaFee : null,
    schools: zillow.schools,
    taxHistory: zillow.taxHistory,
  };
  const empty =
    shown.description === null && shown.hoaFee === null && shown.schools.length === 0 && shown.taxHistory.length === 0;
  return empty ? null : shown;
}
