import { expect, test } from "vitest";
import type { Criteria } from "./criteria.ts";
import { headlineFor } from "./headline.ts";
import type { Dollars, Home, HomeId, Miles, Minutes, PropertyType, SquareFeet, Status } from "./home.ts";
import { matchHomes } from "./match-homes.ts";

// A Home with only the facts a test cares about; the rest are fixed unless a test overrides them.
function home(id: string, status: Status, dollars: number, facts: Partial<Home> = {}): Home {
  return {
    id: id as HomeId,
    status,
    propertyType: "singleFamily",
    listedDate: null,
    price: { dollars: dollars as Dollars, per: status === "forRent" ? "month" : "total" },
    beds: 3,
    baths: 2,
    squareFeet: 1500 as SquareFeet,
    address: { line: `${id} St`, city: "Austin", state: "TX", zip: "78704" },
    location: { lat: 30.25, lng: -97.75 },
    photoUrl: null,
    mapUrl: null,
    detailsUrl: "https://www.zillow.com/homes/test_rb/",
    matchReasons: [],
    similar: false,
    ...facts,
  };
}

const sized = (feet: number) => feet as SquareFeet;
const usd = (dollars: number) => dollars as Dollars;
const forSale = (rest: Omit<Criteria, "city" | "status">): Criteria => ({
  city: "Austin, TX",
  status: "forSale",
  ...rest,
});

/** The headline exactly as the server works it out: matching first, then the headline over the same Homes. */
function headline(homes: Home[], criteria: Criteria) {
  return headlineFor(homes, criteria, matchHomes(homes, criteria).matches);
}

const inZip = (id: string, zip: string, dollars: number) =>
  home(id, "forSale", dollars, { address: { line: `${id} St`, city: "Austin", state: "TX", zip } });

test("with no Matches, the headline names the one must-have whose drop finds the most, with that count", () => {
  // Dropping the price finds the three 4-bed homes; dropping beds finds only the two under $450k.
  const homes = [
    home("a", "forSale", 500000, { beds: 4 }),
    home("b", "forSale", 520000, { beds: 4 }),
    home("c", "forSale", 540000, { beds: 4 }),
    home("d", "forSale", 400000),
    home("e", "forSale", 410000),
  ];
  const criteria = forSale({ price: { max: usd(450000), priority: "must" }, beds: { min: 4, priority: "must" } });

  expect(headline(homes, criteria)).toEqual({ fact: 'Dropping "Under $450k" finds 3 matches.', suggestsChange: true });
});

test("with no Matches and no single drop finding any, the headline says so", () => {
  const homes = [home("a", "forSale", 500000), home("b", "forSale", 520000)];
  const criteria = forSale({ price: { max: usd(450000), priority: "must" }, beds: { min: 4, priority: "must" } });

  expect(headline(homes, criteria)).toEqual({ fact: "No single change finds a match.", suggestsChange: false });
});

test("with fewer than 10 Matches, a must-have loosened by Similar Homes' step-1 limit that adds 3 or more is named", () => {
  // Under $500k: two Matches; $520k, $530k and $545k are within 10% over; $600k is not.
  const homes = [
    home("a", "forSale", 480000),
    home("b", "forSale", 490000),
    home("c", "forSale", 520000),
    home("d", "forSale", 530000),
    home("e", "forSale", 545000),
    home("f", "forSale", 600000),
  ];

  expect(headline(homes, forSale({ price: { max: usd(500000), priority: "must" } }))).toEqual({
    fact: 'Loosening "Under $500k" by up to 10% adds 3 matches.',
    suggestsChange: true,
  });
});

test("a standout is the lowest price per square foot, at least 15% below the median of 5 like Homes shown", () => {
  // Five condos for sale at $400, $420, $430, $440 and $300 a square foot: median $420; $300 is 28% below it.
  const condo = (id: string, dollars: number) =>
    home(id, "forSale", dollars, { propertyType: "condo", squareFeet: sized(1000) });
  const homes = [condo("a", 400000), condo("b", 420000), condo("c", 430000), condo("d", 440000), condo("e", 300000)];

  expect(headline(homes, forSale({ propertyTypes: { types: ["condo"], priority: "must" } }))).toEqual({
    fact: "e St has the lowest price per square foot of the 5 condos for sale shown: $300 per sq ft, 28% below their median of $420.",
    suggestsChange: false,
  });
});

test.each([
  ["4 like Homes, too few to compare", 4, 300000],
  ["a lowest price per square foot only 10% below the median", 5, 378000],
])("no standout with %s, so the headline is the Matches' price range", (_, count, lowest) => {
  const prices = [400000, 420000, 430000, 440000].slice(0, count - 1);
  const condo = (id: string, dollars: number) =>
    home(id, "forSale", dollars, { propertyType: "condo" as PropertyType, squareFeet: sized(1000) });
  const homes = [...prices.map((dollars, index) => condo(`h${index}`, dollars)), condo("low", lowest)];

  expect(headline(homes, forSale({}))?.fact).toMatch(/^Matches for sale run from \$/);
});

test("the price range of rentals reads per month", () => {
  const homes = [home("c", "forRent", 1450), home("d", "forRent", 2200)];

  expect(headline(homes, { city: "Austin, TX", status: "forRent" })).toEqual({
    fact: "Matches for rent run from $1,450 to $2,200/mo.",
    suggestsChange: false,
  });
});

test("with one price among the Matches, the headline is the ZIP with the most Matches", () => {
  const homes = [
    home("a", "forSale", 500000, { address: { line: "a St", city: "Austin", state: "TX", zip: "78745" } }),
  ];

  expect(headline(homes, forSale({}))).toEqual({ fact: "The one match is in 78745.", suggestsChange: false });
});

test("a headline never suggests dropping the ZIPs, which say where to search", () => {
  // The only home under $450k is in 78745; the search needs 78704, so only dropping the ZIP would find it.
  const homes = [
    home("a", "forSale", 400000, { address: { line: "a St", city: "Austin", state: "TX", zip: "78745" } }),
  ];
  const criteria = forSale({
    zips: { codes: ["78704"], priority: "must" },
    price: { max: usd(450000), priority: "must" },
  });

  expect(headline(homes, criteria)).toEqual({ fact: "No single change finds a match.", suggestsChange: false });
});

test("a drop is counted the way the search would run it, so dropping Land never promises a bare lot", () => {
  // A $40k listing with no type, beds, baths or size on record: a lot, considered only while Land is asked for. It
  // isn't Land on record, so it isn't a Match; dropping Land would turn the lot filter back on and find nothing.
  const homes = [home("lot", "forSale", 40000, { beds: null, baths: null, squareFeet: null, propertyType: null })];
  const criteria = forSale({
    propertyTypes: { types: ["land"], priority: "must" },
    price: { max: usd(50000), priority: "must" },
  });

  expect(headline(homes, criteria)).toEqual({ fact: "No single change finds a match.", suggestsChange: false });
});

test("with fewer than 10 Matches, a loosening that adds 3 wins over a standout", () => {
  // Five condos under $500k with a standout at $300 a sq ft, and three more within 10% over the max.
  const condo = (id: string, dollars: number) =>
    home(id, "forSale", dollars, { propertyType: "condo", squareFeet: sized(1000) });
  const homes = [
    ...[400000, 420000, 430000, 440000, 300000].map((dollars, index) => condo(`m${index}`, dollars)),
    ...[510000, 520000, 540000].map((dollars, index) => condo(`o${index}`, dollars)),
  ];

  expect(headline(homes, forSale({ price: { max: usd(500000), priority: "must" } }))?.fact).toBe(
    'Loosening "Under $500k" by up to 10% adds 3 matches.',
  );
});

test.each([
  ["10 Matches, enough already", 10, 3],
  ["a loosening that adds only 2", 2, 2],
])("with %s, no loosening is suggested and the price range follows", (_, matchCount, nearCount) => {
  const homes = [
    ...Array.from({ length: matchCount }, (_, index) => home(`m${index}`, "forSale", 400000 + index * 1000)),
    ...Array.from({ length: nearCount }, (_, index) => home(`o${index}`, "forSale", 510000 + index * 1000)),
  ];

  expect(headline(homes, forSale({ price: { max: usd(500000), priority: "must" } }))?.fact).toMatch(
    /^Matches for sale run from \$400k to /,
  );
});

test("a must-have count loosened by one names how far", () => {
  // 4+ beds: one Match; three 3-bed homes are one bed short.
  const homes = [
    home("a", "forSale", 500000, { beds: 4 }),
    ...["b", "c", "d"].map((id) => home(id, "forSale", 500000)),
  ];

  expect(headline(homes, forSale({ beds: { min: 4, priority: "must" } }))?.fact).toBe(
    'Loosening "4+ bd" by 1 adds 3 matches.',
  );
});

test("a rent standout keeps its cents and says per month, and of two standouts the one furthest below wins", () => {
  // Apartments: $2.00, $2.10, $2.20, $2.30 and $1.40 a sq ft a month, median $2.10, $1.40 is 33% below it.
  // Townhouses: $3.00, $3.10, $3.20, $3.30 and $2.40, median $3.10, $2.40 is 22% below it.
  const rent = (id: string, dollars: number, propertyType: PropertyType) =>
    home(id, "forRent", dollars, { propertyType, squareFeet: sized(1000) });
  const homes = [
    ...[2000, 2100, 2200, 2300, 1400].map((dollars, index) => rent(`a${index}`, dollars, "apartment")),
    ...[3000, 3100, 3200, 3300, 2400].map((dollars, index) => rent(`t${index}`, dollars, "townhouse")),
  ];

  expect(headline(homes, { city: "Austin, TX", status: "forRent" })?.fact).toBe(
    "a4 St has the lowest price per square foot of the 5 apartments for rent shown: $1.40 per sq ft a month, 33% below their median of $2.10.",
  );
});

test.each([
  ["every Match in one ZIP", ["78704", "78704", "78704"], "All 3 matches are in 78704."],
  ["most in one ZIP", ["78704", "78745", "78704"], "Most matches are in 78704: 2 of 3."],
  ["a tie for the most", ["78704", "78745"], "78704 and 78745 have the most matches, 1 each."],
])("with one price among the Matches, the ZIP headline handles %s", (_, zips, fact) => {
  const homes = zips.map((zip, index) => inZip(`h${index}`, zip, 500000));

  expect(headline(homes, forSale({}))?.fact).toBe(fact);
});

const nearGym = (id: string, miles: number) =>
  home(id, "forSale", 500000, { nearby: { gym: { miles: miles as Miles, name: null }, school: null } });

test("with no Matches, the headline can drop one Everyday Place and keep the other", () => {
  const criteria = forSale({
    nearby: [
      { kind: "gym", maxMiles: 1 as Miles, priority: "must" },
      { kind: "school", maxMiles: 1 as Miles, priority: "must" },
    ],
  });

  expect(headline([nearGym("a", 0.5), nearGym("b", 4)], criteria)).toEqual({
    fact: 'Dropping "School within 1 mi" finds 1 match.',
    suggestsChange: true,
  });
});

test("with few Matches, the headline can loosen an Everyday Place by up to 20%", () => {
  const homes = [nearGym("a", 0.5), nearGym("b", 1.1), nearGym("c", 1.15), nearGym("d", 1.2), nearGym("e", 1.3)];

  expect(headline(homes, forSale({ nearby: [{ kind: "gym", maxMiles: 1 as Miles, priority: "must" }] }))).toEqual({
    fact: 'Loosening "Gym within 1 mi" by up to 20% adds 3 matches.',
    suggestsChange: true,
  });
});

test("the headline can drop or loosen one Commute Location by its name", () => {
  const drive = (id: string, office: number) =>
    home(id, "forSale", 500000, { commutes: { office: office as Minutes, "ut austin": 50 as Minutes } });
  const office = { name: "office", address: "1100 Congress Ave", maxMinutes: 25 as Minutes, priority: "must" as const };
  const campus = { ...office, name: "UT Austin", maxMinutes: 20 as Minutes };

  expect(headline([drive("a", 20)], forSale({ commutes: [office, campus] }))?.fact).toBe(
    'Dropping "≤ 20 min to UT Austin" finds 1 match.',
  );
  const homes = [drive("a", 20), drive("b", 28), drive("c", 29), drive("d", 30), drive("e", 31)];
  expect(headline(homes, forSale({ commutes: [office] }))?.fact).toBe(
    'Loosening "≤ 25 min to office" by up to 20% adds 3 matches.',
  );
});
