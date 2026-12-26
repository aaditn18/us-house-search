import { expect, test } from "vitest";
import { cheaperMax } from "./cheaper-max.ts";
import type { Dollars, Home, HomeId, Status } from "./home.ts";

// A Home with only its Status and price; cheaperMax reads nothing else.
function home(status: Status, dollars: number): Home {
  return {
    id: `${status}-${dollars}` as HomeId,
    status,
    propertyType: "condo",
    listedDate: null,
    price: { dollars: dollars as Dollars, per: status === "forRent" ? "month" : "total" },
    beds: 2,
    baths: 1,
    squareFeet: null,
    address: { line: "1 Main St", city: "Austin", state: "TX", zip: "78704" },
    location: { lat: 30.25, lng: -97.75 },
    photoUrl: null,
    mapUrl: null,
    matchReasons: [],
    similar: false,
  };
}

test("cheaper is 10% below the median price shown, rounded down to $5,000 for sale", () => {
  // Median $600,000; 10% below is $540,000, already a multiple of $5,000.
  const shown = [home("forSale", 450000), home("forSale", 650000), home("forSale", 600000)];

  expect(cheaperMax(shown)).toEqual({ forSale: 540000 });
});

test("with an even count the median is halfway between the middle two, and each Status gets its own", () => {
  // For sale: median of $579,000 and $600,000 is $589,500; 10% below is $530,550, rounded down to $530,000.
  // For rent: median of $2,400 and $3,100 is $2,750; 10% below is $2,475, rounded down to $2,450.
  const shown = [
    home("forSale", 579000),
    home("forRent", 3100),
    home("forSale", 650000),
    home("forSale", 600000),
    home("forRent", 2400),
    home("forSale", 450000),
  ];

  expect(cheaperMax(shown)).toEqual({ forSale: 530000, forRent: 2450 });
});

test("no Homes shown means no cheaper price", () => {
  expect(cheaperMax([])).toEqual({});
});
