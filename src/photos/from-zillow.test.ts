import { expect, test } from "vitest";
import type { Dollars, HomeFacts } from "../homes/home.ts";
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
const nothing: ZillowFacts = { description: null, monthlyHoaFee: null, schools: [], taxHistory: [] };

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
  });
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
  });
});
