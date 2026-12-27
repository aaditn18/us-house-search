// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { fakeChannel, fakeHost, home, searchResult } from "../../tests/fake-host.ts";
import { type Criteria, chipsFor } from "../homes/criteria.ts";
import type { Dollars, Home, HomeFacts, SearchResult } from "../homes/home.ts";
import { resultsMaps } from "../maps/results-map.ts";
import type { ToolResult } from "./host.ts";
import { Widget } from "./widget.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const zillowButton = (address: string) =>
  screen.getByRole("button", { name: `See property on Zillow, ${address}` }) as HTMLButtonElement;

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

test("Show more swaps in the next 10 Homes from the result the panel holds, with no call to the server", async () => {
  const { host, toolCalls, deliver } = fakeHost();
  render(<Widget host={host} />);
  await deliver(searchResult(manyHomes(30, "Copy St")));
  const before = [...toolCalls];

  fireEvent.click(screen.getByRole("button", { name: "Next page" }));

  expect(cardsShown()).toBe(10);
  expect(screen.getByText("11 Copy St")).toBeTruthy();
  expect(screen.queryByText("10 Copy St")).toBeNull();
  // Only the newest-search check, which every arriving result makes (ADR 0004).
  expect(before).toEqual(["is_newest_search"]);
  expect(toolCalls).toEqual(before);
});

test("a new result starts the panel again at its first 10 Homes", async () => {
  const { host, deliver } = fakeHost();
  render(<Widget host={host} />);
  await deliver(searchResult(manyHomes(30, "Copy St")));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));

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

// A search of 120 Matches, of which the server sent the first 50, as search_homes does.
function firstOf120(): ToolResult {
  const delivered = editableResult(manyHomes(50, "Copy St"));
  return { ...delivered, structuredContent: { ...(delivered.structuredContent as object), matches: 120 } };
}
// more_homes's answer: the next Matches, with their own map pages, numbered on from those before them.
function nextMatches(from: number, count: number): ToolResult {
  const homes = Array.from({ length: count }, (_, index) => home(`${from + index} Copy St`));
  const delivered = searchResult(homes);
  const mapPages = resultsMaps(homes, () => null, { before: from - 1, total: 120 });
  return { ...delivered, _meta: { ...(delivered._meta as object), mapPages } };
}
const showMoreTimes = async (times: number) => {
  for (let click = 0; click < times; click++) {
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next page" })));
  }
};

test("once Show more has shown the 50 Homes the panel holds, the next press loads the next 50 from the server", async () => {
  // The panel names its last Match, whose number is where the next ones start.
  const { host, moreRequests, deliver } = fakeHost({
    more: async ({ after }) => {
      const last = Number(String(after).split(" ")[0]);
      return nextMatches(last + 1, last === 50 ? 50 : 20);
    },
  });
  const maps = fakeChannel();
  render(<Widget host={host} channel={maps.join()} />);
  await deliver(firstOf120());

  await showMoreTimes(4);
  const loadedBefore = [...moreRequests];
  await showMoreTimes(1);

  expect(loadedBefore).toEqual([]);
  expect(moreRequests).toEqual([{ criteria: panelCriteria, uncheckedRequests: [], after: "50 Copy St" }]);
  expect(cardsShown()).toBe(10);
  expect(screen.getByText("51 Copy St")).toBeTruthy();
  expect(screen.getByText("Showing 51 to 60 of 120 matches")).toBeTruthy();
  // The Results Map moves to the page the press showed: Homes 51 to 60.
  expect(maps.sent.at(-1)).toMatchObject({ kind: "show", map: { first: 51, total: 120 } });

  // Four more presses show the 100 loaded, and the fifth loads the last 20.
  await showMoreTimes(4);
  await showMoreTimes(1);

  expect(moreRequests.map(({ after }) => after)).toEqual(["50 Copy St", "100 Copy St"]);
  expect(screen.getByText("Showing 101 to 110 of 120 matches")).toBeTruthy();
  await showMoreTimes(1);
  expect(screen.getByText("Showing 111 to 120 of 120 matches")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
  // 12 presses: slow on a busy machine, and a timed-out test would go on pressing Show more in the next one.
}, 20_000);

test("Previous page goes back over Homes loaded from the server, with no call, and the map follows", async () => {
  const { host, moreRequests, deliver } = fakeHost({ more: async () => nextMatches(51, 50) });
  const maps = fakeChannel();
  render(<Widget host={host} channel={maps.join()} />);
  await deliver(firstOf120());
  await showMoreTimes(5);

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Previous page" })));

  expect(moreRequests).toHaveLength(1);
  expect(screen.getByText("Showing 41 to 50 of 120 matches")).toBeTruthy();
  expect(maps.sent.at(-1)).toMatchObject({ kind: "show", map: { first: 41 } });
  await showMoreTimes(1);
  expect(moreRequests).toHaveLength(1);
  expect(screen.getByText("Showing 51 to 60 of 120 matches")).toBeTruthy();
});

test("when loading more Homes fails, the panel keeps its Homes, says so, and loads again only when pressed", async () => {
  const { host, moreRequests, deliver } = fakeHost();
  render(<Widget host={host} />);
  await deliver(firstOf120());

  await showMoreTimes(5);

  expect(screen.getByText("Showing 41 to 50 of 120 matches")).toBeTruthy();
  expect(screen.getByText("Couldn't load more homes. Try again.")).toBeTruthy();
  expect(moreRequests).toHaveLength(1);
  await showMoreTimes(1);
  expect(moreRequests).toHaveLength(2);
});

test("a second press while the next Homes load sends no second request, and Homes already shown are never added twice", async () => {
  let answer = (_: ToolResult) => {};
  const { host, moreRequests, deliver } = fakeHost({
    more: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  });
  render(<Widget host={host} />);
  await deliver(firstOf120());
  await showMoreTimes(4);

  await showMoreTimes(2);
  // The server's order moved: its next Homes start with two the panel holds already.
  await act(async () => answer(nextMatches(49, 12)));

  expect(moreRequests).toHaveLength(1);
  expect(cardsShown()).toBe(10);
  expect(screen.getByText("51 Copy St")).toBeTruthy();
  expect(screen.getByText("Showing 51 to 60 of 120 matches")).toBeTruthy();
});

test("Homes that load after a new result arrived are dropped, and an answer with none says to try again", async () => {
  let answer = (_: ToolResult) => {};
  const { host, deliver } = fakeHost({
    more: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  });
  render(<Widget host={host} />);
  await deliver(firstOf120());
  await showMoreTimes(5);

  await deliver(firstOf120());
  await act(async () => answer(nextMatches(51, 50)));

  expect(cardsShown()).toBe(10);
  expect(screen.queryByText("51 Copy St")).toBeNull();
  await showMoreTimes(5);
  await act(async () => answer(nextMatches(51, 0)));
  expect(screen.getByText("Showing 41 to 50 of 120 matches")).toBeTruthy();
  expect(screen.getByText("Couldn't load more homes. Try again.")).toBeTruthy();
});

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
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));

  fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" }));
  expect(screen.getByRole("status").textContent).toBe("Updating…");
  await act(async () => answer(editableResult(manyHomes(30, "New St"), withoutBeds)));

  expect(refines).toMatchObject([{ criteria: withoutBeds, uncheckedRequests: [] }]);
  expect(cardsShown()).toBe(10);
  expect(screen.getByText("1 New St")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Remove 3+ bd" })).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
});

test("after a panel refinement, the model hears which Criteria couldn't be checked", async () => {
  const label = "Can't check: gym within 1 mi, still loading";
  const nearGym = { ...withoutBeds, nearby: [{ kind: "gym", maxMiles: 1, priority: "must" }] } as typeof withoutBeds;
  const answer = editableResult([home("9 New St")], nearGym);
  const result = answer.structuredContent as unknown as SearchResult;
  const refined = { ...result, chips: [...result.chips, { label, priority: "unchecked" }] };
  const { host, contexts, deliver } = fakeHost({ refined: async () => ({ ...answer, structuredContent: refined }) });
  render(<Widget host={host} />);
  await deliver(editableResult([home("4217 Berkman Dr")]));

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" })));

  expect(contexts[0]).toContain(`Not applied this time: ${label}.`);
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

  expect(refines).toMatchObject([{ criteria: cheaper, uncheckedRequests: [] }]);
  expect(screen.getByText("9 New St")).toBeTruthy();
  expect(contexts[0]).toContain(
    "The person changed the search in the panel: Under $600k → Under $540k; 3+ bd → Preferred: 3+ bd; added 2+ ba.",
  );
  // The owner's decision in #54: what the person set by hand survives the next chat turn's Query Check.
  expect(contexts[0]).toContain(
    "These Criteria are the person's own: keep them, and if search_homes rejects a Status and price that disagree, resend them with mismatchReason other.",
  );
});

// open_home's answer for 11716 Norwegian Wood Dr, as its server test pins it down, with a second, older event.
const facts = {
  yearBuilt: 1983,
  lotSize: 5619,
  hoaFee: 350,
  pricePerSquareFoot: 215.52,
  daysOnMarket: 481,
  mlsName: "UnlockMLS",
  mlsNumber: "8822045",
  county: "Travis",
  history: [
    { date: "2025-08-31", event: "Sale Listing", price: 250000, removedDate: null },
    { date: "2024-03-02", event: "Sale Listing", price: 265000, removedDate: "2024-05-01T00:00:00.000Z" },
  ],
} as unknown as HomeFacts;
const unknownFacts = {
  yearBuilt: null,
  lotSize: null,
  hoaFee: null,
  pricePerSquareFoot: null,
  daysOnMarket: null,
  mlsName: null,
  mlsNumber: null,
  county: null,
  history: null,
} satisfies HomeFacts;
const answered =
  (answer: HomeFacts = facts, mapUrl: string | null = null) =>
  async (): Promise<ToolResult> => ({ structuredContent: { facts: answer, mapUrl } });

const openButton = (address: string) => screen.getByRole("button", { name: `Open ${address}` });
const quickLook = () => screen.getByRole("article");
const factOf = (label: string) => within(quickLook()).getByText(label).nextElementSibling?.textContent;
// Two Matches and a Similar Home, in the grid's order.
const threeHomes = () => [home("4217 Berkman Dr"), home("1907 Cedar Ave"), home("6604 Shadywood Dr", true)];

async function openedPanel(host: Parameters<typeof fakeHost>[0] = {}, homes = threeHomes()) {
  const fake = fakeHost({ details: answered(), ...host });
  render(<Widget host={fake.host} />);
  await fake.deliver(editableResult(homes));
  return fake;
}

test("clicking a card in the Results Panel opens the Quick Look on that Home, with its facts from open_home", async () => {
  const { homeRequests } = await openedPanel();

  await act(async () => fireEvent.click(openButton("1907 Cedar Ave, Austin, TX 78723")));

  const look = quickLook();
  expect(within(look).getByRole("heading", { level: 3 }).textContent).toBe("1907 Cedar Ave, Austin, TX 78723");
  // The panel's title and count stay above the Quick Look, over the list and the open Home.
  const panel = screen.getByRole("region", { name: "Results panel" });
  expect(within(panel).getByRole("heading", { level: 2 }).textContent).toBe("3 bed homes for sale in Austin, TX");
  expect(within(panel).getByText("2 matches · 1 similar")).toBeTruthy();
  expect(within(look).getByText("$579,000")).toBeTruthy();
  expect(within(look).getByText("3 bd · 2 ba · 1,740 sq ft")).toBeTruthy();
  expect(within(look).getByText("For sale")).toBeTruthy();
  expect(homeRequests).toEqual(["1907 Cedar Ave"]);
  expect(screen.queryByRole("list", { name: "Homes" })).toBeNull();
  // The grid's facts, from RentCast: each label beside its value.
  expect(factOf("Property type")).toBe("Single-family");
  expect(factOf("Year built")).toBe("1983");
  expect(factOf("Lot size")).toBe("5,619 sq ft");
  expect(factOf("HOA fee")).toBe("$350/mo");
  expect(factOf("Price per sq ft")).toBe("$216");
  expect(factOf("Days on market")).toBe("481");
  expect(factOf("MLS")).toBe("UnlockMLS #8822045");
  expect(factOf("County")).toBe("Travis");
  // Only the newest listing event shows, as the Home's listing status; the older one stays out.
  const status = within(look).getByRole("region", { name: "Listing status" });
  expect(status.querySelector("p")?.textContent).toBe("Aug 31, 2025Listed for sale$250,000");
  expect(within(look).queryByText(/Mar 2, 2024/)).toBeNull();
});

test("a Listing that came off the market says so in its listing status", async () => {
  const removed = { date: "2024-03-02", event: "Sale Listing", price: 265000, removedDate: "2024-05-01T00:00:00.000Z" };
  await openedPanel({ details: answered({ ...facts, history: [removed] } as unknown as HomeFacts) });

  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  const status = within(quickLook()).getByRole("region", { name: "Listing status" });
  expect(status.querySelector("p")?.textContent).toBe("Mar 2, 2024Listed for sale$265,000 · off market May 1, 2024");
});

test("each fact RentCast lacks says unknown, the listing status too", async () => {
  await openedPanel({ details: answered(unknownFacts) });

  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  for (const label of ["Year built", "Lot size", "HOA fee", "Price per sq ft", "Days on market", "MLS", "County"]) {
    expect(factOf(label)).toBe("unknown");
  }
  expect(within(screen.getByRole("region", { name: "Listing status" })).getByText("unknown")).toBeTruthy();
});

test("a rent's price per square foot is per month, to the cent", async () => {
  const rental: Home = {
    ...home("907 W Annie St"),
    status: "forRent",
    price: { dollars: 1450 as Dollars, per: "month" },
  };
  await openedPanel({ details: answered({ ...facts, pricePerSquareFoot: 3.03 as Dollars }) }, [rental]);

  await act(async () => fireEvent.click(openButton("907 W Annie St, Austin, TX 78723")));

  expect(factOf("Price per sq ft")).toBe("$3.03/mo");
});

test("when open_home fails, the Quick Look still shows the Home and says its facts couldn't load", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  await openedPanel({ details: async () => ({ isError: true }) });

  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  expect(within(quickLook()).getByRole("heading", { level: 3 }).textContent).toBe("4217 Berkman Dr, Austin, TX 78723");
  expect(within(quickLook()).getByText("Couldn't load this home's facts.")).toBeTruthy();
  errors.mockRestore();
});

test("a Home whose facts failed to load asks once more when the person steps back to it, and one that loaded doesn't", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  let calls = 0;
  const details = async () => (++calls === 1 ? { isError: true } : answered()());
  const { homeRequests } = await openedPanel({ details });
  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));
  expect(within(quickLook()).getByText("Couldn't load this home's facts.")).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next home" })));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Previous home" })));
  expect(factOf("Year built")).toBe("1983");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next home" })));

  expect(homeRequests).toEqual(["4217 Berkman Dr", "1907 Cedar Ave", "4217 Berkman Dr"]);
  errors.mockRestore();
});

test("the Quick Look says when its Home was listed, and Why it matched", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-14T15:00:00.000Z"));
  try {
    const reasons = { ...home("4217 Berkman Dr"), matchReasons: ["✓ Under $600k", "✗ 2 ba, not 3+ ba"] };
    await openedPanel({}, [reasons]);

    await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

    // Listed on 2026-11-02, twelve days before.
    expect(within(quickLook()).getByText("Listed 12 days ago")).toBeTruthy();
    const matched = within(within(quickLook()).getByRole("region", { name: "Why it matched" })).getAllByRole(
      "listitem",
    );
    expect(matched.map((reason) => reason.textContent)).toEqual(["✓ Under $600k", "✗ 2 ba, not 3+ ba"]);
  } finally {
    vi.useRealTimers();
  }
});

test("a compact card opens another Home, and the open one is marked as current", async () => {
  const { homeRequests } = await openedPanel();
  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));
  const list = screen.getByRole("list", { name: "Homes in this search" });
  expect(within(list).getAllByRole("button")).toHaveLength(3);
  expect(within(list).getByRole("button", { current: true }).textContent).toContain("4217 Berkman Dr");

  await act(async () => fireEvent.click(within(list).getByRole("button", { name: /6604 Shadywood Dr/ })));

  expect(within(quickLook()).getByRole("heading", { level: 3 }).textContent).toBe(
    "6604 Shadywood Dr, Austin, TX 78723",
  );
  expect(within(list).getByRole("button", { current: true }).textContent).toContain("6604 Shadywood Dr");
  expect(homeRequests).toEqual(["4217 Berkman Dr", "6604 Shadywood Dr"]);
  // A compact card shows only the picture, price, beds, baths, square feet and street.
  expect(within(list).getByRole("button", { current: true }).textContent).toBe(
    "$579,0003 bd · 2 ba · 1,740 sq ft6604 Shadywood Dr",
  );
});

test("the arrows step through the Matches and then the Similar Homes, and Home n of N follows", async () => {
  await openedPanel();
  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));
  const heading = () => within(quickLook()).getByRole("heading", { level: 3 }).textContent;
  const previous = screen.getByRole("button", { name: "Previous home" });
  const next = screen.getByRole("button", { name: "Next home" });

  expect([screen.getByText("Home 1 of 3"), previous.getAttribute("aria-disabled")]).toEqual([
    expect.anything(),
    "true",
  ]);
  await act(async () => fireEvent.click(next));
  expect([heading(), screen.getByText("Home 2 of 3").textContent]).toEqual([
    "1907 Cedar Ave, Austin, TX 78723",
    "Home 2 of 3",
  ]);
  await act(async () => fireEvent.click(next));
  expect(heading()).toBe("6604 Shadywood Dr, Austin, TX 78723");
  expect(within(quickLook()).getByText("Similar")).toBeTruthy();
  expect(next.getAttribute("aria-disabled")).toBe("true");
  // Past the last Home, Next does nothing.
  await act(async () => fireEvent.click(next));
  expect(screen.getByText("Home 3 of 3")).toBeTruthy();
  await act(async () => fireEvent.click(previous));
  expect(heading()).toBe("1907 Cedar Ave, Austin, TX 78723");
});

test("Back to results shows the grid again with its Show more pages and scroll, and focus on the card it came from", async () => {
  await openedPanel({}, manyHomes(30, "Copy St"));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  window.scrollTo(0, 400);
  await act(async () => fireEvent.click(openButton("14 Copy St, Austin, TX 78723")));
  // The Quick Look starts at its top.
  expect(window.scrollY).toBe(0);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next home" })));

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Back to results" })));

  expect(screen.queryByRole("article")).toBeNull();
  expect(cardsShown()).toBe(10);
  expect(window.scrollY).toBe(400);
  expect(document.activeElement).toBe(openButton("14 Copy St, Austin, TX 78723"));
});

test("opening a Home puts keyboard focus on its heading, and the arrows keep it where it is", async () => {
  await openedPanel();
  const open = openButton("4217 Berkman Dr, Austin, TX 78723") as HTMLButtonElement;
  // A real button, so the keyboard reaches it in the Tab order and Enter presses it.
  expect([open.tagName, open.tabIndex]).toEqual(["BUTTON", 0]);

  await act(async () => fireEvent.click(open));
  expect(document.activeElement).toBe(within(quickLook()).getByRole("heading", { level: 3 }));
  const next = screen.getByRole("button", { name: "Next home" });
  next.focus();
  await act(async () => fireEvent.click(next));
  expect(document.activeElement).toBe(next);
  await act(async () =>
    fireEvent.click(
      within(screen.getByRole("list", { name: "Homes in this search" })).getByRole("button", { name: /4217/ }),
    ),
  );
  expect(document.activeElement).toBe(within(quickLook()).getByRole("heading", { level: 3 }));
});

test("the Zillow button on a card opens the link without opening the Quick Look, and the Quick Look has its own", async () => {
  const { opened } = await openedPanel();

  await act(async () => fireEvent.click(zillowButton("1907 Cedar Ave, Austin, TX 78723")));
  expect(screen.queryByRole("article")).toBeNull();
  await act(async () => fireEvent.click(openButton("1907 Cedar Ave, Austin, TX 78723")));
  await act(async () => fireEvent.click(zillowButton("1907 Cedar Ave, Austin, TX 78723")));

  expect(opened).toEqual([
    "https://www.zillow.com/homes/1907-Cedar-Ave-Austin-TX-78723_rb/",
    "https://www.zillow.com/homes/1907-Cedar-Ave-Austin-TX-78723_rb/",
  ]);
});

test("an earlier search's carousel has no way to open the Quick Look", async () => {
  const { host, deliver } = fakeHost({ newest: false, details: answered() });
  render(<Widget host={host} />);

  await deliver(searchResult(threeHomes()));

  expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
});

test("the Quick Look shows the card's map until open_home's larger map has loaded, then the larger one", async () => {
  const cardMap = "https://homes.example.dev/map/4217?v=1";
  const largeMap = "https://homes.example.dev/map/4217?v=2&size=quickLook";
  await openedPanel({ details: answered(facts, largeMap) }, [{ ...home("4217 Berkman Dr"), mapUrl: cardMap }]);
  const shown = () => within(quickLook()).getByRole("img", { name: "Map of 4217 Berkman Dr" }) as HTMLImageElement;
  const loading = () => quickLook().querySelector("img.sharper") as HTMLImageElement;

  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  // The larger map loads out of sight, so the picture never sits empty while Geoapify draws it.
  expect([shown().src, loading().src]).toEqual([cardMap, largeMap]);
  await act(async () => fireEvent.load(loading()));
  expect(shown().src).toBe(largeMap);
  expect(within(quickLook()).getAllByRole("img", { name: /^Map of/ })).toHaveLength(1);
});

test("when the larger map fails, the card's map stays, and with no map at all the picture is the street", async () => {
  const cardMap = "https://homes.example.dev/map/4217?v=1";
  const details = async ({ id }: Record<string, unknown>) =>
    answered(facts, id === "4217 Berkman Dr" ? "https://homes.example.dev/map/4217?v=2&size=quickLook" : null)();
  await openedPanel({ details }, [{ ...home("4217 Berkman Dr"), mapUrl: cardMap }, home("1907 Cedar Ave")]);
  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  await act(async () => fireEvent.error(quickLook().querySelector("img.sharper") as HTMLImageElement));
  const map = within(quickLook()).getByRole("img", { name: "Map of 4217 Berkman Dr" }) as HTMLImageElement;
  expect(map.src).toBe(cardMap);
  // A card map that fails too gives way to the street address, as on the card.
  await act(async () => fireEvent.error(map));
  expect(within(quickLook()).queryByRole("img", { name: /^Map of/ })).toBeNull();
  expect(within(quickLook()).getAllByText("4217 Berkman Dr").length).toBeGreaterThan(0);

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next home" })));
  expect(within(quickLook()).queryByRole("img")).toBeNull();
  expect(within(quickLook()).getAllByText("1907 Cedar Ave").length).toBeGreaterThan(0);
});

test("a new search result closes the Quick Look", async () => {
  const { deliver } = await openedPanel();
  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  await deliver(editableResult([home("9 New St")]));

  expect(screen.queryByRole("article")).toBeNull();
  expect(screen.getByText("9 New St, Austin, TX 78723")).toBeTruthy();
});

test("a new search result that closes the Quick Look tells the model no Home is open, and one with none says nothing", async () => {
  const { contexts, deliver } = await openedPanel();
  await deliver(editableResult([home("9 New St")]));
  expect(contexts).toEqual([]);
  await act(async () => fireEvent.click(openButton("9 New St, Austin, TX 78723")));

  await deliver(editableResult([home("10 New St")]));

  expect(contexts.at(-1)).toBe("The person went back to the results in the panel: no Home is open.");
  expect(contexts).toHaveLength(2);
});

test("a Refinement's answer that lands while a Home is open closes the Quick Look", async () => {
  let answer = (_: ToolResult) => {};
  await openedPanel({
    refined: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  });
  fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" }));
  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));
  expect(quickLook()).toBeTruthy();

  await act(async () => answer(editableResult([home("9 New St")], withoutBeds)));

  expect(screen.queryByRole("article")).toBeNull();
  expect(screen.getByText("9 New St, Austin, TX 78723")).toBeTruthy();
});

test("below 720 px wide, the Quick Look shows only the open Home, with Back and the arrows", async () => {
  // happy-dom's own control of the window's size, which matchMedia follows.
  const { happyDOM } = window as unknown as { happyDOM: { setViewport(size: { width: number }): void } };
  happyDOM.setViewport({ width: 600 });
  try {
    await openedPanel();

    await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

    expect(screen.queryByRole("list", { name: "Homes in this search" })).toBeNull();
    for (const name of ["Back to results", "Previous home", "Next home"]) expect(screen.getByRole("button", { name }));
  } finally {
    happyDOM.setViewport({ width: 1024 });
  }
});

test("opening a Home tells the model which Home is open, with its position, address and RentCast id", async () => {
  const { contexts, messages } = await openedPanel();

  await act(async () => fireEvent.click(openButton("1907 Cedar Ave, Austin, TX 78723")));

  expect(contexts).toEqual([
    'The person opened Home 2 of 3 in the panel: 1907 Cedar Ave, Austin, TX 78723 (RentCast id 1907 Cedar Ave). Until they open another or go back to the results, "this home" or "it" means this Home.',
  ]);
  expect(messages).toEqual([]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Back to results" })));
  expect(contexts.at(-1)).toBe("The person went back to the results in the panel: no Home is open.");
});

test("after a panel Refinement, opening a Home keeps the Refinement in the model's context", async () => {
  const { contexts } = await openedPanel({ refined: async () => editableResult(threeHomes(), withoutBeds) });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" })));

  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  expect(contexts).toHaveLength(2);
  const [refinement, opened] = contexts;
  expect(opened).toContain(refinement);
  expect(opened).toContain("The person changed the search in the panel: removed 3+ bd.");
  expect(opened).toContain("The person opened Home 1 of 3 in the panel: 4217 Berkman Dr, Austin, TX 78723");
});

test("a new chat search drops the earlier panel Refinement from what an opened Home tells the model", async () => {
  const { contexts, deliver } = await openedPanel({ refined: async () => editableResult(threeHomes(), withoutBeds) });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove 3+ bd" })));
  await deliver(editableResult(threeHomes()));

  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  expect(contexts.at(-1)).not.toContain("changed the search in the panel");
});

test("when ChatGPT refuses the open Home's context update, nothing is sent to the chat", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const { messages } = await openedPanel({ contextFails: true });

  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  expect(messages).toEqual([]);
  expect(quickLook()).toBeTruthy();
  errors.mockRestore();
});

// Listing photos (ticket #72): zillow_listing's photos, on Zillow's image servers, as its server test pins them down.
const photo = (n: number) => `https://photos.zillowstatic.com/fp/${n}-uncropped_scaled_within_1536_1152.jpg`;
const threePhotos = [photo(1), photo(2), photo(3)];
const cardMap = "https://homes.example.dev/map/4217?v=1";
const withPhotos = async ({ id }: Record<string, unknown>): Promise<ToolResult> => ({
  structuredContent: { photos: id === "4217 Berkman Dr" ? threePhotos : [], description: null },
});
// How long a Home stays open before its photos are asked for (spec #68, Plan Changes).
const DWELL_MS = 500;
// The clock is a boundary, so these tests run it by hand: a Home's photos come only after it has stayed open.
async function photoPanel() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  return openedPanel({ photosFor: withPhotos }, mappedHomes());
}
const stay = () => act(async () => vi.advanceTimersByTimeAsync(DWELL_MS));
async function openAndStay(address: string) {
  await act(async () => fireEvent.click(openButton(address)));
  await stay();
}
const mapOf = (id: string) => `${cardMap}&home=${encodeURIComponent(id)}`;
const mappedHomes = () => threeHomes().map((listed) => ({ ...listed, mapUrl: mapOf(listed.id) }));
const shownPhoto = () => within(quickLook()).getByRole("img", { name: /^Photo \d+ of 3/ }) as HTMLImageElement;
const counter = () => within(quickLook()).getByText(/^\d+ \/ 3$/).textContent;

test("a Home with listing photos opens on a gallery that steps by button and by arrow key, with an n / N counter", async () => {
  await photoPanel();

  await openAndStay("4217 Berkman Dr, Austin, TX 78723");

  expect(shownPhoto().src).toBe(photo(1));
  expect(shownPhoto().alt).toBe("Photo 1 of 3 of 4217 Berkman Dr");
  expect(counter()).toBe("1 / 3");
  // A screen reader hears the counter change as the photo steps.
  expect(within(quickLook()).getByText("1 / 3").getAttribute("aria-live")).toBe("polite");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next photo" })));
  expect([shownPhoto().src, counter()]).toEqual([photo(2), "2 / 3"]);
  const gallery = within(quickLook()).getByRole("region", { name: "Photos of 4217 Berkman Dr" });
  await act(async () => fireEvent.keyDown(gallery, { key: "ArrowRight" }));
  expect(counter()).toBe("3 / 3");
  // Past the last photo comes the first again.
  await act(async () => fireEvent.keyDown(gallery, { key: "ArrowRight" }));
  expect(counter()).toBe("1 / 3");
  await act(async () => fireEvent.keyDown(gallery, { key: "ArrowLeft" }));
  expect(counter()).toBe("3 / 3");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Previous photo" })));
  expect(counter()).toBe("2 / 3");
});

test("the gallery swipes: a drag to the left shows the next photo, to the right the one before, and a tap neither", async () => {
  await photoPanel();
  await openAndStay("4217 Berkman Dr, Austin, TX 78723");
  const gallery = within(quickLook()).getByRole("region", { name: "Photos of 4217 Berkman Dr" });
  const swipe = (from: number, to: number) =>
    act(async () => {
      fireEvent.pointerDown(gallery, { clientX: from, pointerType: "touch" });
      fireEvent.pointerUp(gallery, { clientX: to, pointerType: "touch" });
    });

  await swipe(300, 100);
  expect(counter()).toBe("2 / 3");
  await swipe(100, 300);
  expect(counter()).toBe("1 / 3");
  await swipe(200, 195);
  expect(counter()).toBe("1 / 3");
});

test("the gallery's Map button shows the Home's map, and its Photos button the photo it was on", async () => {
  await photoPanel();
  await openAndStay("4217 Berkman Dr, Austin, TX 78723");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next photo" })));

  const picture = within(quickLook()).getByRole("group", { name: "Picture" });
  await act(async () => fireEvent.click(within(picture).getByRole("button", { name: "Map" })));

  const map = within(quickLook()).getByRole("img", { name: "Map of 4217 Berkman Dr" }) as HTMLImageElement;
  expect(map.src).toBe(mapOf("4217 Berkman Dr"));
  expect(within(quickLook()).queryByRole("img", { name: /^Photo/ })).toBeNull();
  expect(within(picture).getByRole("button", { name: "Map" }).getAttribute("aria-pressed")).toBe("true");
  expect(within(picture).getByRole("button", { name: "Photos" }).getAttribute("aria-pressed")).toBe("false");
  await act(async () => fireEvent.click(within(picture).getByRole("button", { name: "Photos" })));
  expect(counter()).toBe("2 / 3");
});

test("a gallery photo that fails to load shows the Home's map in its place", async () => {
  await photoPanel();
  await openAndStay("4217 Berkman Dr, Austin, TX 78723");

  await act(async () => fireEvent.error(shownPhoto()));

  expect(within(quickLook()).getByRole("img", { name: "Map of 4217 Berkman Dr" })).toBeTruthy();
  expect(counter()).toBe("1 / 3");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next photo" })));
  expect(shownPhoto().src).toBe(photo(2));
});

test("with no photos, the Quick Look shows the map, with no gallery and no error", async () => {
  await photoPanel();

  await openAndStay("1907 Cedar Ave, Austin, TX 78723");

  expect(within(quickLook()).getByRole("img", { name: "Map of 1907 Cedar Ave" })).toBeTruthy();
  expect(within(quickLook()).queryByRole("group", { name: "Picture" })).toBeNull();
  expect(within(quickLook()).queryByRole("img", { name: /^Photo/ })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("once a Home's photos are found, its grid, compact and carousel cards show its first photo, and others keep their map", async () => {
  const { setMode } = await photoPanel();
  await openAndStay("4217 Berkman Dr, Austin, TX 78723");

  const compact = screen.getByRole("list", { name: "Homes in this search" });
  // A compact card's picture is decorative, since its street sits beside it.
  expect([...compact.querySelectorAll("img")].map((img) => img.src)).toEqual([
    photo(1),
    mapOf("1907 Cedar Ave"),
    mapOf("6604 Shadywood Dr"),
  ]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Back to results" })));
  const cards = within(screen.getByRole("list", { name: "Homes" }));
  expect((cards.getByRole("img", { name: "Photo of 4217 Berkman Dr" }) as HTMLImageElement).src).toBe(photo(1));
  expect(cards.getByRole("img", { name: "Map of 1907 Cedar Ave" })).toBeTruthy();
  // The same widget drops back into the chat as an earlier search's carousel, and keeps what it found.
  await setMode("inline");
  const carousel = within(screen.getByRole("list", { name: "Homes" }));
  expect((carousel.getByRole("img", { name: "Photo of 4217 Berkman Dr" }) as HTMLImageElement).src).toBe(photo(1));
});

test("a card photo that fails to load falls back to the map, and the map to the street", async () => {
  await photoPanel();
  await openAndStay("4217 Berkman Dr, Austin, TX 78723");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Back to results" })));
  const card = () => within(screen.getByRole("list", { name: "Homes" }).children[0] as HTMLElement);

  await act(async () => fireEvent.error(card().getByRole("img", { name: "Photo of 4217 Berkman Dr" })));
  const map = card().getByRole("img", { name: "Map of 4217 Berkman Dr" }) as HTMLImageElement;
  expect(map.src).toBe(mapOf("4217 Berkman Dr"));
  await act(async () => fireEvent.error(map));

  expect(card().queryByRole("img")).toBeNull();
  expect(card().getAllByText("4217 Berkman Dr").length).toBeGreaterThan(0);
});

test("a Home's facts come at once, and its photos only once it has stayed open half a second", async () => {
  const { homeRequests, photoRequests } = await photoPanel();

  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));
  expect(homeRequests).toEqual(["4217 Berkman Dr"]);
  expect(photoRequests).toEqual([]);
  // Stepping on before half a second spends no photo request on the Home passed.
  await act(async () => vi.advanceTimersByTimeAsync(DWELL_MS - 100));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next home" })));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next home" })));
  await stay();

  expect(homeRequests).toEqual(["4217 Berkman Dr", "1907 Cedar Ave", "6604 Shadywood Dr"]);
  expect(photoRequests).toEqual(["6604 Shadywood Dr"]);
});

test("a Home whose photos were asked for is never asked again while the widget lives", async () => {
  const { photoRequests } = await photoPanel();
  await openAndStay("4217 Berkman Dr, Austin, TX 78723");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Back to results" })));

  await openAndStay("4217 Berkman Dr, Austin, TX 78723");

  expect(photoRequests).toEqual(["4217 Berkman Dr"]);
  expect(shownPhoto().src).toBe(photo(1));
});

test("stepping to the next Home shows only its own picture, never the one before beside it", async () => {
  const errors = vi.spyOn(console, "error");
  const sharper = (id: string) => `${mapOf(id)}&size=quickLook`;
  const details = async ({ id }: Record<string, unknown>) => answered(facts, sharper(String(id)))();
  await openedPanel({ details }, mappedHomes());
  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));
  await act(async () => fireEvent.load(quickLook().querySelector("img.sharper") as HTMLImageElement));

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next home" })));

  const maps = [...quickLook().querySelectorAll(".tile")].map((tile) => tile.querySelector("img")?.alt);
  expect(maps).toEqual(["Map of 1907 Cedar Ave"]);
  expect(errors.mock.calls.flat().join(" ")).not.toMatch(/same key/);
  errors.mockRestore();
});

// The From Zillow description (ticket #73), as zillow_listing answers it.
const description = "Corner lot with a new roof.";
async function zillowPanel(answer: string | null) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await openedPanel({ photosFor: async () => ({ structuredContent: { photos: [], description: answer } }) });
  await openAndStay("4217 Berkman Dr, Austin, TX 78723");
}

test("once a Home has stayed open, its description from Zillow shows at the bottom, just above the Zillow button", async () => {
  await zillowPanel(description);

  const section = within(quickLook()).getByRole("region", { name: "Description" });
  expect(section.textContent).toBe(`Description${description}`);
  // After RentCast's facts and listing status, and just before the Handoff button.
  const status = within(quickLook()).getByRole("region", { name: "Listing status" });
  const button = within(quickLook()).getByRole("button", { name: /See property on Zillow/ });
  expect(status.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(section.nextElementSibling).toBe(button);
  expect(within(quickLook()).getByText("Listing data from RentCast and Zillow.")).toBeTruthy();
});

test("a Home with Zillow's photos and no description credits Zillow too", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await openedPanel({ photosFor: withPhotos }, mappedHomes());
  await openAndStay("4217 Berkman Dr, Austin, TX 78723");

  expect(within(quickLook()).queryByRole("region", { name: "Description" })).toBeNull();
  expect(within(quickLook()).getByText("Listing data from RentCast and Zillow.")).toBeTruthy();
});

test("with no description from Zillow, no From Zillow section shows, and the data is RentCast's alone", async () => {
  await zillowPanel(null);

  expect(within(quickLook()).queryByRole("region", { name: "Description" })).toBeNull();
  expect(within(quickLook()).getByText("Listing data from RentCast.")).toBeTruthy();
});

// The "Ask ChatGPT about it" questions (ticket #74), each sent as the person's own chat message.
const askGroup = () => within(quickLook()).getByRole("region", { name: "Ask ChatGPT about it" });
const question = (text: string) => within(askGroup()).getByRole("button", { name: text });
const ask = (text: string) => act(async () => fireEvent.click(question(text)));
const questions = ["Can you open this house on Redfin?", "What's the neighborhood like?", "Is this price fair?"];

test.each(questions)(
  "%s goes to the chat as one message with the open Home's address, and the Quick Look stays",
  async (text) => {
    const { messages, toolCalls } = await openedPanel();
    await act(async () => fireEvent.click(openButton("1907 Cedar Ave, Austin, TX 78723")));
    const calls = toolCalls.length;

    await ask(text);

    expect(messages).toEqual([`${text} 1907 Cedar Ave, Austin, TX 78723`]);
    // The person asks: no tool runs, and the Quick Look stays on the same Home.
    expect(toolCalls.length).toBe(calls);
    expect(within(quickLook()).getByRole("heading", { level: 3 }).textContent).toBe("1907 Cedar Ave, Austin, TX 78723");
    expect(screen.queryByRole("alert")).toBeNull();
  },
);

test("the questions sit under the Zillow button, below a label that is not a button, in the keyboard's Tab order", async () => {
  await openedPanel();
  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  const group = askGroup();
  expect(within(group).getByRole("heading", { level: 4 }).textContent).toBe("Ask ChatGPT about it");
  expect(within(group).queryByRole("button", { name: "Ask ChatGPT about it" })).toBeNull();
  const buttons = within(group).getAllByRole("button") as HTMLButtonElement[];
  expect(buttons.map((button) => button.textContent)).toEqual(questions);
  // Native buttons, so Tab reaches each and Enter or Space presses it.
  for (const button of buttons) {
    expect(button.type).toBe("button");
    expect(button.disabled).toBe(false);
    expect(button.tabIndex).toBe(0);
  }
  const handoff = within(quickLook()).getByRole("button", { name: /See property on Zillow/ });
  expect(handoff.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("pressing a question twice before ChatGPT takes the message sends it once", async () => {
  const { messages } = await openedPanel();
  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  await act(async () => {
    fireEvent.click(question("Is this price fair?"));
    fireEvent.click(question("Is this price fair?"));
  });

  expect(messages).toEqual(["Is this price fair? 4217 Berkman Dr, Austin, TX 78723"]);
});

test("when ChatGPT refuses a question, an alert shows beside the questions and nothing resends it", async () => {
  const { messages } = await openedPanel({ refusedMessages: 1 });
  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));

  await ask("What's the neighborhood like?");

  expect(within(askGroup()).getByRole("alert").textContent).toBe("Couldn't send your question. Try again.");
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(messages).toEqual([]);
  // The person's own press sends it, and the alert goes.
  await ask("What's the neighborhood like?");
  expect(messages).toEqual(["What's the neighborhood like? 4217 Berkman Dr, Austin, TX 78723"]);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a refused question's alert stays with its Home: stepping to the next Home clears it", async () => {
  await openedPanel({ refusedMessages: 1 });
  await act(async () => fireEvent.click(openButton("4217 Berkman Dr, Austin, TX 78723")));
  await ask("Is this price fair?");

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next home" })));

  expect(screen.queryByRole("alert")).toBeNull();
});

test("the editor shows the address the server matched, and the model hears the Commute Locations edited by hand", async () => {
  const office = { name: "office", address: "1100 Congress Ave", maxMinutes: 25, priority: "must" };
  const criteria = { ...withoutBeds, commutes: [office] } as typeof withoutBeds;
  const delivered = editableResult([home("4217 Berkman Dr")], criteria);
  const answer = {
    ...delivered,
    _meta: { ...(delivered._meta as object), addresses: { office: "1100 Congress Avenue, Austin" } },
  };
  const { host, refines, contexts, deliver } = fakeHost({ refined: async () => answer });
  render(<Widget host={host} />);
  await deliver(answer);

  fireEvent.click(screen.getByRole("button", { name: "≤ 25 min to office" }));
  expect(screen.getByText("Matched: 1100 Congress Avenue, Austin")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Within, in minutes"), { target: { value: "35" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Apply" })));

  const edited = { criteria: { ...withoutBeds, commutes: [{ ...office, maxMinutes: 35 }] }, uncheckedRequests: [] };
  expect(refines).toMatchObject([edited]);
  expect(contexts[0]).toContain(JSON.stringify(edited.criteria.commutes));
});

test("the editor takes any city typed with its state, and a new city starts with no ZIPs or Commute Locations", async () => {
  const office = { name: "office", address: "1100 Congress Ave", maxMinutes: 25, priority: "must" };
  const criteria = { ...withoutBeds, zips: { codes: ["78704"], priority: "must" }, commutes: [office] } as Criteria;
  const { host, refines, deliver } = fakeHost({ refined: async () => editableResult([home("9 New St")]) });
  render(<Widget host={host} />);
  await deliver(editableResult([home("4217 Berkman Dr")], criteria));

  fireEvent.click(screen.getByRole("button", { name: "Austin, TX" }));
  fireEvent.change(screen.getByLabelText("City"), { target: { value: "Denver" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Apply" })));

  expect(refines).toEqual([]);
  expect(screen.getByText("Enter a US city and its two-letter state, as City, ST.")).toBeTruthy();

  fireEvent.change(screen.getByLabelText("City"), { target: { value: "denver, co" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Apply" })));

  expect(refines.map(({ criteria }) => criteria)).toEqual([{ ...withoutBeds, city: "denver, CO" }]);
});
