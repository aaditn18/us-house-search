// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import type { Home } from "../homes/home.ts";
import { HomeCards } from "./home-cards.tsx";

function home(id: string, line: string, zip: string): Home {
  return {
    id,
    status: "forSale",
    price: { dollars: 500000, per: "total" },
    beds: 3,
    baths: 2,
    squareFeet: 1500,
    address: { line, city: "Austin", state: "TX", zip },
    location: { lat: 30.3, lng: -97.7 },
    photoUrl: null,
    matchReasons: [],
  };
}

test("shows how many homes were found and where each one is", () => {
  const homes = [home("a", "4217 Berkman Dr", "78723"), home("b", "1913 Cedar Ave", "78702")];

  render(<HomeCards result={{ query: "homes in Austin", homes }} />);

  expect(screen.getByText("2 sample homes")).toBeDefined();
  expect(screen.getByText("4217 Berkman Dr, Austin, TX 78723")).toBeDefined();
  expect(screen.getByText("1913 Cedar Ave, Austin, TX 78702")).toBeDefined();
});
