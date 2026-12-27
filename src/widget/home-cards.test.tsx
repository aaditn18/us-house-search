// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { type Chip, type Commute, type Criteria, chipsFor, commuteId } from "../homes/criteria.ts";
import type { Dollars, Home, HomeId, IsoDateTime, Miles, Minutes, SearchResult, SquareFeet } from "../homes/home.ts";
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
  detailsUrl: "https://www.zillow.com/homes/4217-Berkman-Dr-Austin-TX-78723_rb/",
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
  detailsUrl: "https://www.zillow.com/homes/907-W-Annie-St-Unit-4-Austin-TX-78704_rb/",
  matchReasons: [],
  similar: false,
};

// The card's inputs: the model-facing result (structuredContent) and the full Homes (_meta).
function result(
  homes: Home[],
  summary = "2 matches in Austin, TX, from all 2 of the city's listings.",
  chips: Chip[] = [],
): { result: SearchResult; homes: Home[]; layout: Layout; onOpenLink: (url: string) => Promise<void> } {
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
  return { result: { ...searched, ...counts }, homes, layout: "carousel", onOpenLink: noLink };
}

// These tests never press a card's Handoff button.
const noLink = async () => {};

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
  expect(within(row).getByText("Under $600k").getAttribute("aria-label")).toBe("Under $600k, required");
});

test("tells must-haves, nice-to-haves and Unchecked Requests apart by look and by name", () => {
  const chips: Chip[] = [
    { label: "Under $600k", priority: "must" },
    { label: "Preferred: Townhouse", priority: "nice" },
    { label: "Can't check: charming", priority: "unchecked" },
  ];
  render(<HomeCards {...result([forSale], undefined, chips)} />);

  const row = screen.getByRole("list", { name: "Criteria" });
  const chip = (label: string) => within(row).getByText(label);
  expect(chip("Under $600k").className).toBe("chip must");
  expect(chip("Preferred: Townhouse").className).toBe("chip nice");
  expect(chip("Preferred: Townhouse").getAttribute("aria-label")).toBe("Preferred: Townhouse, preferred");
  expect(chip("Can't check: charming").className).toBe("chip unchecked");
  expect(chip("Can't check: charming").getAttribute("aria-label")).toBe("Can't check: charming, not applied");
});

test("names a wish inside its must-have chip, for screen readers too", () => {
  const chips: Chip[] = [{ label: "3+ bd, ideally 4 bd", priority: "must" }];
  render(<HomeCards {...result([forSale], undefined, chips)} />);

  const chip = within(screen.getByRole("list", { name: "Criteria" })).getByText("3+ bd, ideally 4 bd");
  expect(chip.className).toBe("chip must");
  expect(chip.getAttribute("aria-label")).toBe("3+ bd, ideally 4 bd, required");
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

  render(
    <HomeCards result={{ ...searched, updatedDaysAgo: days }} homes={homes} layout={layout} onOpenLink={noLink} />,
  );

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
): { result: SearchResult; homes: Home[]; layout: Layout; onOpenLink: (url: string) => Promise<void> } {
  const searched = result(homes, "38 matches in Austin, TX, from 1,000 of the city's 9,612 listings.").result;
  const title = "3+ bed homes for sale in Austin, TX under $600k";
  const note = "From 1,000 of Austin's 9,612 listings.";
  return {
    result: { ...searched, title, note, matches, similar, updatedDaysAgo },
    homes,
    layout: "panel",
    onOpenLink: async () => {},
  };
}

test.each([
  [38, 0, "Showing 1 to 2 of 38 matches"],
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

test("the Results Panel's search bar shows the search's own words, between the title and the chips", () => {
  const { result: searched, homes } = inPanel([forSale]);
  const chips: Chip[] = [{ label: "Austin, TX", priority: "must" }];
  render(<HomeCards result={{ ...searched, chips }} homes={homes} layout="panel" onOpenLink={noLink} />);

  const bar = screen.getByRole("searchbox", { name: "Search homes" }) as HTMLInputElement;
  expect(bar.value).toBe("homes in Austin");
  expect(screen.getByRole("heading").compareDocumentPosition(bar)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(bar.compareDocumentPosition(screen.getByRole("list", { name: "Criteria" }))).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});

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
  const message = "San Francisco, CA listings aren't available yet, so there are no homes to show.";
  const { result: searched } = inPanel([], { matches: 0 });
  render(
    <HomeCards result={{ ...searched, summary: message, note: null }} homes={[]} layout="panel" onOpenLink={noLink} />,
  );

  expect(screen.getByText(message)).toBeDefined();
  expect(screen.queryByRole("heading")).toBeNull();
  expect(screen.queryByText(/matches/)).toBeNull();
});

test("a Results Panel with no Homes shows the search bar above its chips and message, so the person can retype", () => {
  const message = "San Francisco, CA listings aren't available yet, so there are no homes to show.";
  const { result: searched } = inPanel([], { matches: 0 });
  const chips: Chip[] = [{ label: "San Francisco, CA", priority: "must" }];
  render(<HomeCards result={{ ...searched, summary: message, chips }} homes={[]} layout="panel" onOpenLink={noLink} />);

  const bar = screen.getByRole("searchbox", { name: "Search homes" }) as HTMLInputElement;
  expect(bar.value).toBe("homes in Austin");
  const criteria = screen.getByRole("list", { name: "Criteria" });
  expect(bar.compareDocumentPosition(criteria)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(criteria.compareDocumentPosition(screen.getByText(message))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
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
const showMore = () => fireEvent.click(screen.getByRole("button", { name: "Next page" }));

test("the Results Panel shows 10 Homes at a time, and each Show more swaps in the next 10 and says which they are", () => {
  render(<HomeCards {...inPanel(many(25))} />);
  const first = () =>
    within(screen.getByRole("list", { name: "Homes" })).getAllByText(/ Copy St, Austin/)[0]?.textContent;
  expect([cardCount(), first()]).toEqual([10, "1 Copy St, Austin, TX 78723"]);
  expect(screen.getByText("Showing 1 to 10 of 25 matches")).toBeTruthy();

  showMore();
  expect([cardCount(), first()]).toEqual([10, "11 Copy St, Austin, TX 78723"]);
  expect(screen.getByText("Showing 11 to 20 of 25 matches")).toBeTruthy();
  showMore();

  expect([cardCount(), first()]).toEqual([5, "21 Copy St, Austin, TX 78723"]);
  expect(screen.getByText("Showing 21 to 25 of 25 matches")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
});

test("Previous page sits beside Next page from the second page on, and neither shows where it would lead nowhere", () => {
  render(<HomeCards {...inPanel(many(25))} />);
  const button = (name: string) => screen.queryByRole("button", { name });
  expect([button("Previous page"), button("Next page")].map(Boolean)).toEqual([false, true]);

  showMore();
  expect([button("Previous page"), button("Next page")].map(Boolean)).toEqual([true, true]);
  expect(button("Previous page")?.parentElement).toBe(button("Next page")?.parentElement);
  showMore();
  expect([button("Previous page"), button("Next page")].map(Boolean)).toEqual([true, false]);

  fireEvent.click(button("Previous page") as HTMLElement);
  fireEvent.click(button("Previous page") as HTMLElement);

  expect(screen.getByText("Showing 1 to 10 of 25 matches")).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByText("1 Copy St, Austin, TX 78723").closest("li"));
  expect([button("Previous page"), button("Next page")].map(Boolean)).toEqual([false, true]);
});

test("a carousel in the chat shows its first 10 Homes, with no Show more", () => {
  render(<HomeCards {...result(many(25))} />);

  expect(cardCount()).toBe(10);
  expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
});

test("after Show more, keyboard focus moves to the first card it added, even when the button goes away", () => {
  render(<HomeCards {...inPanel(many(15))} />);

  showMore();

  // The button is gone, since all 15 show; focus is on card 11 rather than lost to the page.
  expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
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

  expect(screen.getAllByRole("listitem", { name: /required|not applied/ })).toHaveLength(5);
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

// Ticket #54: the "All filters" editor, opened from the Results Panel's chips.
function editableWith(criteria: Criteria, uncheckedRequests: string[]) {
  const searched = inPanel([forSale]);
  const chips = chipsFor(criteria, uncheckedRequests);
  return { ...searched, result: { ...searched.result, criteria, uncheckedRequests, chips } };
}
const row = (name: string) => within(screen.getByRole("group", { name }));
const setValue = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const apply = () => fireEvent.click(screen.getByRole("button", { name: "Apply" }));
function openEditor(criteria = panelCriteria, uncheckedRequests = ["charming"]) {
  const refinements: PanelRefinement[] = [];
  render(
    <HomeCards
      {...editableWith(criteria, uncheckedRequests)}
      onRefine={(refinement) => refinements.push(refinement)}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "All filters" }));
  return refinements;
}
const austinForSale = { city: "Austin, TX", status: "forSale" } as const;

test("All filters, the first chip, opens the editor over the panel, and Cancel closes it with nothing applied", () => {
  const refinements = openEditor();

  expect(within(screen.getByRole("list", { name: "Criteria" })).getAllByRole("listitem")[0]?.textContent).toBe(
    "All filters",
  );
  expect(screen.getByRole("dialog", { name: "All filters" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(refinements).toEqual([]);
});

test.each([
  ["3+ bd", "Beds"],
  ["Under $600k", "Price"],
  ["For sale", "Status"],
  ["Can't check: charming", "Can't check"],
])("tapping the %s chip opens the editor at its %s row", (label, name) => {
  render(<HomeCards {...editable()} onRefine={() => {}} />);

  fireEvent.click(screen.getByRole("button", { name: label }));

  expect(screen.getByRole("dialog", { name: "All filters" })).toBeTruthy();
  expect(screen.getByRole("group", { name }).contains(document.activeElement)).toBe(true);
});

test("the editor adds a Criterion the search lacked, such as 2+ baths, and applies it as a refinement", () => {
  const refinements = openEditor();

  setValue(row("Baths").getByLabelText("Min"), "2");
  apply();

  expect(refinements).toEqual([
    {
      criteria: { ...panelCriteria, baths: { min: 2, priority: "must" } },
      uncheckedRequests: ["charming"],
      change: { added: ["2+ ba"], removed: [], changed: [] },
    },
  ]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the editor changes a Criterion's bounds and switches another between Must-have and Nice-to-have", () => {
  const refinements = openEditor();

  setValue(row("Price").getByLabelText("Max"), "540000");
  setValue(row("Beds").getByLabelText("Priority"), "nice");
  apply();

  expect(refinements[0]?.criteria).toEqual({
    ...austinForSale,
    price: { max: 540000, priority: "must" },
    beds: { min: 3, priority: "nice" },
  });
  expect(refinements[0]?.change).toEqual({
    added: [],
    removed: [],
    changed: [
      { from: "Under $600k", to: "Under $540k" },
      { from: "3+ bd", to: "Preferred: 3+ bd" },
    ],
  });
});

test("City is typed and Status is chosen, neither can be removed or made nice-to-haves, and Status is only for sale or for rent", () => {
  openEditor();

  const options = (name: string) =>
    row(name)
      .getAllByRole("option")
      .map((option) => option.textContent);
  expect((row("City").getByRole("textbox") as HTMLInputElement).value).toBe("Austin, TX");
  expect(row("City").queryAllByRole("option")).toEqual([]);
  expect(options("Status")).toEqual(["For sale", "For rent"]);
  expect(row("City").queryByLabelText("Priority")).toBeNull();
  expect(row("Status").queryByLabelText("Priority")).toBeNull();
});

test("switching the Status clears the price, since a sale total and a monthly rent are different units", () => {
  const refinements = openEditor();

  setValue(row("Status").getByRole("combobox"), "forRent");
  expect((row("Price").getByLabelText("Max") as HTMLInputElement).value).toBe("");
  apply();

  expect(refinements[0]?.criteria).toEqual({
    city: "Austin, TX",
    status: "forRent",
    beds: { min: 3, priority: "must" },
  });
});

test.each([
  ["5", { min: 3, max: 5, priority: "must", ideally: { min: 4, max: 4 } }],
  ["3", { min: 3, max: 3, priority: "must" }],
])("a Wish of 4 beds stays when beds become 3 to %s only if it still lies within them", (most, beds) => {
  const criteria: Criteria = { ...austinForSale, beds: { min: 3, priority: "must", ideally: { min: 4, max: 4 } } };
  const refinements = openEditor(criteria, []);

  setValue(row("Beds").getByLabelText("Max"), most);
  apply();

  expect(refinements[0]?.criteria).toEqual({ ...austinForSale, beds });
});

test("a Wish goes when its need becomes a nice-to-have, since only a must-have takes one", () => {
  const criteria: Criteria = { ...austinForSale, beds: { min: 3, priority: "must", ideally: { min: 4, max: 4 } } };
  const refinements = openEditor(criteria, []);

  setValue(row("Beds").getByLabelText("Priority"), "nice");
  apply();

  expect(refinements[0]?.criteria).toEqual({ ...austinForSale, beds: { min: 3, priority: "nice" } });
});

test.each([
  ["Price", "Min", "0", "The price must be whole dollars, from $1 to $100,000,000."],
  ["Price", "Min", "700000", "The min price can't be more than the max price."],
  ["Beds", "Min", "2.5", "Beds must be a whole number, from 0 to 20."],
  ["Beds", "Max", "2", "The min beds can't be more than the max beds."],
  ["Baths", "Min", "1.25", "Baths must be a whole or half number, such as 2 or 2.5, from 0 to 20."],
  ["Square feet", "Min", "0", "Square feet must be a whole number, from 1 to 100,000."],
])("the editor never applies a %s the schema rejects, and says what is wrong", (name, box, value, message) => {
  const refinements = openEditor();

  setValue(row(name).getByLabelText(box), value);
  apply();

  expect(refinements).toEqual([]);
  expect(row(name).getByRole("alert").textContent).toBe(message);
  expect(screen.getByRole("dialog", { name: "All filters" })).toBeTruthy();
});

test.each([
  ["7870", "Each ZIP code must be 5 digits, such as 78704."],
  ["78701 78702 78703 78704 78705 78721 78722 78723 78724 78725 78726", "Enter at most 10 ZIP codes."],
])("the editor refuses the ZIPs %s and says what is wrong", (codes, message) => {
  const refinements = openEditor();

  setValue(row("ZIPs").getByLabelText("ZIP codes"), codes);
  apply();

  expect(refinements).toEqual([]);
  expect(row("ZIPs").getByRole("alert").textContent).toBe(message);
});

test("each Criterion's priority reads Required or Preferred", () => {
  openEditor();

  const options = row("Beds")
    .getAllByRole("option")
    .map((option) => option.textContent);
  expect(options).toEqual(["Required", "Preferred"]);
});

test("an Unchecked Request row with every request removed says what Apply does", () => {
  openEditor();

  fireEvent.click(row("Can't check").getByRole("button", { name: "Remove charming" }));

  expect(row("Can't check").getByText("All removed. Apply to update the search.")).toBeTruthy();
});

test("the editor removes an Unchecked Request, and has no way to add one", () => {
  const refinements = openEditor();

  expect(row("Can't check").queryByRole("textbox")).toBeNull();
  fireEvent.click(row("Can't check").getByRole("button", { name: "Remove charming" }));
  apply();

  expect(refinements).toEqual([
    {
      criteria: panelCriteria,
      uncheckedRequests: [],
      change: { added: [], removed: ["Can't check: charming"], changed: [] },
    },
  ]);
});

test("the editor sets property types and ZIPs, each with its priority", () => {
  const refinements = openEditor(panelCriteria, []);

  fireEvent.click(row("Property types").getByLabelText("Townhouse"));
  fireEvent.click(row("Property types").getByLabelText("Condo"));
  setValue(row("ZIPs").getByLabelText("ZIP codes"), "78704, 78703");
  setValue(row("ZIPs").getByLabelText("Priority"), "nice");
  apply();

  expect(refinements[0]?.criteria).toEqual({
    ...panelCriteria,
    propertyTypes: { types: ["townhouse", "condo"], priority: "must" },
    zips: { codes: ["78704", "78703"], priority: "nice" },
  });
});

test("applying the editor with nothing changed only closes it", () => {
  const refinements = openEditor();

  apply();

  expect(refinements).toEqual([]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("Criteria the person sets run as set, even a rent of up to $600,000 (the owner's decision in #54)", () => {
  const refinements = openEditor(panelCriteria, []);

  setValue(row("Status").getByRole("combobox"), "forRent");
  setValue(row("Price").getByLabelText("Max"), "600000");
  apply();

  expect(refinements[0]?.criteria).toEqual({
    city: "Austin, TX",
    status: "forRent",
    price: { max: 600000, priority: "must" },
    beds: { min: 3, priority: "must" },
  });
});

test("applying with nothing changed only closes the editor, whatever order the search's property types came in", () => {
  const criteria: Criteria = { ...austinForSale, propertyTypes: { types: ["townhouse", "condo"], priority: "must" } };
  const refinements = openEditor(criteria, []);

  apply();

  expect(refinements).toEqual([]);
});

test("switching the Status drops the price's Wish too, since a sale's Wish means nothing for a rent", () => {
  const criteria: Criteria = {
    ...austinForSale,
    price: { min: 400000 as Dollars, priority: "must", ideally: { min: 500000 as Dollars } },
  };
  const refinements = openEditor(criteria, []);

  setValue(row("Status").getByRole("combobox"), "forRent");
  setValue(row("Price").getByLabelText("Min"), "2000");
  apply();

  expect(refinements[0]?.criteria).toEqual({
    city: "Austin, TX",
    status: "forRent",
    price: { min: 2000, priority: "must" },
  });
});

test("switching the City applies it and clears the ZIPs, which belong to the old city (the owner's decision in #54)", () => {
  const criteria: Criteria = { ...austinForSale, zips: { codes: ["78704"], priority: "must" } };
  const refinements = openEditor(criteria, []);

  setValue(row("City").getByRole("textbox"), "Denver, CO");
  expect((row("ZIPs").getByLabelText("ZIP codes") as HTMLInputElement).value).toBe("");
  apply();

  expect(refinements).toEqual([
    {
      criteria: { city: "Denver, CO", status: "forSale" },
      uncheckedRequests: [],
      change: { added: [], removed: ["78704"], changed: [{ from: "Austin, TX", to: "Denver, CO" }] },
    },
  ]);
});

test("typing back the search's own city, in any casing, brings its ZIPs back, so fixing a typo loses nothing", () => {
  const criteria: Criteria = { ...austinForSale, zips: { codes: ["78704"], priority: "must" } };
  const refinements = openEditor(criteria, []);

  setValue(row("City").getByRole("textbox"), "Austin, T");
  expect((row("ZIPs").getByLabelText("ZIP codes") as HTMLInputElement).value).toBe("");
  setValue(row("City").getByRole("textbox"), "austin, tx");
  expect((row("ZIPs").getByLabelText("ZIP codes") as HTMLInputElement).value).toBe("78704");
  apply();

  expect(refinements[0]?.criteria).toEqual({ ...criteria, city: "austin, TX" });
});

test("while a Refinement is updating, the chips don't open the editor, so no edit is lost", () => {
  render(<HomeCards {...editable()} onRefine={() => {}} refining="updating" />);

  const allFilters = screen.getByRole("button", { name: "All filters" });
  expect(allFilters.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(allFilters);
  fireEvent.click(screen.getByRole("button", { name: "3+ bd" }));

  expect(screen.queryByRole("dialog")).toBeNull();
});

test("closing the editor hands keyboard focus back to the chip that opened it", () => {
  render(<HomeCards {...editable()} onRefine={() => {}} />);
  const chip = screen.getByRole("button", { name: "3+ bd" });

  fireEvent.click(chip);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  expect(document.activeElement).toBe(chip);
});

const nearGymAndSchool: Criteria = {
  ...austinForSale,
  nearby: [
    { kind: "gym", maxMiles: 1 as Miles, priority: "must" },
    { kind: "school", maxMiles: 0.5 as Miles, priority: "nice" },
  ],
};

test("removing one Everyday Place's chip keeps the other", () => {
  const refinements: PanelRefinement[] = [];
  render(<HomeCards {...editableWith(nearGymAndSchool, [])} onRefine={(refinement) => refinements.push(refinement)} />);

  fireEvent.click(screen.getByRole("button", { name: "Remove Gym within 1 mi" }));

  expect(refinements).toEqual([
    {
      criteria: { ...austinForSale, nearby: [{ kind: "school", maxMiles: 0.5, priority: "nice" }] },
      uncheckedRequests: [],
      change: { added: [], removed: ["Gym within 1 mi"], changed: [] },
    },
  ]);
});

test("the last Everyday Place's × leaves a search with none, even when its chip says it can't be checked", () => {
  const criteria: Criteria = { ...austinForSale, nearby: [{ kind: "gym", maxMiles: 1 as Miles, priority: "must" }] };
  const refinements: PanelRefinement[] = [];
  const props = editableWith(criteria, []);
  const chips = chipsFor(criteria, [], { "nearby:gym": "loading" });
  render(
    <HomeCards
      {...props}
      result={{ ...props.result, chips }}
      onRefine={(refinement) => refinements.push(refinement)}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Remove Can't check: gym within 1 mi, still loading" }));

  expect(refinements[0]?.criteria).toEqual(austinForSale);
});

test("an Everyday Place's chip opens the editor at its own row", () => {
  render(<HomeCards {...editableWith(nearGymAndSchool, [])} onRefine={() => {}} />);

  fireEvent.click(screen.getByRole("button", { name: "Preferred: School within 0.5 mi" }));

  expect(document.activeElement).toBe(row("Nearby").getByLabelText("Closest school within, in miles"));
});

test("the Nearby section adds, changes and removes each Everyday Place on its own", () => {
  const refinements = openEditor(nearGymAndSchool, []);
  const miles = (name: string) => row("Nearby").getByLabelText(`Closest ${name} within, in miles`);

  setValue(miles("gym"), "2");
  setValue(miles("school"), "");
  setValue(miles("laundry"), "0.5");
  setValue(row("Nearby").getByLabelText("Priority for laundry"), "nice");
  apply();

  expect(refinements).toEqual([
    {
      criteria: {
        ...austinForSale,
        nearby: [
          { kind: "gym", maxMiles: 2, priority: "must" },
          { kind: "laundry", maxMiles: 0.5, priority: "nice" },
        ],
      },
      uncheckedRequests: [],
      change: {
        added: ["Preferred: Laundry within 0.5 mi"],
        removed: ["Preferred: School within 0.5 mi"],
        changed: [{ from: "Gym within 1 mi", to: "Gym within 2 mi" }],
      },
    },
  ]);
});

test("applying another edit keeps the Everyday Places, and a new City keeps them too", () => {
  const refinements = openEditor(nearGymAndSchool, []);

  setValue(row("Beds").getByLabelText("Min"), "3");
  setValue(row("City").getByRole("textbox"), "Denver, CO");
  apply();

  expect(refinements[0]?.criteria).toEqual({
    ...nearGymAndSchool,
    city: "Denver, CO",
    beds: { min: 3, priority: "must" },
  });
});

test.each(["0", "11"])("the editor refuses %s miles to an Everyday Place, and says what is wrong", (value) => {
  const refinements = openEditor(nearGymAndSchool, []);

  setValue(row("Nearby").getByLabelText("Closest gym within, in miles"), value);
  apply();

  expect(refinements).toEqual([]);
  expect(row("Nearby").getByRole("alert").textContent).toBe("The distance to a gym must be from 0.1 to 10 miles.");
});

const office: Commute = { name: "office", address: "1100 Congress Ave", maxMinutes: 25 as Minutes, priority: "must" };
const campus: Commute = { name: 'UT "main"', address: "UT Austin", maxMinutes: 20 as Minutes, priority: "nice" };
const twoCommutes: Criteria = { ...austinForSale, commutes: [office, campus] };
const matched = "1100 Congress Avenue, Austin, TX 78701, United States of America";
const addButton = () => screen.getByRole("button", { name: "+ Add commute location" });
const section = () => within(screen.getByRole("group", { name: "Commute locations" }));
// Renders a search in the panel, with office's address matched, and collects its Refinements.
function commutePanel(criteria: Criteria, chips = chipsFor(criteria, [])) {
  const refinements: PanelRefinement[] = [];
  const props = editableWith(criteria, []);
  render(
    <HomeCards
      {...props}
      result={{ ...props.result, chips }}
      addresses={{ office: matched }}
      onRefine={(refinement) => refinements.push(refinement)}
    />,
  );
  return refinements;
}

test("+ Add commute location ends the chip row and adds one from a new, focused row", () => {
  const refinements = commutePanel({ ...austinForSale, commutes: [office] });
  const chips = within(screen.getByRole("list", { name: "Criteria" })).getAllByRole("listitem");
  expect(chips.at(-1)?.textContent).toBe("+ Add commute location");

  fireEvent.click(addButton());
  const added = row("New commute location");
  expect(document.activeElement).toBe(added.getByLabelText("Name"));
  expect((added.getByLabelText("Within, in minutes") as HTMLInputElement).value).toBe("30");
  setValue(added.getByLabelText("Name"), "gran");
  setValue(row("gran").getByLabelText("Address"), "500 W 2nd St");
  setValue(row("gran").getByLabelText("Priority for gran"), "nice");
  apply();

  expect(refinements).toEqual([
    {
      criteria: {
        ...austinForSale,
        commutes: [office, { name: "gran", address: "500 W 2nd St", maxMinutes: 30, priority: "nice" }],
      },
      uncheckedRequests: [],
      change: { added: ["Preferred: ≤ 30 min to gran"], removed: [], changed: [] },
    },
  ]);
});

test("a new row left empty is no Criterion, and closing the editor returns focus to + Add commute location", () => {
  const refinements = commutePanel(austinForSale);

  fireEvent.click(addButton());
  apply();

  expect(refinements).toEqual([]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(addButton());
});

test("a Commute Location's chip opens its own row, with the address it matched, and editing it changes it alone", () => {
  const refinements = commutePanel(twoCommutes);

  fireEvent.click(screen.getByRole("button", { name: "≤ 25 min to office" }));
  expect(document.activeElement).toBe(row("office").getByLabelText("Name"));
  expect(row("office").getByText(`Matched: ${matched}`)).toBeTruthy();
  expect(row('UT "main"').queryByText(/Matched/)).toBeNull();
  setValue(row("office").getByLabelText("Within, in minutes"), "35");
  apply();

  expect(refinements[0]?.criteria.commutes).toEqual([{ ...office, maxMinutes: 35 }, campus]);
  expect(refinements[0]?.change).toEqual({
    added: [],
    removed: [],
    changed: [{ from: "≤ 25 min to office", to: "≤ 35 min to office" }],
  });
});

test("a chip whose name holds a quote opens its row, and a changed address no longer shows the old match", () => {
  commutePanel(twoCommutes);

  fireEvent.click(screen.getByRole("button", { name: 'Preferred: ≤ 20 min to UT "main"' }));
  expect(document.activeElement).toBe(row('UT "main"').getByLabelText("Name"));

  setValue(row("office").getByLabelText("Address"), "500 W 2nd St");
  expect(screen.queryByText(/Matched/)).toBeNull();
});

test("a Commute Location not found opens its own row from its chip, and its × removes only that one", () => {
  const refinements = commutePanel(
    twoCommutes,
    chipsFor(twoCommutes, [], { [commuteId("office")]: "addressNotFound" }),
  );
  const label = "Can't check: office, address not found";

  fireEvent.click(screen.getByRole("button", { name: label }));
  expect(document.activeElement).toBe(row("office").getByLabelText("Name"));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: `Remove ${label}` }));

  expect(refinements).toEqual([
    {
      criteria: { ...austinForSale, commutes: [campus] },
      uncheckedRequests: [],
      change: { added: [], removed: [label], changed: [] },
    },
  ]);
});

test("removing and adding rows in the editor keeps keyboard focus in the section, up to 5 rows", () => {
  const refinements = commutePanel(twoCommutes);
  fireEvent.click(screen.getByRole("button", { name: "≤ 25 min to office" }));

  fireEvent.click(row("office").getByRole("button", { name: "Remove office" }));
  const add = () => section().getByRole("button", { name: "Add another" });
  expect(document.activeElement).toBe(add());
  for (let rows = 1; rows < 5; rows++) fireEvent.click(add());
  expect(section().getAllByLabelText("Name")).toHaveLength(5);
  expect(document.activeElement).toBe(section().getAllByLabelText("Name").at(-1));
  expect(section().queryByRole("button", { name: "Add another" })).toBeNull();
  apply();

  expect(refinements[0]?.criteria.commutes).toEqual([campus]);
  expect(refinements[0]?.change.removed).toEqual(["≤ 25 min to office"]);
});

test("a search with 5 Commute Locations offers no sixth", () => {
  const commutes = [1, 2, 3, 4, 5].map((n) => ({ ...office, name: `place ${n}` }));
  commutePanel({ ...austinForSale, commutes });

  expect(screen.queryByRole("button", { name: "+ Add commute location" })).toBeNull();
});

test.each([
  ["Address", "", "Enter a name and an address."],
  ["Within, in minutes", "0", "The drive must be whole minutes, from 1 to 120."],
  ["Within, in minutes", "", "The drive must be whole minutes, from 1 to 120."],
  ["Name", 'ut  "MAIN"', "Another commute location has this name."],
])("a Commute Location whose %s is '%s' is refused in its own row", (field, value, message) => {
  const refinements = commutePanel({ ...austinForSale, commutes: [campus, office] });
  fireEvent.click(screen.getByRole("button", { name: "≤ 25 min to office" }));
  const own = row("office");

  setValue(own.getByLabelText(field), value);
  apply();

  expect(refinements).toEqual([]);
  expect(own.getByRole("alert").textContent).toBe(message);
  expect(screen.getAllByRole("alert")).toHaveLength(1);
});

test("a new City starts with no Commute Locations", () => {
  const refinements = commutePanel(twoCommutes);
  fireEvent.click(screen.getByRole("button", { name: "All filters" }));

  setValue(row("City").getByRole("textbox"), "Denver, CO");
  apply();

  expect(refinements[0]?.criteria).toEqual({ city: "Denver, CO", status: "forSale" });
});
