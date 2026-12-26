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
// Every Criterion but city and Status, for a search for sale in Austin.
type SaleFacts = Omit<Criteria, "city" | "status" | "price"> & { price?: PriceRange };
const forSale = (found: Home[], facts: SaleFacts) =>
  matchHomes(found, { city: "Austin, TX", status: "forSale", ...facts }).matches;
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
  const underSixHundred = austin({ status: "forSale", price: { max: 600000 as Dollars, priority: "must" } });
  const fromFiveHundred = austin({
    status: "forSale",
    price: { min: 500000 as Dollars, max: 600000 as Dollars, priority: "must" },
  });
  const rentFrom = austin({ status: "forRent", price: { min: 2500 as Dollars, priority: "must" } });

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
  const found = (facts: SaleFacts) => ids(forSale(sized, facts));

  expect(found({ beds: { min: 3, priority: "must" } })).toEqual(["3bd-2ba-1500", "4bd-2.5ba-unsized"]);
  expect(found({ beds: { max: 3, priority: "must" } })).toEqual(["3bd-2ba-1500", "2bd-2ba-1600"]);
  expect(found({ baths: { min: 2, max: 2, priority: "must" } })).toEqual([
    "3bd-2ba-1500",
    "2bd-2ba-1600",
    "unknown-bd-2ba-1800",
  ]);
  expect(found({ squareFeet: { min: sqft(1500), priority: "must" } })).toEqual([
    "3bd-2ba-1500",
    "2bd-2ba-1600",
    "unknown-bd-2ba-1800",
  ]);
  expect(found({ beds: { min: 3, priority: "must" }, squareFeet: { min: sqft(1500), priority: "must" } })).toEqual([
    "3bd-2ba-1500",
  ]);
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
  const found = (facts: SaleFacts) => ids(forSale(placed, facts));

  expect(found({ zips: { codes: ["78704", "78745"], priority: "must" } })).toEqual([
    "townhouse-78704",
    "condo-78745",
    "untyped-78704",
  ]);
  expect(found({ propertyTypes: { types: ["townhouse", "condo"], priority: "must" } })).toEqual([
    "townhouse-78704",
    "condo-78745",
  ]);
  expect(
    found({
      zips: { codes: ["78704"], priority: "must" },
      propertyTypes: { types: ["townhouse", "condo"], priority: "must" },
    }),
  ).toEqual(["townhouse-78704"]);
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
  const found = (facts: SaleFacts) => ids(forSale(lots, facts));

  expect(found({})).toEqual(["house", "lot-with-a-shed"]);
  expect(found({ propertyTypes: { types: ["land"], priority: "must" } })).toEqual(["bare-lot", "lot-with-a-shed"]);
  expect(found({ propertyTypes: { types: ["singleFamily", "land"], priority: "must" } })).toEqual([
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
  const reasons = (facts: SaleFacts) => forSale([townhouse], facts).map(({ matchReasons }) => matchReasons);

  expect(
    reasons({
      price: { max: 600000 as Dollars, priority: "must" },
      beds: { min: 3, priority: "must" },
      baths: { min: 2, priority: "must" },
    }),
  ).toEqual([["✓ Under $600k", "✓ 3+ bd"]]);
  expect(
    reasons({
      zips: { codes: ["78704"], priority: "must" },
      propertyTypes: { types: ["condo", "townhouse"], priority: "must" },
    }),
  ).toEqual([["✓ Townhouse"]]);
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

test("nice-to-haves never exclude a Home, and Matches rank by most nice-to-haves met, then newest listed", () => {
  const ranked = [
    home("newest-house", "forSale", 580000, "2026-12-10T00:00:00.000Z"),
    home("townhouse", "forSale", 590000, "2026-12-05T00:00:00.000Z", { propertyType: "townhouse" }),
    home("big-townhouse", "forSale", 595000, "2026-12-01T00:00:00.000Z", {
      propertyType: "townhouse",
      squareFeet: sqft(2200),
    }),
    home("older-house", "forSale", 560000, "2026-11-01T00:00:00.000Z"),
  ];

  const found = forSale(ranked, {
    price: { max: 600000 as Dollars, priority: "must" },
    propertyTypes: { types: ["townhouse"], priority: "nice" },
    squareFeet: { min: sqft(2000), priority: "nice" },
  });

  expect(ids(found)).toEqual(["big-townhouse", "townhouse", "newest-house", "older-house"]);
});

test("Match Reasons put met must-haves before met nice-to-haves, at most two, a nice-to-have marked with •", () => {
  const townhouse = home("townhouse", "forSale", 550000, "2026-12-04T00:00:00.000Z", {
    propertyType: "townhouse",
    beds: 3,
    squareFeet: sqft(2200),
  });
  const reasons = (facts: SaleFacts) => forSale([townhouse], facts).map(({ matchReasons }) => matchReasons);

  // Beds come before property types in Criteria order, but the must-have is named first.
  expect(
    reasons({ beds: { min: 3, priority: "nice" }, propertyTypes: { types: ["townhouse"], priority: "must" } }),
  ).toEqual([["✓ Townhouse", "• 3+ bd"]]);
  // A nice-to-have the Home misses is never named; only nice-to-haves met can fill the second place.
  expect(
    reasons({ beds: { min: 4, priority: "nice" }, propertyTypes: { types: ["townhouse"], priority: "nice" } }),
  ).toEqual([["• Townhouse"]]);
});

test("a wish within a need ranks the Homes meeting both first, and names the wish on their cards", () => {
  const found = forSale(
    [
      home("three-bed", "forSale", 500000, "2026-12-10T00:00:00.000Z", { beds: 3 }),
      home("four-bed", "forSale", 520000, "2026-12-01T00:00:00.000Z", { beds: 4 }),
      home("five-bed", "forSale", 540000, "2026-12-05T00:00:00.000Z", { beds: 5 }),
    ],
    { beds: { min: 3, priority: "must", ideally: { min: 4, max: 4 } } },
  );

  // "3+ beds, ideally 4": every one meets the need, and the 4-bed meets the wish too.
  expect(ids(found)).toEqual(["four-bed", "three-bed", "five-bed"]);
  expect(found.map(({ matchReasons }) => matchReasons)).toEqual([["✓ 4 bd"], ["✓ 3+ bd"], ["✓ 3+ bd"]]);
});

test("every kind of Criterion takes a wish the same way: ZIPs, property types and price", () => {
  const found = forSale(
    [
      home("78704-condo", "forSale", 450000, "2026-12-10T00:00:00.000Z", {
        propertyType: "condo",
        address: { line: "1 A St", city: "Austin", state: "TX", zip: "78704" },
      }),
      home("78745-townhouse", "forSale", 480000, "2026-12-01T00:00:00.000Z", {
        propertyType: "townhouse",
        address: { line: "2 B St", city: "Austin", state: "TX", zip: "78745" },
      }),
    ],
    {
      zips: { codes: ["78704", "78745"], priority: "must", ideally: { codes: ["78745"] } },
      propertyTypes: { types: ["townhouse", "condo"], priority: "must", ideally: { types: ["townhouse"] } },
      price: { max: 500000 as Dollars, priority: "must", ideally: { max: 450000 as Dollars } },
    },
  );

  // Each meets one wish more than none: the townhouse in 78745 meets two, the condo under $450k one.
  expect(ids(found)).toEqual(["78745-townhouse", "78704-condo"]);
  expect(found.map(({ matchReasons }) => matchReasons)).toEqual([
    ["✓ Under $500k", "✓ Townhouse"],
    ["✓ Under $450k", "✓ Condo"],
  ]);
});
