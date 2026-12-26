import { expect, test } from "vitest";
import type { Criteria } from "./criteria.ts";
import { headlineFor } from "./headline.ts";
import type { Dollars, Home, HomeId, PropertyType, SquareFeet, Status } from "./home.ts";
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
  const { matches, similar } = matchHomes(homes, criteria);
  return headlineFor(homes, criteria, matches, [...matches.slice(0, 10), ...similar]);
}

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

test("the price range covers every Match, each Status in its own words", () => {
  const homes = [
    home("a", "forSale", 449000),
    home("b", "forSale", 615000),
    home("c", "forRent", 1450),
    home("d", "forRent", 2200),
  ];

  expect(headline(homes, { city: "Austin, TX", status: "either" })).toEqual({
    fact: "Matches run from $449k to $615k for sale and from $1,450 to $2,200/mo for rent.",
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
