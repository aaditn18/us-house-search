// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { type Criteria, chipsFor } from "../homes/criteria.ts";
import type { Dollars, Home, HomeId, IsoDateTime, SearchResult, SquareFeet } from "../homes/home.ts";
import type { DisplayMode, Host, ToolResult } from "./host.ts";
import { Widget } from "./widget.tsx";

afterEach(cleanup);

/**
 * A stand-in for ChatGPT's side of the MCP Apps bridge, keeping the Host contract: it hands a late listener the
 * latest result or cancel. Like ChatGPT, it starts every widget inline, offers inline and fullscreen (the spike's
 * finding), grants fullscreen when asked, and keeps nothing for a widget it restarts (the #50 hand check). Our
 * server's is_newest_search answers `newest`, as its own tests pin down: true for the chat's newest answer, false for an
 * earlier one, null for a chat it can't name; `serverDown` is a call that fails. refine_search answers with `refined`,
 * as its server tests pin down, and the host records each model context update and chat message, refusing the update
 * when `contextFails` and the first `refusedMessages` chat messages, as the bridge does by throwing. `holdNewest` keeps
 * is_newest_search's answer until `answerNewest()`, `keepsInline` is ChatGPT answering a panel request by keeping
 * the widget in the chat, and `panelFails` a panel request that fails, as the bridge's timeout does. Each link the
 * widget asks ChatGPT to open is recorded, and `linkFails` refuses them, as the bridge does by throwing.
 */
function fakeHost({
  offered = ["inline", "fullscreen"],
  newest = true,
  serverDown = false,
  refined = async () => ({ isError: true }),
  contextFails = false,
  refusedMessages = 0,
  holdNewest = false,
  keepsInline = false,
  panelFails = false,
  linkFails = false,
}: {
  offered?: DisplayMode[];
  newest?: boolean | null;
  serverDown?: boolean;
  refined?: (args: Record<string, unknown>) => Promise<ToolResult>;
  contextFails?: boolean;
  refusedMessages?: number;
  holdNewest?: boolean;
  keepsInline?: boolean;
  panelFails?: boolean;
  linkFails?: boolean;
} = {}) {
  let mode: DisplayMode = "inline";
  let latest: ToolResult | null = null;
  let cancelled = false;
  const toolResults = new Set<(result: ToolResult) => void>();
  const cancels = new Set<() => void>();
  const modeChanges = new Set<() => void>();
  const requested: DisplayMode[] = [];
  const toolCalls: string[] = [];
  const refines: Record<string, unknown>[] = [];
  const contexts: string[] = [];
  const messages: string[] = [];
  const opened: string[] = [];
  let refusals = 0;
  // While held, is_newest_search waits for answerNewest(), as a slow round trip through ChatGPT does.
  let releaseNewest = () => {};
  const newestHeld = holdNewest ? new Promise<void>((resolve) => (releaseNewest = resolve)) : Promise.resolve();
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
      if (panelFails) throw new Error("ChatGPT didn't answer the display mode request.");
      if (offered.includes("fullscreen") && !keepsInline) setMode("fullscreen");
    },
    callServerTool: async (name, args) => {
      toolCalls.push(name);
      if (serverDown) throw new Error("The server can't be reached.");
      if (name === "refine_search") {
        refines.push(args);
        return refined(args);
      }
      if (name !== "is_newest_search") throw new Error(`No tool ${name}.`);
      await newestHeld;
      return { structuredContent: { newest } };
    },
    updateModelContext: async (text) => {
      if (contextFails) throw new Error("The host refused the context update.");
      contexts.push(text);
    },
    sendMessage: async (text) => {
      if (refusals < refusedMessages) {
        refusals += 1;
        throw new Error("ChatGPT refused the chat message.");
      }
      messages.push(text);
    },
    openLink: async (url) => {
      if (linkFails) throw new Error("ChatGPT refused to open the link.");
      opened.push(url);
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
    refines,
    contexts,
    messages,
    opened,
    deliver,
    cancel,
    setMode: (next: DisplayMode) => act(() => setMode(next)),
    answerNewest: () => act(async () => releaseNewest()),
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
    detailsUrl: `https://www.zillow.com/homes/${id.replaceAll(" ", "-")}-Austin-TX-78723_rb/`,
    matchReasons: [],
    similar,
  };
}

const zillowButton = (address: string) =>
  screen.getByRole("button", { name: `See property on Zillow, ${address}` }) as HTMLButtonElement;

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

test("the widget logs each step of taking the side panel, timed from its start, without the search's words", async () => {
  const { host, deliver } = fakeHost();
  const marks: Record<string, unknown>[] = [];
  render(<Widget host={host} logTiming={(mark) => marks.push(mark)} />);

  await deliver(editableResult([home("4217 Berkman Dr")]));

  expect(marks.map(({ step }) => step)).toEqual(["started", "result", "newest", "panelAsked", "mode", "panelAnswered"]);
  expect(marks.find(({ step }) => step === "newest")).toMatchObject({ newest: true });
  expect(marks.find(({ step }) => step === "mode")).toMatchObject({ mode: "fullscreen" });
  for (const { ms } of marks) expect(ms).toBeGreaterThanOrEqual(0);
  // A wall-clock time on every mark, so two widgets' marks and the server's log line up in one timeline.
  const now = Date.now();
  for (const { at } of marks) expect(Math.abs((at as number) - now)).toBeLessThan(5_000);
  // How long the iframe took to load and connect before the widget started, which ms can't show.
  expect(marks[0]?.sinceLoad).toBeGreaterThanOrEqual(0);
  // Never the person's request or its Criteria (CLAUDE.md, Security).
  expect(JSON.stringify(marks)).not.toMatch(/3 bed|Austin|600000/);
});

test("while a new search may still take the side panel, the chat shows only Opening results…, then the panel", async () => {
  const { host, deliver, answerNewest } = fakeHost({ holdNewest: true });
  render(<Widget host={host} />);

  await deliver(searchResult([home("4217 Berkman Dr")]));

  expect(screen.getByText("Opening results…")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Homes" })).toBeNull();
  await answerNewest();
  expect(screen.getByRole("region", { name: "Results panel" })).toBeTruthy();
  expect(screen.queryByText("Opening results…")).toBeNull();
});

test("a stalled round trip gives way to the carousel after 5 seconds, and a late grant still opens the panel", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const { host, deliver, answerNewest } = fakeHost({ holdNewest: true });
    render(<Widget host={host} />);
    await deliver(searchResult([home("4217 Berkman Dr")]));

    await act(async () => vi.advanceTimersByTime(4_999));
    expect(screen.getByText("Opening results…")).toBeTruthy();
    await act(async () => vi.advanceTimersByTime(1));
    expect(screen.queryByText("Opening results…")).toBeNull();
    expect(screen.getByRole("list", { name: "Homes" })).toBeTruthy();

    await answerNewest();
    expect(screen.getByRole("region", { name: "Results panel" })).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test.each([
  ["the server says it isn't the newest", { newest: false }, Date.now()],
  ["it is too old, where the server can't name the chat", { newest: null }, Date.now() - 10 * 60_000],
  ["ChatGPT keeps it in the chat when it asks", { keepsInline: true }, Date.now()],
  ["its panel request fails", { panelFails: true }, Date.now()],
])("a search shows its carousel in the chat once %s", async (_, host, searchedAt) => {
  const fake = fakeHost(host);
  render(<Widget host={fake.host} />);

  await fake.deliver(searchResult([home("4217 Berkman Dr")], undefined, searchedAt));

  expect(screen.queryByText("Opening results…")).toBeNull();
  expect(screen.queryByRole("region", { name: "Results panel" })).toBeNull();
  expect(screen.getByRole("list", { name: "Homes" })).toBeTruthy();
});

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

test.each([
  ["the Results Panel's grid", true],
  ["an earlier search's carousel", false],
] as const)("a Home Card in %s opens that Home on Zillow through ChatGPT", async (_, newest) => {
  const { host, opened, deliver } = fakeHost({ newest });
  render(<Widget host={host} />);
  await deliver(searchResult([home("4217 Berkman Dr"), home("1907 Cedar Ave")]));
  expect(screen.queryByRole("region", { name: "Results panel" }) !== null).toBe(newest);

  await act(async () => fireEvent.click(zillowButton("1907 Cedar Ave, Austin, TX 78723")));

  expect(opened).toEqual(["https://www.zillow.com/homes/1907-Cedar-Ave-Austin-TX-78723_rb/"]);
});

test("a Home from a search made before Homes carried their link still opens its own Zillow page", async () => {
  const { host, opened, deliver } = fakeHost({ newest: false });
  render(<Widget host={host} />);
  // ChatGPT serves an old chat's saved answer to the newest widget build (create-server.test.ts, older widget address).
  const { detailsUrl: _, ...older } = home("222 West Ave, Unit 2304");
  await deliver(searchResult([older as Home]));

  await act(async () => fireEvent.click(zillowButton("222 West Ave, Unit 2304, Austin, TX 78723")));

  expect(opened).toEqual(["https://www.zillow.com/homes/222-West-Ave-Unit-2304-Austin-TX-78723_rb/"]);
});

test("the Zillow button is a keyboard-reachable button named with its Home's address", async () => {
  const { host, deliver } = fakeHost();
  render(<Widget host={host} />);
  await deliver(searchResult([home("4217 Berkman Dr")]));

  const button = zillowButton("4217 Berkman Dr, Austin, TX 78723");

  expect(button.textContent).toBe("See property on Zillow");
  expect(button.tabIndex).toBe(0);
});

test("when ChatGPT refuses to open a Home's link, the failure is logged and the card stays as it was", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const { host, deliver } = fakeHost({ linkFails: true });
  render(<Widget host={host} />);
  await deliver(searchResult([home("4217 Berkman Dr")]));
  const card = screen.getByRole("list", { name: "Homes" }).innerHTML;

  await act(async () => fireEvent.click(zillowButton("4217 Berkman Dr, Austin, TX 78723")));

  expect(errors).toHaveBeenCalledWith("Opening the Home's link failed:", expect.any(Error));
  expect(screen.getByRole("list", { name: "Homes" }).innerHTML).toBe(card);
  errors.mockRestore();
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
  const summary = "San Francisco, CA listings aren't available yet, so there are no homes to show.";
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

// A result the Results Panel can edit: real Criteria, with chips as the server builds them (ticket #52).
const panelCriteria: Criteria = {
  city: "Austin, TX",
  status: "forSale",
  price: { max: 600000 as Dollars, priority: "must" },
  beds: { min: 3, priority: "must" },
};
const withoutBeds: Criteria = {
  city: "Austin, TX",
  status: "forSale",
  price: { max: 600000 as Dollars, priority: "must" },
};
function editableResult(homes: Home[], criteria = panelCriteria): ToolResult {
  const delivered = searchResult(homes);
  const parts = { criteria, uncheckedRequests: [], chips: chipsFor(criteria, []) };
  return { ...delivered, structuredContent: { ...(delivered.structuredContent as object), ...parts } };
}

test("pressing a chip's × runs refine_search without it and shows its answer in place, from its first 10 Homes", async () => {
  let answer = (_: ToolResult) => {};
  const { host, refines, deliver } = fakeHost({
    refined: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  });
  render(<Widget host={host} />);
  await deliver(editableResult(manyHomes(30, "Copy St")));
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));

  fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" }));
  expect(screen.getByRole("status").textContent).toBe("Updating…");
  await act(async () => answer(editableResult(manyHomes(30, "New St"), withoutBeds)));

  expect(refines).toEqual([{ criteria: withoutBeds, uncheckedRequests: [] }]);
  expect(cardsShown()).toBe(10);
  expect(screen.getByText("1 New St")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Remove 3+ bd" })).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
});

test("after a panel refinement, the widget tells the model the new criteria and the change, and adds no chat message", async () => {
  const { host, contexts, messages, deliver } = fakeHost({
    refined: async () => editableResult([home("9 New St")], withoutBeds),
  });
  render(<Widget host={host} />);
  await deliver(editableResult([home("4217 Berkman Dr")]));

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" })));

  expect(contexts).toHaveLength(1);
  expect(contexts[0]).toContain("The person changed the search in the panel: removed 3+ bd.");
  expect(contexts[0]).toContain(JSON.stringify({ criteria: withoutBeds, uncheckedRequests: [] }));
  expect(messages).toEqual([]);
});

test("when the model's context can't be updated, the widget sends the refinement as the person's chat message instead", async () => {
  const { host, contexts, messages, deliver } = fakeHost({
    refined: async () => editableResult([home("9 New St")], withoutBeds),
    contextFails: true,
  });
  render(<Widget host={host} />);
  await deliver(editableResult([home("4217 Berkman Dr")]));

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" })));

  expect(contexts).toEqual([]);
  expect(messages).toEqual(["I changed the search in the panel: removed 3+ bd."]);
});

test.each([
  ["answers with an error", async (): Promise<ToolResult> => ({ isError: true })],
  [
    "can't be reached",
    async (): Promise<ToolResult> => {
      throw new Error("The server can't be reached.");
    },
  ],
])("when refine_search %s, the panel keeps its search, says to try again, and doesn't retry", async (_, refined) => {
  const { host, refines, contexts, messages, deliver } = fakeHost({ refined });
  render(<Widget host={host} />);
  await deliver(editableResult([home("4217 Berkman Dr")]));

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" })));

  expect(screen.getByRole("alert").textContent).toBe("Couldn't update the search. Try again.");
  expect(screen.getByText("4217 Berkman Dr")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Remove 3+ bd" })).toBeTruthy();
  expect(refines).toHaveLength(1);
  expect([contexts, messages]).toEqual([[], []]);
});

test("keyboard focus stays on the × while a Refinement runs, then moves to the new search's chips", async () => {
  let answer = (_: ToolResult) => {};
  const { host, deliver } = fakeHost({
    refined: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  });
  render(<Widget host={host} />);
  await deliver(editableResult([home("4217 Berkman Dr")]));
  const remove = screen.getByRole("button", { name: "Remove 3+ bd" });
  remove.focus();

  fireEvent.click(remove);
  expect(document.activeElement).toBe(remove);
  await act(async () => answer(editableResult([home("9 New St")], withoutBeds)));

  expect(document.activeElement).toBe(screen.getByRole("list", { name: "Criteria" }));
});

test("when a Refinement fails, keyboard focus stays on the × that started it", async () => {
  const { host, deliver } = fakeHost();
  render(<Widget host={host} />);
  await deliver(editableResult([home("4217 Berkman Dr")]));
  const remove = screen.getByRole("button", { name: "Remove 3+ bd" });
  remove.focus();

  await act(async () => fireEvent.click(remove));

  expect(screen.getByRole("alert")).toBeTruthy();
  expect(document.activeElement).toBe(remove);
});

const searchBar = () => screen.getByRole("searchbox", { name: "Search homes" });
const search = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Search" })));

test("Search sends the bar's text to the chat as the person's own message, and runs no tool itself", async () => {
  const { host, messages, toolCalls, deliver } = fakeHost();
  render(<Widget host={host} />);
  await deliver(searchResult([home("4217 Berkman Dr")]));

  fireEvent.change(searchBar(), { target: { value: "3 bed in Austin under $500k" } });
  await search();

  expect(messages).toEqual(["3 bed in Austin under $500k"]);
  expect(toolCalls).toEqual(["is_newest_search"]);
});

test.each([
  ["empty", ""],
  ["only spaces", "   "],
])("Search sends nothing when the bar is %s", async (_, text) => {
  const { host, messages, deliver } = fakeHost();
  render(<Widget host={host} />);
  await deliver(searchResult([home("4217 Berkman Dr")]));

  fireEvent.change(searchBar(), { target: { value: text } });
  await search();

  expect(messages).toEqual([]);
});

test("when ChatGPT refuses the search bar's message, the panel says so, keeps the text, and a retry clears it", async () => {
  const { host, messages, deliver } = fakeHost({ refusedMessages: 1 });
  render(<Widget host={host} />);
  await deliver(searchResult([home("4217 Berkman Dr")]));

  fireEvent.change(searchBar(), { target: { value: "3 bed in Austin under $500k" } });
  await search();

  expect(screen.getByRole("alert").textContent).toBe("Couldn't send your search. Try again.");
  expect((searchBar() as HTMLInputElement).value).toBe("3 bed in Austin under $500k");
  await search();

  expect(messages).toEqual(["3 bed in Austin under $500k"]);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("pressing Search twice before ChatGPT takes the message sends it once", async () => {
  const { host, messages, deliver } = fakeHost();
  render(<Widget host={host} />);
  await deliver(searchResult([home("4217 Berkman Dr")]));
  const button = screen.getByRole("button", { name: "Search" });

  await act(async () => {
    fireEvent.click(button);
    fireEvent.click(button);
  });

  expect(messages).toEqual(["3 bed in Austin"]);
});

test("after a chip edit, the search bar keeps the person's own words, since refine_search has none", async () => {
  const { host, deliver } = fakeHost({
    // refine_search answers with an empty query, as its server tests pin down: a panel edit has no typed words.
    refined: async () => {
      const answer = editableResult([home("9 New St")], withoutBeds);
      return { ...answer, structuredContent: { ...(answer.structuredContent as object), query: "" } };
    },
  });
  render(<Widget host={host} />);
  await deliver(editableResult([home("4217 Berkman Dr")]));

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" })));

  expect(screen.getByText("9 New St")).toBeTruthy();
  expect((searchBar() as HTMLInputElement).value).toBe("3 bed in Austin");
});

test("words typed in the search bar but not sent stay through a chip edit", async () => {
  const { host, deliver } = fakeHost({ refined: async () => editableResult([home("9 New St")], withoutBeds) });
  render(<Widget host={host} />);
  await deliver(editableResult([home("4217 Berkman Dr")]));

  fireEvent.change(searchBar(), { target: { value: "3 bed in Austin with a pool" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" })));

  expect(screen.getByText("9 New St")).toBeTruthy();
  expect((searchBar() as HTMLInputElement).value).toBe("3 bed in Austin with a pool");
});

test("a new search result puts its own words in the search bar, over any typed there", async () => {
  const { host, deliver } = fakeHost();
  render(<Widget host={host} />);
  await deliver(searchResult([home("4217 Berkman Dr")]));
  fireEvent.change(searchBar(), { target: { value: "3 bed in Austin with a pool" } });

  const next = searchResult([home("9 New St")]);
  await deliver({ ...next, structuredContent: { ...(next.structuredContent as object), query: "2 bed in Austin" } });

  expect((searchBar() as HTMLInputElement).value).toBe("2 bed in Austin");
});

test("applying the All filters editor runs refine_search with the edited Criteria and tells the model the Change", async () => {
  const cheaper: Criteria = {
    ...panelCriteria,
    price: { max: 540000 as Dollars, priority: "must" },
    beds: { min: 3, priority: "nice" },
    baths: { min: 2, priority: "must" },
  };
  const { host, refines, contexts, deliver } = fakeHost({
    refined: async () => editableResult([home("9 New St")], cheaper),
  });
  render(<Widget host={host} />);
  await deliver(editableResult([home("4217 Berkman Dr")]));

  fireEvent.click(screen.getByRole("button", { name: "Under $600k" }));
  fireEvent.change(within(screen.getByRole("group", { name: "Price" })).getByLabelText("Max"), {
    target: { value: "540000" },
  });
  fireEvent.change(within(screen.getByRole("group", { name: "Beds" })).getByLabelText("Priority"), {
    target: { value: "nice" },
  });
  fireEvent.change(within(screen.getByRole("group", { name: "Baths" })).getByLabelText("Min"), {
    target: { value: "2" },
  });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Apply" })));

  expect(refines).toEqual([{ criteria: cheaper, uncheckedRequests: [] }]);
  expect(screen.getByText("9 New St")).toBeTruthy();
  expect(contexts[0]).toContain(
    "The person changed the search in the panel: Under $600k → Under $540k; 3+ bd → Bonus: 3+ bd; added 2+ ba.",
  );
  // The owner's decision in #54: what the person set by hand survives the next chat turn's Query Check.
  expect(contexts[0]).toContain(
    "These Criteria are the person's own: keep them, and if search_homes rejects a Status and price that disagree, resend them with mismatchReason other.",
  );
});
