import { expect, test } from "vitest";
import type { Criteria, PriceRange } from "./criteria.ts";
import type { Dollars, Home, HomeId, IsoDateTime, Status } from "./home.ts";
import { matchHomes } from "./match-homes.ts";

// A Home with only the facts a test cares about; the rest are fixed and never matched on here.
function home(id: string, status: Status, dollars: number, listedDate: string | null): Home {
  return {
    id: id as HomeId,
    status,
    propertyType: "singleFamily",
    listedDate: listedDate as IsoDateTime | null,
    price: { dollars: dollars as Dollars, per: status === "forRent" ? "month" : "total" },
    beds: 3,
    baths: 2,
    squareFeet: null,
    address: { line: id, city: "Austin", state: "TX", zip: "78704" },
    location: { lat: 30.25, lng: -97.75 },
    photoUrl: null,
    mapUrl: null,
    matchReasons: [],
  };
}

const homes = [
  home("sale-579k", "forSale", 579000, "2026-11-02T00:00:00.000Z"),
  home("sale-600k", "forSale", 600000, "2026-12-01T00:00:00.000Z"),
  home("sale-650k", "forSale", 650000, "2026-12-20T00:00:00.000Z"),
  home("sale-undated", "forSale", 450000, null),
  home("rent-2400", "forRent", 2400, "2026-12-10T00:00:00.000Z"),
  home("rent-3100", "forRent", 3100, "2026-12-22T00:00:00.000Z"),
];
const ids = (found: Home[]) => found.map(({ id }) => id);
const austin = (rest: { status: "either" } | { status: "forSale" | "forRent"; price?: PriceRange }): Criteria => ({
  city: "Austin, TX",
  ...rest,
});

test("only Homes of the asked Status match, newest listed first, with undated ones last", () => {
  expect(ids(matchHomes(homes, austin({ status: "forSale" })).matches)).toEqual([
    "sale-650k",
    "sale-600k",
    "sale-579k",
    "sale-undated",
  ]);
  expect(ids(matchHomes(homes, austin({ status: "forRent" })).matches)).toEqual(["rent-3100", "rent-2400"]);
  expect(matchHomes(homes, austin({ status: "either" })).matches).toHaveLength(6);
});

test("a price range keeps Homes priced inside it, both bounds included", () => {
  const underSixHundred = austin({ status: "forSale", price: { max: 600000 as Dollars } });
  const fromFiveHundred = austin({ status: "forSale", price: { min: 500000 as Dollars, max: 600000 as Dollars } });
  const rentFrom = austin({ status: "forRent", price: { min: 2500 as Dollars } });

  expect(ids(matchHomes(homes, underSixHundred).matches)).toEqual(["sale-600k", "sale-579k", "sale-undated"]);
  expect(ids(matchHomes(homes, fromFiveHundred).matches)).toEqual(["sale-600k", "sale-579k"]);
  expect(ids(matchHomes(homes, rentFrom).matches)).toEqual(["rent-3100"]);
});
