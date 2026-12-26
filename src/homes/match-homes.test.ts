import { expect, test } from "vitest";
import type { Criteria, PriceRange } from "./criteria.ts";
import type { Dollars, Home, HomeId, IsoDateTime, SquareFeet, Status } from "./home.ts";
import { matchHomes } from "./match-homes.ts";

// A Home with only the facts a test cares about; the rest are fixed unless a test overrides them.
function home(id: string, status: Status, dollars: number, listedDate: string | null, facts: Partial<Home> = {}): Home {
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
    ...facts,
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
const sqft = (feet: number) => feet as SquareFeet;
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

test("beds, baths and square feet keep Homes inside each range, and an unknown fact is not met", () => {
  const sized = [
    home("3bd-2ba-1500", "forSale", 500000, "2026-12-04T00:00:00.000Z", { beds: 3, baths: 2, squareFeet: sqft(1500) }),
    home("2bd-2ba-1600", "forSale", 500000, "2026-12-03T00:00:00.000Z", { beds: 2, baths: 2, squareFeet: sqft(1600) }),
    home("4bd-2.5ba-unsized", "forSale", 500000, "2026-12-02T00:00:00.000Z", { beds: 4, baths: 2.5, squareFeet: null }),
    home("unknown-bd-2ba-1800", "forSale", 500000, "2026-12-01T00:00:00.000Z", {
      beds: null,
      baths: 2,
      squareFeet: sqft(1800),
    }),
  ];
  const found = (criteria: Partial<Criteria>) =>
    ids(matchHomes(sized, { ...austin({ status: "forSale" }), ...criteria } as Criteria).matches);

  expect(found({ beds: { min: 3 } })).toEqual(["3bd-2ba-1500", "4bd-2.5ba-unsized"]);
  expect(found({ beds: { max: 3 } })).toEqual(["3bd-2ba-1500", "2bd-2ba-1600"]);
  expect(found({ baths: { min: 2, max: 2 } })).toEqual(["3bd-2ba-1500", "2bd-2ba-1600", "unknown-bd-2ba-1800"]);
  expect(found({ squareFeet: { min: 1500 } })).toEqual(["3bd-2ba-1500", "2bd-2ba-1600", "unknown-bd-2ba-1800"]);
  expect(found({ beds: { min: 3 }, squareFeet: { min: 1500 } })).toEqual(["3bd-2ba-1500"]);
});

test("ZIPs and property types keep the Homes in any of them, and an unknown property type is not met", () => {
  const placed = [
    home("townhouse-78704", "forSale", 500000, "2026-12-04T00:00:00.000Z", { propertyType: "townhouse" }),
    home("condo-78745", "forSale", 500000, "2026-12-03T00:00:00.000Z", {
      propertyType: "condo",
      address: { line: "condo-78745", city: "Austin", state: "TX", zip: "78745" },
    }),
    home("house-78702", "forSale", 500000, "2026-12-02T00:00:00.000Z", {
      address: { line: "house-78702", city: "Austin", state: "TX", zip: "78702" },
    }),
    home("untyped-78704", "forSale", 500000, "2026-12-01T00:00:00.000Z", { propertyType: null }),
  ];
  const found = (criteria: Partial<Criteria>) =>
    ids(matchHomes(placed, { ...austin({ status: "forSale" }), ...criteria } as Criteria).matches);

  expect(found({ zips: ["78704", "78745"] })).toEqual(["townhouse-78704", "condo-78745", "untyped-78704"]);
  expect(found({ propertyTypes: { types: ["townhouse", "condo"] } })).toEqual(["townhouse-78704", "condo-78745"]);
  expect(found({ zips: ["78704"], propertyTypes: { types: ["townhouse", "condo"] } })).toEqual(["townhouse-78704"]);
});

test("a Home with no beds, baths or square feet on record is left out unless the search includes land", () => {
  const lots = [
    home("house", "forSale", 500000, "2026-12-04T00:00:00.000Z"),
    home("bare-lot", "forSale", 300000, "2026-12-03T00:00:00.000Z", {
      propertyType: "land",
      beds: null,
      baths: null,
      squareFeet: null,
    }),
    // A lot with one fact on record is not land-like, so it stays like any Home.
    home("lot-with-a-shed", "forSale", 350000, "2026-12-02T00:00:00.000Z", {
      propertyType: "land",
      beds: 0,
      baths: null,
      squareFeet: null,
    }),
  ];
  const found = (criteria: Partial<Criteria>) =>
    ids(matchHomes(lots, { ...austin({ status: "forSale" }), ...criteria } as Criteria).matches);

  expect(found({})).toEqual(["house", "lot-with-a-shed"]);
  expect(found({ propertyTypes: { types: ["land"] } })).toEqual(["bare-lot", "lot-with-a-shed"]);
  expect(found({ propertyTypes: { types: ["singleFamily", "land"] } })).toEqual([
    "house",
    "bare-lot",
    "lot-with-a-shed",
  ]);
});

test("each Match names its first two met criteria, skipping city, ZIP and Status, and a type by the Home's own", () => {
  const townhouse = home("townhouse", "forSale", 550000, "2026-12-04T00:00:00.000Z", {
    propertyType: "townhouse",
    beds: 3,
    baths: 2.5,
  });
  const reasons = (criteria: Partial<Criteria>, homes = [townhouse]) =>
    matchHomes(homes, { ...austin({ status: "forSale" }), ...criteria } as Criteria).matches.map(
      ({ matchReasons }) => matchReasons,
    );

  expect(reasons({ price: { max: 600000 as Dollars }, beds: { min: 3 }, baths: { min: 2 } })).toEqual([
    ["✓ Under $600k", "✓ 3+ bd"],
  ]);
  expect(reasons({ zips: ["78704"], propertyTypes: { types: ["condo", "townhouse"] } })).toEqual([["✓ Townhouse"]]);
});

test("a Match with nothing else to say gets its Status and city", () => {
  const either = austin({ status: "either" });

  expect(matchHomes(homes, either).matches.map(({ id, matchReasons }) => [id, matchReasons])).toEqual([
    ["rent-3100", ["✓ For rent in Austin, TX"]],
    ["sale-650k", ["✓ For sale in Austin, TX"]],
    ["rent-2400", ["✓ For rent in Austin, TX"]],
    ["sale-600k", ["✓ For sale in Austin, TX"]],
    ["sale-579k", ["✓ For sale in Austin, TX"]],
    ["sale-undated", ["✓ For sale in Austin, TX"]],
  ]);
});
