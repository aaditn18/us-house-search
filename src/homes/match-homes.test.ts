import { expect, test } from "vitest";
import type { Commute, Criteria, PriceRange, Priority } from "./criteria.ts";
import type { Dollars, Home, HomeId, IsoDateTime, Miles, Minutes, PlaceKind, SquareFeet, Status } from "./home.ts";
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
    detailsUrl: "https://www.zillow.com/homes/test_rb/",
    matchReasons: [],
    similar: false,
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
const forSaleSplit = (found: Home[], facts: SaleFacts) =>
  matchHomes(found, { city: "Austin, TX", status: "forSale", ...facts });
const austin = (rest: Omit<Criteria, "city">): Criteria => ({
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

test("each Match names every met criterion, skipping city, ZIP and Status, and a type by the Home's own", () => {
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
  ).toEqual([["✓ Under $600k", "✓ 3+ bd", "✓ 2+ ba"]]);
  expect(
    reasons({
      zips: { codes: ["78704"], priority: "must" },
      propertyTypes: { types: ["condo", "townhouse"], priority: "must" },
    }),
  ).toEqual([["✓ Townhouse"]]);
});

test("a Match with nothing else to say gets its Status and city", () => {
  const reasons = (status: Status) =>
    matchHomes(homes, austin({ status })).matches.map(({ id, matchReasons }) => [id, matchReasons]);

  expect(reasons("forRent")).toEqual([
    ["rent-3100", ["✓ For rent in Austin, TX"]],
    ["rent-2400", ["✓ For rent in Austin, TX"]],
  ]);
  expect(reasons("forSale")[0]).toEqual(["sale-650k", ["✓ For sale in Austin, TX"]]);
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

test("Match Reasons put met must-haves before met nice-to-haves, both ✓, then a missed nice-to-have with ✗", () => {
  const townhouse = home("townhouse", "forSale", 550000, "2026-12-04T00:00:00.000Z", {
    propertyType: "townhouse",
    beds: 3,
    squareFeet: sqft(2200),
  });
  const reasons = (facts: SaleFacts) => forSale([townhouse], facts).map(({ matchReasons }) => matchReasons);

  // Beds come before property types in Criteria order, but the must-have is named first.
  expect(
    reasons({ beds: { min: 3, priority: "nice" }, propertyTypes: { types: ["townhouse"], priority: "must" } }),
  ).toEqual([["✓ Townhouse", "✓ 3+ bd"]]);
  // A nice-to-have the Home misses comes after the ones it meets, naming the Home's own fact.
  expect(
    reasons({ beds: { min: 4, priority: "nice" }, propertyTypes: { types: ["townhouse"], priority: "nice" } }),
  ).toEqual([["✓ Townhouse", "✗ 3 bd, 4+ wanted"]]);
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
  // A missed wish is a missed nice-to-have beside its met need.
  expect(found.map(({ matchReasons }) => matchReasons)).toEqual([
    ["✓ 4 bd"],
    ["✓ 3+ bd", "✗ 4 bd wanted"],
    ["✓ 3+ bd", "✗ 4 bd wanted"],
  ]);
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
    ["✓ Under $500k", "✓ Townhouse", "✗ Under $450k wanted"],
    ["✓ Under $450k", "✓ Condo", "✗ Townhouse wanted"],
  ]);
});

// "Under $600k, 3+ bd, a house", for sale: three other must-haves, so a Similar Home meets at least one of them.
const similarSearch = (() => {
  const day = "2026-12-01T00:00:00.000Z";
  const sale = (id: string, dollars: number, facts: Partial<Home> = {}) => home(id, "forSale", dollars, day, facts);
  return {
    criteria: {
      city: "Austin, TX",
      status: "forSale",
      price: { max: 600000 as Dollars, priority: "must" },
      beds: { min: 3, priority: "must" },
      propertyTypes: { types: ["singleFamily"], priority: "must" },
    } satisfies Criteria,
    homes: [
      sale("match", 550000),
      sale("price-5pct-over", 630000),
      sale("price-2pct-over", 612000),
      sale("one-bed-short", 500000, { beds: 2 }),
      sale("townhouse", 500000, { propertyType: "townhouse" }),
      sale("condo", 500000, { propertyType: "condo" }),
      sale("price-20pct-over", 720000),
      sale("price-30pct-over", 780000),
      sale("two-misses", 630000, { beds: 2 }),
      sale("misses-all", 640000, { beds: 1, propertyType: "condo" }),
      home("for-rent", "forRent", 2000, day),
    ],
  };
})();

test("Similar Homes fill the places after the Matches: one Miss within its limit first, taking turns across kinds of miss", () => {
  const { matches, similar } = matchHomes(similarSearch.homes, similarSearch.criteria);

  expect(ids(matches)).toEqual(["match"]);
  expect(ids(similar)).toEqual([
    // Step 1, one miss within its limit, in turns of price, beds and type, smallest miss first within a kind.
    "price-2pct-over",
    "one-bed-short",
    "townhouse",
    "price-5pct-over",
    // Step 2: fewest misses, then smallest summed miss. A condo isn't a house's neighbor, so it's past the limit.
    "price-20pct-over",
    "condo",
    "two-misses",
  ]);
  // Never more than 25% over the maximum price, never fewer than half the other must-haves met, never another Status.
  expect(similar.every(({ similar }) => similar)).toBe(true);
  expect(matches.every(({ similar }) => !similar)).toBe(true);
});

test("Similar Homes fill only the places the Matches leave", () => {
  expect(ids(matchHomes(similarSearch.homes, similarSearch.criteria, 3).similar)).toEqual([
    "price-2pct-over",
    "one-bed-short",
  ]);
});

test("a Similar Home's card names every met criterion, then each miss with the Home's own fact", () => {
  const { similar } = matchHomes(similarSearch.homes, similarSearch.criteria);
  const reasons = Object.fromEntries(similar.map(({ id, matchReasons }) => [id, matchReasons]));

  expect(reasons["price-2pct-over"]).toEqual(["✓ 3+ bd", "✓ Single-family", "✗ $12k over $600k"]);
  expect(reasons["one-bed-short"]).toEqual(["✓ Under $600k", "✓ Single-family", "✗ 2 bd, 3+ wanted"]);
  expect(reasons.townhouse).toEqual(["✓ Under $600k", "✓ 3+ bd", "✗ Townhouse, not single-family"]);
});

test("a Home missing only an unknown fact is similar, after known misses, and its gap reads unknown, last", () => {
  const day = "2026-12-01T00:00:00.000Z";
  const { matches, similar } = forSaleSplit(
    [
      home("unknown-beds", "forSale", 500000, day, { beds: null }),
      home("two-beds", "forSale", 500000, day, { beds: 2 }),
    ],
    { price: { max: 600000 as Dollars, priority: "must" }, beds: { min: 3, priority: "must" } },
  );

  expect(ids(matches)).toEqual([]);
  expect(ids(similar)).toEqual(["two-beds", "unknown-beds"]);
  expect(similar.map(({ matchReasons }) => matchReasons)).toEqual([
    ["✓ Under $600k", "✗ 2 bd, 3+ wanted"],
    ["✓ Under $600k", "? 3+ bd unknown"],
  ]);
});

test("a Similar Home never leaves the must-have ZIPs, and property types neighbor only as the spec lists", () => {
  const sale = (id: string, listedDate: string, facts: Partial<Home>) => home(id, "forSale", 500000, listedDate, facts);
  const elsewhere = { address: { line: "x", city: "Austin", state: "TX", zip: "78745" } };
  const { similar } = forSaleSplit(
    [
      sale("apartment", "2026-12-20T00:00:00.000Z", { propertyType: "apartment" }),
      sale("house", "2026-12-10T00:00:00.000Z", { propertyType: "singleFamily" }),
      sale("condo", "2026-12-05T00:00:00.000Z", { propertyType: "condo" }),
      sale("townhouse-elsewhere", "2026-12-25T00:00:00.000Z", { propertyType: "townhouse", ...elsewhere }),
    ],
    { zips: { codes: ["78704"], priority: "must" }, propertyTypes: { types: ["townhouse"], priority: "must" } },
  );

  // A house and a condo neighbor a townhouse (step 1, newest first); an apartment doesn't (step 2).
  expect(ids(similar)).toEqual(["house", "condo", "apartment"]);
});

test("the limits a Miss stays within in step 1: baths off by 1, square feet within 10%, price within 10%", () => {
  const day = "2026-12-01T00:00:00.000Z";
  const sale = (id: string, dollars: number, facts: Partial<Home>) => home(id, "forSale", dollars, day, facts);
  const { similar } = forSaleSplit(
    [
      sale("one-bath-short", 500000, { baths: 1, squareFeet: sqft(2200) }),
      sale("two-baths-short", 500000, { baths: 0, squareFeet: sqft(2200) }),
      sale("size-7pct-short", 500000, { squareFeet: sqft(1850) }),
      sale("size-12pct-short", 500000, { squareFeet: sqft(1750) }),
      sale("price-2pct-under", 490000, { squareFeet: sqft(2200) }),
      sale("price-4pct-under", 480000, { squareFeet: sqft(2200) }),
      sale("price-14pct-under", 430000, { squareFeet: sqft(2200) }),
    ],
    {
      price: { min: 500000 as Dollars, priority: "must" },
      baths: { min: 2, priority: "must" },
      squareFeet: { min: sqft(2000), priority: "must" },
    },
  );

  // Step 1 in turns of price, baths and square feet; then step 2, smallest share of its bound first.
  expect(ids(similar)).toEqual([
    "price-2pct-under",
    "one-bath-short",
    "size-7pct-short",
    "price-4pct-under",
    "size-12pct-short",
    "price-14pct-under",
    "two-baths-short",
  ]);
  // Each misses one Criterion, which its card names after the two it meets.
  expect(similar.map(({ matchReasons }) => matchReasons.at(-1))).toEqual([
    "✗ $10k under $500k",
    "✗ 1 ba, 2+ wanted",
    "✗ 1,850 sq ft, 2,000+ wanted",
    "✗ $20k under $500k",
    "✗ 1,750 sq ft, 2,000+ wanted",
    "✗ $70k under $500k",
    "✗ 0 ba, 2+ wanted",
  ]);
});

test("a studio search ranks the Homes with fewer beds first", () => {
  const day = "2026-12-01T00:00:00.000Z";
  const rent = (id: string, beds: number, listedDate = day) => home(id, "forRent", 1800, listedDate, { beds });
  const { similar } = matchHomes(
    [rent("three-bed", 3, "2026-12-20T00:00:00.000Z"), rent("two-bed", 2), rent("one-bed", 1)],
    {
      city: "Austin, TX",
      status: "forRent",
      price: { max: 2000 as Dollars, priority: "must" },
      beds: { max: 0, priority: "must" },
    },
  );

  expect(ids(similar)).toEqual(["one-bed", "two-bed", "three-bed"]);
});

test("a wished ZIP never limits Similar Homes: only must-have ZIPs do", () => {
  const day = "2026-12-01T00:00:00.000Z";
  const elsewhere = { beds: 2, address: { line: "x", city: "Austin", state: "TX", zip: "78745" } };
  const { similar } = forSaleSplit([home("two-beds-elsewhere", "forSale", 500000, day, elsewhere)], {
    zips: { codes: ["78758", "78759"], priority: "nice" },
    beds: { min: 3, priority: "must" },
  });

  expect(ids(similar)).toEqual(["two-beds-elsewhere"]);
});

test("in step 1, Homes missing only an unknown fact wait until every known Miss within its limit is shown", () => {
  const sale = (id: string, dollars: number, listedDate: string, squareFeet: number | null) =>
    home(id, "forSale", dollars, listedDate, { squareFeet: squareFeet === null ? null : sqft(squareFeet) });
  const { similar } = forSaleSplit(
    [
      sale("size-unknown-newer", 500000, "2026-12-20T00:00:00.000Z", null),
      sale("size-unknown-older", 500000, "2026-12-10T00:00:00.000Z", null),
      sale("size-5pct-short", 500000, "2026-12-01T00:00:00.000Z", 1900),
      sale("price-2pct-over", 612000, "2026-12-01T00:00:00.000Z", 2100),
      sale("price-4pct-over", 624000, "2026-12-01T00:00:00.000Z", 2100),
      sale("price-8pct-over", 648000, "2026-12-01T00:00:00.000Z", 2100),
    ],
    { price: { max: 600000 as Dollars, priority: "must" }, squareFeet: { min: sqft(2000), priority: "must" } },
  );

  expect(ids(similar)).toEqual([
    "price-2pct-over",
    "size-5pct-short",
    "price-4pct-over",
    "price-8pct-over",
    "size-unknown-newer",
    "size-unknown-older",
  ]);
});

test("every card lists every Criterion but city, ZIP and Status: met, then missed, then unknown", () => {
  const day = "2026-12-01T00:00:00.000Z";
  const sale = (id: string, dollars: number, facts: Partial<Home>) => home(id, "forSale", dollars, day, facts);
  const { matches, similar } = forSaleSplit(
    [
      sale("match", 550000, { beds: 4, baths: 1, squareFeet: sqft(2100), propertyType: "townhouse" }),
      sale("similar", 630000, { beds: 3, baths: 2, squareFeet: null, propertyType: "singleFamily" }),
    ],
    {
      price: { max: 600000 as Dollars, priority: "must" },
      beds: { min: 3, priority: "must", ideally: { min: 4, max: 4 } },
      baths: { min: 2, priority: "nice" },
      squareFeet: { min: sqft(2000), priority: "must" },
      propertyTypes: { types: ["townhouse"], priority: "nice" },
    },
  );

  // Met must-haves, met nice-to-haves, missed must-haves, missed nice-to-haves, unknown; Criteria order in each.
  // A met wish reads in its need's place ("4 bd"); a missed one is a missed nice-to-have, named by its own label.
  expect(matches.map(({ matchReasons }) => matchReasons)).toEqual([
    ["✓ Under $600k", "✓ 4 bd", "✓ 2,000+ sq ft", "✓ Townhouse", "✗ 1 ba, 2+ wanted"],
  ]);
  expect(similar.map(({ matchReasons }) => matchReasons)).toEqual([
    [
      "✓ 3+ bd",
      "✓ 2+ ba",
      "✗ $30k over $600k",
      "✗ 4 bd wanted",
      "✗ Single-family, not townhouse",
      "? 2,000+ sq ft unknown",
    ],
  ]);
});

test("a Home that misses a need lists only the need, even when it meets the need's wish", () => {
  const day = "2026-12-01T00:00:00.000Z";
  const { similar } = forSaleSplit(
    [
      home("too-big", "forSale", 500000, day, { squareFeet: sqft(3000) }),
      home("two-beds", "forSale", 500000, day, { beds: 2, squareFeet: sqft(2000) }),
    ],
    {
      price: { max: 600000 as Dollars, priority: "must" },
      beds: { min: 3, priority: "must", ideally: { min: 4, max: 4 } },
      // "1,500–2,500 sq ft, ideally 2,000+": 3,000 sq ft misses the need but meets the wish.
      squareFeet: { min: sqft(1500), max: sqft(2500), priority: "must", ideally: { min: sqft(2000) } },
    },
  );

  expect(similar.map(({ id, matchReasons }) => [id, matchReasons])).toEqual([
    ["two-beds", ["✓ Under $600k", "✓ 2,000+ sq ft", "✗ 2 bd, 3+ wanted"]],
    ["too-big", ["✓ Under $600k", "✓ 3+ bd", "✗ 3,000 sq ft, 1,500–2,500 wanted", "✗ 4 bd wanted"]],
  ]);
});

// A Home with these road miles to its closest places; a kind given null has no route to any.
const near = (id: string, nearby: Record<string, number | null>, facts: Partial<Home> = {}) =>
  home(id, "forSale", 500000, null, {
    nearby: Object.fromEntries(
      Object.entries(nearby).map(([kind, miles]) => [
        kind,
        miles === null ? null : { miles: miles as Miles, name: `${kind} on 5th` },
      ]),
    ),
    ...facts,
  });
const within = (kind: PlaceKind, miles: number, priority: Priority = "must") => ({
  kind,
  maxMiles: miles as Miles,
  priority,
});

test("a must-have Everyday Place keeps only the Homes within its miles by road, the bound included", () => {
  const found = forSaleSplit([near("close", { gym: 0.8 }), near("edge", { gym: 1 }), near("far", { gym: 1.5 })], {
    nearby: [within("gym", 1)],
  });

  expect(ids(found.matches)).toEqual(["close", "edge"]);
  expect(found.matches[0]?.matchReasons).toEqual(["✓ Gym 0.8 mi · gym on 5th"]);
});

test("a Home is checked against each Everyday Place on its own, and a nice-to-have one only ranks", () => {
  const homes = [near("gym-only", { gym: 0.5, school: 3 }), near("both", { gym: 0.9, school: 0.4 })];

  const both = forSaleSplit(homes, { nearby: [within("gym", 1), within("school", 1)] });
  expect(ids(both.matches)).toEqual(["both"]);
  const ranked = forSaleSplit(homes, { nearby: [within("gym", 1), within("school", 1, "nice")] });
  expect(ids(ranked.matches)).toEqual(["both", "gym-only"]);
  expect(ranked.matches[1]?.matchReasons).toEqual(["✓ Gym 0.5 mi · gym on 5th", "✗ School 3 mi, up to 1 wanted"]);
});

test("a card names the closest place only when the data has its name, and says unknown when no route is known", () => {
  const unnamed = near("unnamed", { laundry: 0.3 });
  const found = forSaleSplit(
    [{ ...unnamed, nearby: { laundry: { miles: 0.3 as Miles, name: null } } }, near("no-route", { laundry: null })],
    { nearby: [within("laundry", 1)] },
  );

  expect(found.matches[0]?.matchReasons).toEqual(["✓ Laundry 0.3 mi"]);
  expect(ids(found.matches)).toEqual(["unnamed"]);
  expect(found.similar[0]?.matchReasons).toEqual(["? Laundry within 1 mi unknown"]);
});

test("a missed distance never reads as the limit it is over", () => {
  const found = forSaleSplit([near("just-over", { grocery: 1.04 })], { nearby: [within("grocery", 1)] });

  expect(found.similar[0]?.matchReasons).toEqual(["✗ Grocery store 1.04 mi, up to 1 wanted"]);
});

test.each([
  [3, 3.6, 3.7],
  [0.5, 0.6, 0.61],
])(
  "with up to %s mi wanted, a Home %s mi away fills places before one %s mi away that misses less elsewhere",
  (most, inLimit, over) => {
    // Step 1 takes one Miss up to 20% over; the farther Home falls to step 2, behind even an unknown fact.
    const found = forSaleSplit(
      [near("over", { gym: over }), near("unknown", { gym: null }), near("in", { gym: inLimit })],
      {
        nearby: [within("gym", most)],
      },
    );

    expect(ids(found.similar)).toEqual(["in", "unknown", "over"]);
  },
);

// A Home with these driving minutes to the search's Commute Locations, by name; null when no road leads there.
const drives = (id: string, minutes: Record<string, number | null>) =>
  home(id, "forSale", 500000, null, { commutes: minutes as Record<string, Minutes | null> });
const commute = (name: string, maxMinutes: number, priority: Priority = "must"): Commute => ({
  name,
  address: `${name} address`,
  maxMinutes: maxMinutes as Minutes,
  priority,
});

test("a Match meets every required Commute Location, and its card names the drive to each", () => {
  const found = forSaleSplit(
    [
      drives("both", { office: 22, "ut austin": 20 }),
      drives("office-only", { office: 25, "ut austin": 31 }),
      drives("no-road", { office: 10, "ut austin": null }),
    ],
    { commutes: [commute("Office", 25), commute("UT Austin", 20)] },
  );

  expect(ids(found.matches)).toEqual(["both"]);
  expect(found.matches[0]?.matchReasons).toEqual(["✓ 22 min to Office", "✓ 20 min to UT Austin"]);
  const reasons = Object.fromEntries(found.similar.map(({ id, matchReasons }) => [id, matchReasons]));
  expect(reasons["office-only"]).toEqual(["✓ 25 min to Office", "✗ 31 min to UT Austin, up to 20 wanted"]);
  expect(reasons["no-road"]).toEqual(["✓ 10 min to Office", "? Commute to UT Austin unknown"]);
});

test("a preferred Commute Location ranks Homes that meet it first and hides none", () => {
  const found = forSaleSplit([drives("far", { office: 40 }), drives("near", { office: 12 })], {
    commutes: [commute("office", 25, "nice")],
  });

  expect(ids(found.matches)).toEqual(["near", "far"]);
});

test("a drive up to 20% over fills places before a longer one", () => {
  const found = forSaleSplit(
    [drives("over", { office: 31 }), drives("unknown", { office: null }), drives("in", { office: 30 })],
    { commutes: [commute("office", 25)] },
  );

  expect(ids(found.similar)).toEqual(["in", "unknown", "over"]);
});
