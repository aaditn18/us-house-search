// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import type { Dollars, Home, HomeId, IsoDateTime, SearchResult, SquareFeet } from "../homes/home.ts";
import type { DisplayMode, Host, ToolResult } from "./host.ts";
import { Widget } from "./widget.tsx";

afterEach(cleanup);

/**
 * A stand-in for ChatGPT's side of the MCP Apps bridge, keeping the Host contract: it hands a late listener the
 * latest result or cancel. Like ChatGPT, it starts every widget inline, offers inline and fullscreen (the spike's
 * finding), grants fullscreen when asked, and keeps nothing for a widget it restarts (the #50 hand check). Our
 * server's is_newest_search answers `newest`, as its own tests pin down: true for the chat's newest answer, false for an
 * earlier one, null for a chat it can't name; `serverDown` is a call that fails.
 */
function fakeHost({
  offered = ["inline", "fullscreen"],
  newest = true,
  serverDown = false,
}: {
  offered?: DisplayMode[];
  newest?: boolean | null;
  serverDown?: boolean;
} = {}) {
  let mode: DisplayMode = "inline";
  let latest: ToolResult | null = null;
  let cancelled = false;
  const toolResults = new Set<(result: ToolResult) => void>();
  const cancels = new Set<() => void>();
  const modeChanges = new Set<() => void>();
  const requested: DisplayMode[] = [];
  const toolCalls: string[] = [];
  const subscribe = <T,>(all: Set<T>, listener: T) => {
    all.add(listener);
    return () => {
      all.delete(listener);
    };
  };
  const setMode = (next: DisplayMode) => {
    mode = next;
    for (const listener of modeChanges) listener();
  };
  const host: Host = {
    onToolResult: (listener) => {
      if (latest) listener(latest);
      return subscribe(toolResults, listener);
    },
    onToolCancelled: (listener) => {
      if (cancelled) listener();
      return subscribe(cancels, listener);
    },
    displayMode: () => ({ mode, offered }),
    onDisplayModeChange: (listener) => subscribe(modeChanges, listener),
    requestFullscreen: async () => {
      requested.push("fullscreen");
      if (offered.includes("fullscreen")) setMode("fullscreen");
    },
    callServerTool: async (name) => {
      toolCalls.push(name);
      if (serverDown) throw new Error("The server can't be reached.");
      if (name !== "is_newest_search") throw new Error(`No tool ${name}.`);
      return { structuredContent: { newest } };
    },
  };
  const deliver = (result: ToolResult) =>
    act(async () => {
      latest = result;
      for (const listener of toolResults) listener(result);
    });
  const cancel = () =>
    act(() => {
      cancelled = true;
      for (const listener of cancels) listener();
    });
  return {
    host,
    requested,
    toolCalls,
    deliver,
    cancel,
    setMode: (next: DisplayMode) => act(() => setMode(next)),
  };
}

function home(id: string, similar = false): Home {
  return {
    id: id as HomeId,
    status: "forSale",
    propertyType: "singleFamily",
    listedDate: "2026-11-02T00:00:00.000Z" as IsoDateTime,
    price: { dollars: 579000 as Dollars, per: "total" },
    beds: 3,
    baths: 2,
    squareFeet: 1740 as SquareFeet,
    address: { line: id, city: "Austin", state: "TX", zip: "78723" },
    location: { lat: 30.30561, lng: -97.69873 },
    photoUrl: null,
    mapUrl: null,
    matchReasons: [],
    similar,
  };
}

// search_homes's result as ChatGPT delivers it: the model's part in structuredContent, the full Homes and the time of
// the search in _meta. A new result was made just now.
function searchResult(
  homes: Home[],
  summary = "2 matches in Austin, TX, from all 2 of the city's listings.",
  searchedAt = Date.now(),
): ToolResult {
  const structuredContent: Partial<SearchResult> = {
    query: "3 bed in Austin",
    title: "3 bed homes for sale in Austin, TX",
    summary,
    note: "From all 2 of Austin's listings.",
    matches: homes.filter(({ similar }) => !similar).length,
    similar: homes.filter(({ similar }) => similar).length,
    chips: [],
    homes: [],
    updatedDaysAgo: null,
  };
  return { structuredContent, _meta: { homes, searchedAt } };
}

test("every search result asks ChatGPT for the side panel as it arrives", async () => {
  const { host, requested, deliver } = fakeHost();
  render(<Widget host={host} />);

  await deliver(searchResult([home("4217 Berkman Dr")]));

  expect(requested).toEqual(["fullscreen"]);
});

test("an earlier search that ChatGPT restarts in the chat doesn't take the side panel back, however recent", async () => {
  // Two searches 15 seconds apart, then a reload, or a scroll back, restarts the earlier one's widget with its
  // answer of 20 seconds ago; the side panel belongs to the newer search (ADR 0004).
  const { host, requested, deliver } = fakeHost({ newest: false });
  render(<Widget host={host} />);

  await deliver(searchResult([home("4217 Berkman Dr")], undefined, Date.now() - 20_000));

  expect(requested).toEqual([]);
  expect(screen.getByRole("list", { name: "Homes" })).toBeTruthy();
});

test.each([
  ["can't name the chat", { newest: null }],
  ["can't be reached", { serverDown: true }],
])("where the server %s, a new answer still takes the side panel and an old one doesn't", async (_, server) => {
  const fresh = fakeHost(server);
  render(<Widget host={fresh.host} />);
  await fresh.deliver(searchResult([home("4217 Berkman Dr")]));
  cleanup();
  const old = fakeHost(server);
  render(<Widget host={old.host} />);
  await old.deliver(searchResult([home("4217 Berkman Dr")], undefined, Date.now() - 10 * 60_000));

  expect(fresh.requested).toEqual(["fullscreen"]);
  expect(old.requested).toEqual([]);
});

test.each([
  ["59 seconds", 59_000, ["fullscreen"]],
  ["61 seconds", 61_000, []],
])(
  "where the server can't name the chat, an answer %s old asks for the side panel accordingly",
  async (_, age, asks) => {
    const { host, requested, deliver } = fakeHost({ newest: null });
    render(<Widget host={host} />);

    await deliver(searchResult([home("4217 Berkman Dr")], undefined, Date.now() - age));

    expect(requested).toEqual(asks);
  },
);

test("a cancelled search says there are no homes to show", async () => {
  const { host, cancel } = fakeHost();
  render(<Widget host={host} />);

  await cancel();

  expect(screen.getByText("No homes to show for this request.")).toBeTruthy();
});

test("in the side panel, the Results Panel shows every Match and Similar Home the result holds", async () => {
  const { host, deliver } = fakeHost();
  render(<Widget host={host} />);

  await deliver(searchResult([home("4217 Berkman Dr"), home("1907 Cedar Ave"), home("6604 Shadywood Dr", true)]));

  const panel = screen.getByRole("region", { name: "Results panel" });
  // The test Homes have no Match Reasons, so the Homes list's items are exactly its cards.
  expect(within(within(panel).getByRole("list", { name: "Homes" })).getAllByRole("listitem")).toHaveLength(3);
  expect(within(panel).getByText("Similar")).toBeTruthy();
  expect(within(panel).getByText("2 matches · 1 similar")).toBeTruthy();
});

test("when a newer search takes the side panel, this one shows its carousel in the chat", async () => {
  const { host, deliver, setMode } = fakeHost();
  render(<Widget host={host} />);
  await deliver(searchResult([home("4217 Berkman Dr"), home("1907 Cedar Ave")]));

  // ChatGPT sends the widget back to the chat when a newer one asks for the panel (spike, answer 2b).
  await setMode("inline");

  expect(screen.queryByRole("region", { name: "Results panel" })).toBeNull();
  expect(within(screen.getByRole("list", { name: "Homes" })).getAllByRole("listitem")).toHaveLength(2);
});

test("a search with no Homes takes the side panel too, with only its message and its chips above it", async () => {
  const { host, requested, deliver } = fakeHost();
  render(<Widget host={host} />);
  const summary = "San Francisco, CA isn't cached yet, so there are no Homes to show.";
  const result = searchResult([], summary);
  const chips: SearchResult["chips"] = [{ label: "San Francisco, CA", priority: "must" }];

  await deliver({ ...result, structuredContent: { ...(result.structuredContent as object), chips } });

  const panel = screen.getByRole("region", { name: "Results panel" });
  expect(within(panel).getByText(summary)).toBeTruthy();
  expect(within(panel).getByRole("list", { name: "Criteria" })).toBeTruthy();
  expect(within(panel).queryByRole("list", { name: "Homes" })).toBeNull();
  expect(requested).toEqual(["fullscreen"]);
});

test("a rejected call takes the side panel too, with only its message", async () => {
  const { host, requested, deliver } = fakeHost();
  render(<Widget host={host} />);

  // A Query Check mismatch, as search_homes returns it: an error with text for the model and no structured content.
  await deliver({ isError: true, _meta: { searchedAt: Date.now() } });

  expect(requested).toEqual(["fullscreen"]);
  const panel = screen.getByRole("region", { name: "Results panel" });
  expect(within(panel).getByText("No homes to show for this request.")).toBeTruthy();
});

test("where ChatGPT offers no side panel, the widget shows the carousel without asking for one", async () => {
  const { host, requested, deliver } = fakeHost({ offered: ["inline"] });
  render(<Widget host={host} />);

  await deliver(searchResult([home("4217 Berkman Dr")]));

  expect(requested).toEqual([]);
  expect(screen.queryByRole("region", { name: "Results panel" })).toBeNull();
  expect(screen.getByRole("list", { name: "Homes" })).toBeTruthy();
});

// A result holding n Matches at distinct addresses, as search_homes gives the widget up to 50 (ticket #53).
const manyHomes = (n: number, street: string) =>
  Array.from({ length: n }, (_, index) => home(`${index + 1} ${street}`));
const cardsShown = () => within(screen.getByRole("list", { name: "Homes" })).getAllByRole("listitem").length;

test("Show more adds 10 Homes from the result the panel holds, with no call to the server", async () => {
  const { host, toolCalls, deliver } = fakeHost();
  render(<Widget host={host} />);
  await deliver(searchResult(manyHomes(30, "Copy St")));
  const before = [...toolCalls];

  fireEvent.click(screen.getByRole("button", { name: "Show more" }));

  expect(cardsShown()).toBe(20);
  // Only the newest-search check, which every arriving result makes (ADR 0004).
  expect(before).toEqual(["is_newest_search"]);
  expect(toolCalls).toEqual(before);
});

test("a new result starts the panel again at its first 10 Homes", async () => {
  const { host, deliver } = fakeHost();
  render(<Widget host={host} />);
  await deliver(searchResult(manyHomes(30, "Copy St")));
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));

  await deliver(searchResult(manyHomes(30, "Other St")));

  expect(cardsShown()).toBe(10);
  expect(screen.getByText("1 Other St")).toBeTruthy();
});
