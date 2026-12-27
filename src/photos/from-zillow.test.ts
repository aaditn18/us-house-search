import { expect, test } from "vitest";
import type { Dollars, HomeFacts, ListingEvent } from "../homes/home.ts";
import { fromZillow } from "./from-zillow.ts";
import type { ZillowFacts } from "./serpapi-photos.ts";

// RentCast's facts for a condo, as open_home answers them; only the HOA fee and the history matter to the rule.
const rentCast: HomeFacts = {
  yearBuilt: 2009,
  lotSize: null,
  hoaFee: 679 as Dollars,
  pricePerSquareFoot: 474.13 as Dollars,
  daysOnMarket: 5,
  mlsName: "UnlockMLS",
  mlsNumber: "1234567",
  county: "Travis",
  history: [{ date: "2026-12-22", event: "Sale Listing", price: 559000 as Dollars, removedDate: null }],
};
// Zillow's facts with nothing in them.
const nothing: ZillowFacts = { description: null, monthlyHoaFee: null, schools: [], taxHistory: [], priceHistory: [] };

test("with nothing from Zillow, there is no From Zillow section", () => {
  expect(fromZillow(rentCast, nothing)).toBeNull();
});

test("an HOA fee both sources have shows once, from RentCast", () => {
  expect(fromZillow(rentCast, { ...nothing, monthlyHoaFee: 679 as Dollars })).toBeNull();
});

test("an HOA fee only Zillow has shows in the From Zillow facts", () => {
  const noHoa = { ...rentCast, hoaFee: null };

  expect(fromZillow(noHoa, { ...nothing, monthlyHoaFee: 350 as Dollars })).toEqual({
    description: null,
    hoaFee: 350,
    schools: [],
    taxHistory: [],
    priceHistory: [],
  });
});

// Zillow's price history, newest first, as the West Ave condo's recorded answer words it.
const listed = (date: string, event: string, price: number) => ({
  date,
  event,
  price: price as Dollars,
  source: "Unlock MLS",
});

test("Zillow's price history shows only the dates RentCast's listings don't cover", () => {
  // A listing still open since Dec 22, 2026, and one from Jan 28 to Jun 3, 2024.
  const history: ListingEvent[] = [
    { date: "2026-12-22", event: "Sale Listing", price: 559000 as Dollars, removedDate: null },
    {
      date: "2024-01-28",
      event: "Sale Listing",
      price: 675000 as Dollars,
      removedDate: "2024-06-03T00:00:00.000Z" as ListingEvent["removedDate"],
    },
  ];
  const zillow = {
    ...nothing,
    priceHistory: [
      listed("2026-12-23", "Listed for sale", 559000),
      // Zillow records a listing a few days before RentCast does, so a week before RentCast's date counts as covered.
      listed("2026-12-17", "Listed for sale", 559000),
      // A week before RentCast's Dec 22 is the last day covered; the day before it is not.
      listed("2026-12-15", "Price change", 569000),
      listed("2026-12-14", "Price change", 574000),
      listed("2026-12-01", "Price change", 579000),
      listed("2024-06-10", "Listing removed", 645000),
      listed("2024-04-03", "Price change", 645000),
      listed("2024-01-28", "Listed for sale", 675000),
      listed("2019-11-27", "Listed for sale", 489500),
    ],
  };

  expect(fromZillow({ ...rentCast, history }, zillow)?.priceHistory.map(({ date }) => date)).toEqual([
    "2026-12-14",
    "2026-12-01",
    "2024-06-10",
    "2019-11-27",
  ]);
});

test("with no RentCast history, all of Zillow's price history shows", () => {
  const zillow = { ...nothing, priceHistory: [listed("2013-04-23", "Listed for sale", 196800)] };

  expect(fromZillow({ ...rentCast, history: null }, zillow)?.priceHistory).toEqual([
    { date: "2013-04-23", event: "Listed for sale", price: 196800, source: "Unlock MLS" },
  ]);
});

test("Zillow adds nothing when its only price history is what RentCast covers", () => {
  const zillow = {
    ...nothing,
    monthlyHoaFee: 679 as Dollars,
    priceHistory: [listed("2026-12-23", "Listed for sale", 559000)],
  };

  expect(fromZillow(rentCast, zillow)).toBeNull();
});

test("the description, schools and tax history pass through as Zillow gives them", () => {
  const zillow: ZillowFacts = {
    ...nothing,
    description: "Corner unit with lake views.",
    schools: [{ name: "Mathews Elementary School", rating: 8, distanceMiles: 0.6 }],
    taxHistory: [{ year: 2025, taxPaid: 9876 as Dollars, value: 512000 as Dollars }],
  };

  expect(fromZillow(rentCast, zillow)).toEqual({
    description: "Corner unit with lake views.",
    hoaFee: null,
    schools: [{ name: "Mathews Elementary School", rating: 8, distanceMiles: 0.6 }],
    taxHistory: [{ year: 2025, taxPaid: 9876, value: 512000 }],
    priceHistory: [],
  });
});
