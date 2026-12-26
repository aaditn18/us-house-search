// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import type { Dollars, Home, HomeId, IsoDateTime, SearchResult, SquareFeet } from "../homes/home.ts";
import { HomeCards } from "./home-cards.tsx";

afterEach(cleanup);

const forSale: Home = {
  id: "4217-Berkman-Dr,-Austin,-TX-78723" as HomeId,
  status: "forSale",
  propertyType: "singleFamily",
  listedDate: "2026-11-02T00:00:00.000Z" as IsoDateTime,
  price: { dollars: 579000 as Dollars, per: "total" },
  beds: 3,
  baths: 2,
  squareFeet: 1740 as SquareFeet,
  address: { line: "4217 Berkman Dr", city: "Austin", state: "TX", zip: "78723" },
  location: { lat: 30.30561, lng: -97.69873 },
  photoUrl: null,
  mapUrl: null,
  matchReasons: [],
};
const forRent: Home = {
  id: "907-W-Annie-St,-Unit-4,-Austin,-TX-78704" as HomeId,
  status: "forRent",
  propertyType: "apartment",
  listedDate: "2026-12-10T00:00:00.000Z" as IsoDateTime,
  price: { dollars: 1450 as Dollars, per: "month" },
  beds: 1,
  baths: 1,
  squareFeet: null,
  address: { line: "907 W Annie St, Unit 4", city: "Austin", state: "TX", zip: "78704" },
  location: { lat: 30.24987, lng: -97.76102 },
  photoUrl: null,
  mapUrl: null,
  matchReasons: [],
};

function result(homes: Home[], summary = "2 of 2 Homes in Austin, TX, newest first."): SearchResult {
  return { query: "homes in Austin", city: "Austin, TX", summary, homes, drawnFrom: 2, sample: false, staleDays: null };
}

function card(addressText: string) {
  return within(screen.getByText(addressText).closest("li") as HTMLElement);
}

test("shows what the search covered, as the model was told, and where each Home is", () => {
  render(
    <HomeCards
      result={result(
        [forSale, forRent],
        "2 of 987 Homes in Austin, TX (only part of the city's listings), newest first.",
      )}
    />,
  );

  expect(
    screen.getByText("2 of 987 Homes in Austin, TX (only part of the city's listings), newest first."),
  ).toBeDefined();
  expect(screen.queryByText(/sample homes/)).toBeNull();
  expect(screen.getByText("4217 Berkman Dr, Austin, TX 78723")).toBeDefined();
  expect(screen.getByText("907 W Annie St, Unit 4, Austin, TX 78704")).toBeDefined();
});

// The server writes the age into the summary (proved at the MCP seam); the widget shows it as the count label.
test("shows the summary's age of prices served past their expiry", () => {
  const stale = "2 of 2 Homes in Austin, TX, newest first. Prices from 15 days ago: live data is unavailable.";

  render(<HomeCards result={{ ...result([forSale, forRent], stale), staleDays: 15 }} />);

  expect(screen.getByText(stale)).toBeDefined();
});

test("shows a sale price in full and a rent per month", () => {
  render(<HomeCards result={result([forSale, forRent])} />);

  expect(card("4217 Berkman Dr, Austin, TX 78723").getByText("$579,000")).toBeDefined();
  expect(card("907 W Annie St, Unit 4, Austin, TX 78704").getByText("$1,450/mo")).toBeDefined();
});

test("shows beds, baths and square feet, and says unknown for a missing fact", () => {
  render(<HomeCards result={result([forSale, forRent])} />);

  expect(card("4217 Berkman Dr, Austin, TX 78723").getByText("3 bd · 2 ba · 1,740 sq ft")).toBeDefined();
  expect(card("907 W Annie St, Unit 4, Austin, TX 78704").getByText("1 bd · 1 ba · sq ft unknown")).toBeDefined();
});

test("tags each Home with its Status", () => {
  render(<HomeCards result={result([forSale, forRent])} />);

  expect(card("4217 Berkman Dr, Austin, TX 78723").getByText("For sale")).toBeDefined();
  expect(card("907 W Annie St, Unit 4, Austin, TX 78704").getByText("For rent")).toBeDefined();
});

test("shows the Match Reasons line only for a Home that has Match Reasons", () => {
  const matched: Home = { ...forSale, matchReasons: ["✓ 22 min", "• Gym 1.8 mi"] };
  render(<HomeCards result={result([matched, forRent])} />);

  const reasons = card("4217 Berkman Dr, Austin, TX 78723").getByRole("list", { name: "Why it matched" });
  expect(
    within(reasons)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["✓ 22 min", "• Gym 1.8 mi"]);
  expect(card("907 W Annie St, Unit 4, Austin, TX 78704").queryByRole("list", { name: "Why it matched" })).toBeNull();
});

const berkmanMap = "https://homes.example.dev/map/4217-Berkman-Dr%2C-Austin%2C-TX-78723";
const tileOf = (addressText: string) =>
  screen.getByText(addressText).closest("li")?.querySelector(".tile") as HTMLElement;

test("shows the Home's map on the tile, with a pin at its center", () => {
  render(<HomeCards result={result([{ ...forSale, mapUrl: berkmanMap }])} />);

  const tile = tileOf("4217 Berkman Dr, Austin, TX 78723");
  expect(within(tile).getByRole("img", { name: "Map of 4217 Berkman Dr" }).getAttribute("src")).toBe(berkmanMap);
  // The pin is centred by CSS (left and top at 50%), which happy-dom doesn't lay out, so only its presence is checked.
  expect(tile.querySelector(".pin")).not.toBeNull();
});

test("with no map URL, the tile shows the street address instead", () => {
  render(<HomeCards result={result([forRent])} />);

  const tile = tileOf("907 W Annie St, Unit 4, Austin, TX 78704");
  expect(within(tile).getByText("907 W Annie St, Unit 4")).toBeDefined();
  expect(within(tile).queryByRole("img")).toBeNull();
});

test("a map that fails to load falls back to the street address", () => {
  render(<HomeCards result={result([{ ...forSale, mapUrl: berkmanMap }])} />);
  const tile = tileOf("4217 Berkman Dr, Austin, TX 78723");

  fireEvent.error(within(tile).getByRole("img"));

  expect(within(tile).queryByRole("img")).toBeNull();
  expect(within(tile).getByText("4217 Berkman Dr")).toBeDefined();
});

test("the status tag stays on the tile, and the house icon is gone", () => {
  render(<HomeCards result={result([{ ...forSale, mapUrl: berkmanMap }, forRent])} />);

  expect(within(tileOf("4217 Berkman Dr, Austin, TX 78723")).getByText("For sale")).toBeDefined();
  expect(within(tileOf("907 W Annie St, Unit 4, Austin, TX 78704")).getByText("For rent")).toBeDefined();
  expect(document.querySelector("svg")).toBeNull();
});
