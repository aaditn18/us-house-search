// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { type Chip, type Criteria, chipsFor } from "../homes/criteria.ts";
import type { Dollars, Home, HomeId, IsoDateTime, SearchResult, SquareFeet } from "../homes/home.ts";
import { HomeCards, type Layout, type PanelRefinement } from "./home-cards.tsx";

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
  similar: false,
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
  similar: false,
};

// The card's inputs: the model-facing result (structuredContent) and the full Homes (_meta).
function result(
  homes: Home[],
  summary = "2 matches in Austin, TX, from all 2 of the city's listings.",
  chips: Chip[] = [],
): { result: SearchResult; homes: Home[]; layout: Layout } {
  const refs = homes.map(({ id, status, price, beds, baths, squareFeet, matchReasons }, index) => ({
    position: index + 1,
    status,
    id,
    address: id,
    price,
    beds,
    baths,
    squareFeet,
    matchReasons,
    similar: false,
  }));
  const criteria = { city: "Austin, TX", status: "forSale" } as const;
  const searched = {
    query: "homes in Austin",
    city: "Austin, TX",
    criteria,
    uncheckedRequests: [],
    chips,
    title: "Homes for sale in Austin, TX",
    summary,
    note: "From all 2 of Austin's listings.",
    homes: refs,
  };
  const counts = {
    matches: homes.length,
    similar: 0,
    checked: 2,
    sample: false,
    staleDays: null,
    change: null,
    cheaperMax: {},
    headline: null,
    updatedDaysAgo: null,
  };
  // What a card shows is the same in either layout; these tests render the carousel.
  return { result: { ...searched, ...counts }, homes, layout: "carousel" };
}

function card(addressText: string) {
  return within(screen.getByText(addressText).closest("li") as HTMLElement);
}

test("shows what the search covered, as the model was told, and where each Home is", () => {
  render(
    <HomeCards
      {...result([forSale, forRent], "2 of 987 Homes in Austin, TX (only part of the city's listings), newest first.")}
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

  render(<HomeCards {...result([forSale, forRent], stale)} />);

  expect(screen.getByText(stale)).toBeDefined();
});

test("shows each Criterion as a chip above the cards, marked as a must-have for screen readers", () => {
  const chips: Chip[] = [
    { label: "Austin, TX", priority: "must" },
    { label: "For sale", priority: "must" },
    { label: "Under $600k", priority: "must" },
  ];
  render(<HomeCards {...result([forSale], undefined, chips)} />);

  const row = screen.getByRole("list", { name: "Criteria" });
  expect(
    within(row)
      .getAllByRole("listitem")
      .map((chip) => chip.textContent),
  ).toEqual(["Austin, TX", "For sale", "Under $600k"]);
  expect(within(row).getByText("Under $600k").getAttribute("aria-label")).toBe("Under $600k, must-have");
});

test("tells must-haves, nice-to-haves and Unchecked Requests apart by look and by name", () => {
  const chips: Chip[] = [
    { label: "Under $600k", priority: "must" },
    { label: "Nice: Townhouse", priority: "nice" },
    { label: "Can't check: charming", priority: "unchecked" },
  ];
  render(<HomeCards {...result([forSale], undefined, chips)} />);

  const row = screen.getByRole("list", { name: "Criteria" });
  const chip = (label: string) => within(row).getByText(label);
  expect(chip("Under $600k").className).toBe("chip must");
  expect(chip("Nice: Townhouse").className).toBe("chip nice");
  expect(chip("Nice: Townhouse").getAttribute("aria-label")).toBe("Nice: Townhouse, nice-to-have");
  expect(chip("Can't check: charming").className).toBe("chip unchecked");
  expect(chip("Can't check: charming").getAttribute("aria-label")).toBe("Can't check: charming, not applied");
});

test("names a wish inside its must-have chip, for screen readers too", () => {
  const chips: Chip[] = [{ label: "3+ bd, ideally 4 bd", priority: "must" }];
  render(<HomeCards {...result([forSale], undefined, chips)} />);

  const chip = within(screen.getByRole("list", { name: "Criteria" })).getByText("3+ bd, ideally 4 bd");
  expect(chip.className).toBe("chip must");
  expect(chip.getAttribute("aria-label")).toBe("3+ bd, ideally 4 bd, must-have");
});

test("shows a sale price in full and a rent per month", () => {
  render(<HomeCards {...result([forSale, forRent])} />);

  expect(card("4217 Berkman Dr, Austin, TX 78723").getByText("$579,000")).toBeDefined();
  expect(card("907 W Annie St, Unit 4, Austin, TX 78704").getByText("$1,450/mo")).toBeDefined();
});

test("shows beds, baths and square feet, and says unknown for a missing fact", () => {
  render(<HomeCards {...result([forSale, forRent])} />);

  expect(card("4217 Berkman Dr, Austin, TX 78723").getByText("3 bd · 2 ba · 1,740 sq ft")).toBeDefined();
  expect(card("907 W Annie St, Unit 4, Austin, TX 78704").getByText("1 bd · 1 ba · sq ft unknown")).toBeDefined();
});

test("a land card's facts line reads Land instead of three unknown facts", () => {
  const lot: Home = {
    ...forSale,
    id: "10002-Highway-Fm-969-Rd,-Austin,-TX-78724" as HomeId,
    propertyType: "land",
    beds: null,
    baths: null,
    squareFeet: null,
    address: { line: "10002 Highway Fm 969 Rd", city: "Austin", state: "TX", zip: "78724" },
  };
  render(<HomeCards {...result([lot])} />);

  expect(card("10002 Highway Fm 969 Rd, Austin, TX 78724").getByText("Land")).toBeDefined();
  expect(screen.queryByText(/unknown/)).toBeNull();
});

test("tags each Home with its Status", () => {
  render(<HomeCards {...result([forSale, forRent])} />);

  expect(card("4217 Berkman Dr, Austin, TX 78723").getByText("For sale")).toBeDefined();
  expect(card("907 W Annie St, Unit 4, Austin, TX 78704").getByText("For rent")).toBeDefined();
});

test("tags a Match Good match and a Similar Home Similar, beside its Status on the tile", () => {
  render(<HomeCards {...result([forSale, { ...forRent, similar: true }])} />);

  const matchTile = within(tileOf("4217 Berkman Dr, Austin, TX 78723"));
  const similarTile = within(tileOf("907 W Annie St, Unit 4, Austin, TX 78704"));
  expect(matchTile.getByText("Good match").className).toBe("tag match");
  expect(matchTile.queryByText("Similar")).toBeNull();
  expect(similarTile.getByText("Similar").className).toBe("tag similar");
  expect(similarTile.queryByText("Good match")).toBeNull();
});

test("lists every Criterion on the card, one per line, with misses and unknown facts set apart", () => {
  const reasons = [
    "✓ Under $600k",
    "✓ 2+ ba",
    "✗ $30k over $600k",
    "✗ Single-family, not townhouse",
    "? 2,000+ sq ft unknown",
  ];
  render(<HomeCards {...result([{ ...forSale, matchReasons: reasons, similar: true }, forRent])} />);

  const list = card("4217 Berkman Dr, Austin, TX 78723").getByRole("list", { name: "How it fits your criteria" });
  const items = within(list).getAllByRole("listitem");
  expect(items.map((item) => [item.textContent, item.className])).toEqual([
    ["✓ Under $600k", "met"],
    ["✓ 2+ ba", "met"],
    ["✗ $30k over $600k", "missed"],
    ["✗ Single-family, not townhouse", "missed"],
    ["? 2,000+ sq ft unknown", "unknown"],
  ]);
  expect(card("907 W Annie St, Unit 4, Austin, TX 78704").queryByRole("list")).toBeNull();
});

const berkmanMap = "https://homes.example.dev/map/4217-Berkman-Dr%2C-Austin%2C-TX-78723";
const tileOf = (addressText: string) =>
  screen.getByText(addressText).closest("li")?.querySelector(".tile") as HTMLElement;

test("shows the Home's map on the tile, with a pin at its center", () => {
  render(<HomeCards {...result([{ ...forSale, mapUrl: berkmanMap }])} />);

  const tile = tileOf("4217 Berkman Dr, Austin, TX 78723");
  expect(within(tile).getByRole("img", { name: "Map of 4217 Berkman Dr" }).getAttribute("src")).toBe(berkmanMap);
  // The pin is centred by CSS (left and top at 50%), which happy-dom doesn't lay out, so only its presence is checked.
  expect(tile.querySelector(".pin")).not.toBeNull();
});

test("with no map URL, the tile shows the street address instead", () => {
  render(<HomeCards {...result([forRent])} />);

  const tile = tileOf("907 W Annie St, Unit 4, Austin, TX 78704");
  expect(within(tile).getByText("907 W Annie St, Unit 4")).toBeDefined();
  expect(within(tile).queryByRole("img")).toBeNull();
});

test("a map that fails to load falls back to the street address", () => {
  render(<HomeCards {...result([{ ...forSale, mapUrl: berkmanMap }])} />);
  const tile = tileOf("4217 Berkman Dr, Austin, TX 78723");

  fireEvent.error(within(tile).getByRole("img"));

  expect(within(tile).queryByRole("img")).toBeNull();
  expect(within(tile).getByText("4217 Berkman Dr")).toBeDefined();
});

test("the status tag stays on the tile, and the house icon is gone", () => {
  render(<HomeCards {...result([{ ...forSale, mapUrl: berkmanMap }, forRent])} />);

  expect(within(tileOf("4217 Berkman Dr, Austin, TX 78723")).getByText("For sale")).toBeDefined();
  expect(within(tileOf("907 W Annie St, Unit 4, Austin, TX 78704")).getByText("For rent")).toBeDefined();
  expect(document.querySelector("svg")).toBeNull();
});

test.each([
  [1, "Updated 1 day ago"],
  [13, "Updated 13 days ago"],
])("data %i days old says so below the cards", (days, line) => {
  const { result: searched, homes, layout } = result([forSale, forRent]);

  render(<HomeCards result={{ ...searched, updatedDaysAgo: days }} homes={homes} layout={layout} />);

  const updated = screen.getByText(line);
  // Below the carousel, not in the line above it.
  expect(screen.getByRole("list", { name: "Homes" }).compareDocumentPosition(updated)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});

// The same result in ChatGPT's side panel, with the counts and data age a test gives it.
function inPanel(
  homes: Home[],
  { matches = homes.length, similar = 0, updatedDaysAgo = null as number | null } = {},
): { result: SearchResult; homes: Home[]; layout: Layout } {
  const searched = result(homes, "38 matches in Austin, TX, from 1,000 of the city's 9,612 listings.").result;
  const title = "3+ bed homes for sale in Austin, TX under $600k";
  const note = "From 1,000 of Austin's 9,612 listings.";
  return { result: { ...searched, title, note, matches, similar, updatedDaysAgo }, homes, layout: "panel" };
}

test.each([
  [38, 0, "38 matches"],
  [1, 0, "1 match"],
  [6, 4, "6 matches · 4 similar"],
  [0, 1, "0 matches · 1 similar"],
])(
  "the Results Panel heads its grid with the title and, at its right, %i Matches and %i Similar Homes",
  (matches, similar, line) => {
    render(<HomeCards {...inPanel([forSale, forRent], { matches, similar })} />);

    const panel = within(screen.getByRole("region", { name: "Results panel" }));
    const title = panel.getByRole("heading", { name: "3+ bed homes for sale in Austin, TX under $600k" });
    const count = panel.getByText(line);
    expect(title.compareDocumentPosition(count)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(count.compareDocumentPosition(panel.getByRole("list", { name: "Homes" }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  },
);

test("the Results Panel's note under the grid says how much of the city was checked and how old the data is", () => {
  render(<HomeCards {...inPanel([forSale, forRent], { updatedDaysAgo: 3 })} />);

  const note = screen.getByText("From 1,000 of Austin's 9,612 listings. Updated 3 days ago.");
  expect(screen.getByRole("list", { name: "Homes" }).compareDocumentPosition(note)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  // The count line the model gets is split between the title's count and the note, so the panel doesn't repeat it.
  expect(screen.queryByText(/38 matches in Austin/)).toBeNull();
});

test("in the Results Panel every wide card still lists every Criterion, beside the map on its left", () => {
  const reasons = ["✓ Under $600k", "✗ 2 bd, 3+ wanted", "? 1,500+ sq ft unknown"];
  render(
    <HomeCards
      {...inPanel([
        { ...forSale, matchReasons: reasons, mapUrl: berkmanMap },
        { ...forRent, matchReasons: reasons, similar: true },
      ])}
    />,
  );

  for (const address of ["4217 Berkman Dr, Austin, TX 78723", "907 W Annie St, Unit 4, Austin, TX 78704"]) {
    const list = card(address).getByRole("list", { name: "How it fits your criteria" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(reasons);
    // The tile comes first, so the wide card's map sits at its left.
    expect(tileOf(address).compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  }
});

test("the carousel in the chat keeps today's count line and has no title", () => {
  render(<HomeCards {...result([forSale, forRent], "2 matches in Austin, TX, from all 2 of the city's listings.")} />);

  expect(screen.getByText("2 matches in Austin, TX, from all 2 of the city's listings.")).toBeDefined();
  expect(screen.queryByRole("heading")).toBeNull();
  expect(screen.queryByText("From all 2 of Austin's listings.")).toBeNull();
});

test("a Results Panel with no Homes shows only its message, with no title, count or note", () => {
  const message = "San Francisco, CA isn't cached yet, so there are no Homes to show.";
  const { result: searched } = inPanel([], { matches: 0 });
  render(<HomeCards result={{ ...searched, summary: message, note: null }} homes={[]} layout="panel" />);

  expect(screen.getByText(message)).toBeDefined();
  expect(screen.queryByRole("heading")).toBeNull();
  expect(screen.queryByText(/matches/)).toBeNull();
});

test("a result with no updatedDaysAgo shows no Updated line", () => {
  render(<HomeCards {...result([forSale, forRent])} />);

  expect(screen.queryByText(/^Updated/)).toBeNull();
});

// "Show more" (ticket #53): n Homes for sale at distinct addresses, as a result of that many Matches would give them.
const many = (n: number): Home[] =>
  Array.from({ length: n }, (_, index) => ({
    ...forSale,
    id: `${index + 1}-Copy-St` as HomeId,
    address: { ...forSale.address, line: `${index + 1} Copy St` },
  }));
const cardCount = () => within(screen.getByRole("list", { name: "Homes" })).getAllByText(/ Copy St, Austin/).length;
const showMore = () => fireEvent.click(screen.getByRole("button", { name: "Show more" }));

test("the Results Panel shows 10 Homes, and each Show more adds 10 until the result's Homes run out", () => {
  render(<HomeCards {...inPanel(many(25))} />);
  expect(cardCount()).toBe(10);

  showMore();
  expect(cardCount()).toBe(20);
  showMore();

  expect(cardCount()).toBe(25);
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  // Every Match is shown, so there is nothing to narrow.
  expect(screen.queryByText(/add a filter to narrow it/)).toBeNull();
});

test("with more than 50 Matches, the end of the 50 says how many there are and to add a filter", () => {
  render(<HomeCards {...inPanel(many(50), { matches: 1234 })} />);

  for (let click = 0; click < 4; click++) showMore();

  expect(cardCount()).toBe(50);
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  const end = screen.getByText("Showing 50 of 1,234: add a filter to narrow it");
  expect(screen.getByRole("list", { name: "Homes" }).compareDocumentPosition(end)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});

test("the end message waits until the last Homes are shown", () => {
  render(<HomeCards {...inPanel(many(50), { matches: 1234 })} />);

  expect(screen.queryByText(/add a filter to narrow it/)).toBeNull();
});

test("a carousel in the chat shows its first 10 Homes, with no Show more", () => {
  render(<HomeCards {...result(many(25))} />);

  expect(cardCount()).toBe(10);
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
});

test("after Show more, keyboard focus moves to the first card it added, even when the button goes away", () => {
  render(<HomeCards {...inPanel(many(15))} />);

  showMore();

  // The button is gone, since all 15 show; focus is on card 11 rather than lost to the page.
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByText("11 Copy St, Austin, TX 78723").closest("li"));
});

// A panel search with real Criteria and an Unchecked Request, its chips as the server builds them (ticket #52).
const panelCriteria: Criteria = {
  city: "Austin, TX",
  status: "forSale",
  price: { max: 600000 as Dollars, priority: "must" },
  beds: { min: 3, priority: "must" },
};
function editable() {
  const searched = inPanel([forSale]);
  const chips = chipsFor(panelCriteria, ["charming"]);
  return {
    ...searched,
    result: { ...searched.result, criteria: panelCriteria, uncheckedRequests: ["charming"], chips },
  };
}
const removeButtons = () =>
  screen.queryAllByRole("button", { name: /^Remove / }).map((button) => button.getAttribute("aria-label"));

test("in the Results Panel every chip but City and Status has a ×, a Can't check chip too", () => {
  render(<HomeCards {...editable()} onRefine={() => {}} />);

  expect(removeButtons()).toEqual(["Remove Under $600k", "Remove 3+ bd", "Remove Can't check: charming"]);
});

test.each([
  [
    "3+ bd",
    {
      criteria: { city: "Austin, TX", status: "forSale", price: { max: 600000, priority: "must" } },
      uncheckedRequests: ["charming"],
    },
  ],
  ["Can't check: charming", { criteria: panelCriteria, uncheckedRequests: [] }],
])("pressing the × on %s refines the search without that chip", (label, search) => {
  const refinements: PanelRefinement[] = [];
  render(<HomeCards {...editable()} onRefine={(refinement) => refinements.push(refinement)} />);

  fireEvent.click(screen.getByRole("button", { name: `Remove ${label}` }));

  expect(refinements).toEqual([{ ...search, change: { added: [], removed: [label], changed: [] } }]);
});

test("a carousel in the chat shows its chips with no ×: only the Results Panel refines a search", () => {
  render(<HomeCards {...editable()} layout="carousel" onRefine={() => {}} />);

  expect(screen.getAllByRole("listitem", { name: /must-have|not applied/ })).toHaveLength(5);
  expect(removeButtons()).toEqual([]);
});

test("while a refinement runs, the grid dims under Updating… and the chips take no second refinement", () => {
  const refinements: PanelRefinement[] = [];
  render(<HomeCards {...editable()} onRefine={(refinement) => refinements.push(refinement)} refining="updating" />);

  expect(screen.getByRole("status").textContent).toBe("Updating…");
  expect(screen.getByRole("list", { name: "Homes" }).getAttribute("aria-busy")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" }));
  expect(refinements).toEqual([]);
});

test("after a refinement fails, the panel keeps its chips and Homes and says to try again", () => {
  render(<HomeCards {...editable()} onRefine={() => {}} refining="failed" />);

  expect(screen.getByRole("alert").textContent).toBe("Couldn't update the search. Try again.");
  expect(removeButtons()).toEqual(["Remove Under $600k", "Remove 3+ bd", "Remove Can't check: charming"]);
  expect(screen.getByText("4217 Berkman Dr, Austin, TX 78723")).toBeTruthy();
  expect(screen.queryByRole("status")).toBeNull();
});
