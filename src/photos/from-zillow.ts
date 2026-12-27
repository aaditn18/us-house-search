import { DAY_MS } from "../cache/api-cache.ts";
import type { Dollars, HomeFacts, ListingEvent } from "../homes/home.ts";
import type { PriceEvent, School, TaxYear, ZillowFacts } from "./serpapi-photos.ts";

/** What the Quick Look's "From Zillow" section shows: only the facts RentCast lacks, so none ever shows twice. */
export type FromZillow = {
  description: string | null;
  /** Zillow's HOA fee per month, only when RentCast has none. */
  hoaFee: Dollars | null;
  schools: School[];
  /** Newest first. */
  taxHistory: TaxYear[];
  /** Newest first. */
  priceHistory: PriceEvent[];
};

// Zillow often dates a listing a few days before RentCast does (the West Ave and Duval test Homes, spike #69), so a
// RentCast listing covers from this many days before its listed date.
const LISTED_EARLIER_DAYS = 7;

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
    priceHistory: zillow.priceHistory.filter(({ date }) => !(rentCast.history ?? []).some(covers(date))),
  };
  const empty =
    shown.description === null &&
    shown.hoaFee === null &&
    shown.schools.length === 0 &&
    shown.taxHistory.length === 0 &&
    shown.priceHistory.length === 0;
  return empty ? null : shown;
}

// Whether a RentCast listing covers a day: from a week before it was listed until it came off the market, or until now
// while it is still listed.
const covers =
  (date: string) =>
  ({ date: listed, removedDate }: ListingEvent): boolean => {
    const day = Date.parse(date);
    const from = Date.parse(listed) - LISTED_EARLIER_DAYS * DAY_MS;
    return day >= from && (removedDate === null || day <= Date.parse(removedDate));
  };
