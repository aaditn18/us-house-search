// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { fakeChannel, fakeHost, home, mapResult, searchResult } from "../../tests/fake-host.ts";
import { type Criteria, chipsFor } from "../homes/criteria.ts";
import type { Dollars, Home } from "../homes/home.ts";
import { type ResultsMap, resultsMaps } from "../maps/results-map.ts";
import { MapWidget } from "./map-widget.tsx";
import { Widget } from "./widget.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const SEARCHED = Date.parse("2026-12-27T22:16:05.000Z");

// Homes in two rows of five, about 6 km apart, priced $101K, $102K and so on by their place in the grid, so each has a pin.
const spread = (n: number, from = 1): Home[] =>
  Array.from({ length: n }, (_, index) => ({
    ...home(`${from + index} Copy St`),
    price: { dollars: ((100 + from + index) * 1000) as Dollars, per: "total" },
    location: { lat: 30.2 + (Math.floor(index / 5) % 2) * 0.1, lng: -97.8 + (index % 5) * 0.06 },
  }));

/** The map widget alone, holding show_results_map's result for these Homes. */
async function shownMap(homes: Home[], channel = fakeChannel(), options: Parameters<typeof fakeHost>[0] = {}) {
  const fake = fakeHost(options);
  const view = render(<MapWidget host={fake.host} channel={channel.join()} />);
  await fake.deliver(mapResult(homes, SEARCHED));
  return { ...fake, channel, map: within(view.container), container: view.container };
}

/** The Results Panel and the map of one search, side by side as ChatGPT shows them, joined by the channel. */
async function panelAndMap(homes: Home[], options: Parameters<typeof fakeHost>[0] = {}) {
  const channel = fakeChannel();
  const panelHost = fakeHost(options);
  const panel = render(<Widget host={panelHost.host} channel={channel.join()} />);
  await panelHost.deliver(searchResult(homes, undefined, SEARCHED));
  const { map, container } = await shownMap(homes, channel);
  return { channel, panelHost, panel: within(panel.container), map, container };
}

const prices = (container: HTMLElement) =>
  [...container.querySelectorAll(".map-pin")].map((pin) => pin.textContent?.match(/\$[\d,.]+[KM]?/)?.[0]).sort();

test("the Results Map pins each Home with its short price and says which Homes it shows", async () => {
  const { map, container } = await shownMap(spread(3));

  expect(map.getByRole("region", { name: "Results map" })).toBeTruthy();
  expect(prices(container)).toEqual(["$101K", "$102K", "$103K"]);
  expect(map.getByText("Homes 1–3 of 3")).toBeTruthy();
});

test("with nothing to map, the chat gets one line and no pins", async () => {
  const { map, container } = await shownMap([]);

  expect(container.textContent).toBe("No homes to map for the search in the panel.");
  expect(map.queryByRole("region", { name: "Results map" })).toBeNull();
});

test("the map never asks for the side panel, so the Results Panel keeps it", async () => {
  const { requested } = await shownMap(spread(3));

  expect(requested).toEqual([]);
});

test("Show more replaces the map's pins with the 10 Homes just loaded, and the line above says which", async () => {
  const { panel, map, container } = await panelAndMap(spread(23));
  expect(map.getByText("Homes 1–10 of 23")).toBeTruthy();

  await act(async () => fireEvent.click(panel.getByRole("button", { name: "Show more" })));

  expect(map.getByText("Homes 11–20 of 23")).toBeTruthy();
  expect(prices(container)).toEqual(spread(10, 11).map((_, index) => `$${111 + index}K`));

  await act(async () => fireEvent.click(panel.getByRole("button", { name: "Show more" })));

  expect(map.getByText("Homes 21–23 of 23")).toBeTruthy();
  expect(prices(container)).toEqual(["$121K", "$122K", "$123K"]);
});

test("a map that opens after Show more catches up with the panel", async () => {
  const { channel, panel } = await panelAndMap(spread(23));
  await act(async () => fireEvent.click(panel.getByRole("button", { name: "Show more" })));

  const late = await shownMap(spread(23), channel);

  expect(late.map.getByText("Homes 11–20 of 23")).toBeTruthy();
});

test("an earlier search's map ignores a newer search's panel", async () => {
  const channel = fakeChannel();
  const earlier = await shownMap(spread(5), channel);
  const newer = fakeHost();
  const panel = render(<Widget host={newer.host} channel={channel.join()} />);
  await newer.deliver(searchResult(spread(23), undefined, SEARCHED + 60_000));

  await act(async () => fireEvent.click(within(panel.container).getByRole("button", { name: "Show more" })));

  expect(earlier.map.getByText("Homes 1–5 of 5")).toBeTruthy();
});

test.each([
  ["not a message", "refresh"],
  ["a map with a price that is no number", { kind: "show", searchedAt: SEARCHED, map: { homes: [{ price: "x" }] } }],
  ["a message of an unknown kind", { kind: "clear", searchedAt: SEARCHED }],
])("the map ignores %s on the channel", async (_, message) => {
  const { channel, map } = await shownMap(spread(3));

  await act(async () => channel.post(message));

  expect(map.getByText("Homes 1–3 of 3")).toBeTruthy();
});

const streets = (container: HTMLElement) => container.querySelector<HTMLImageElement>(".map-area img");

test("the pins show before the street picture arrives, and stay with a line saying so when it can't load", async () => {
  const { map, container } = await shownMap(spread(3));
  const picture = streets(container);
  expect(picture?.src).toMatch(/^https:\/\/homes\.example\.dev\/results-map\?/);
  expect(prices(container)).toHaveLength(3);
  expect(map.queryByText("Street map unavailable")).toBeNull();

  await act(async () => fireEvent.error(picture as HTMLImageElement));

  expect(streets(container)).toBeNull();
  expect(prices(container)).toHaveLength(3);
  expect(map.getByText("Street map unavailable")).toBeTruthy();
});

test("where maps are off, the pins show with the line saying the street map is unavailable", async () => {
  const fake = fakeHost();
  const view = render(<MapWidget host={fake.host} channel={fakeChannel().join()} />);
  const { structuredContent, _meta } = mapResult(spread(2), SEARCHED);
  const { map } = _meta as { map: object };

  await fake.deliver({ structuredContent, _meta: { searchedAt: SEARCHED, map: { ...map, pictureUrl: null } } });

  expect(prices(view.container)).toHaveLength(2);
  expect(within(view.container).getByText("Street map unavailable")).toBeTruthy();
});

test("a failed picture is forgotten once Show more brings another area's", async () => {
  const { panel, map, container } = await panelAndMap([...spread(10), home("9 Far St")]);
  await act(async () => fireEvent.error(streets(container) as HTMLImageElement));

  await act(async () => fireEvent.click(panel.getByRole("button", { name: "Show more" })));

  expect(streets(container)).toBeTruthy();
  expect(map.queryByText("Street map unavailable")).toBeNull();
});

test("a Match's pin is green, a Similar Home's orange, each named to screen readers, and a key sits under the map", async () => {
  const [match, similar] = spread(2);
  const { map, container } = await shownMap([match as Home, { ...(similar as Home), similar: true }]);

  const pins = [...container.querySelectorAll(".map-pin")].map((pin) => [pin.className, pin.textContent]);
  expect(pins.sort()).toEqual([
    ["map-pin match", "$101K, Good match"],
    ["map-pin similar", "$102K, Similar"],
  ]);
  const key = map.getByRole("list", { name: "Key" });
  expect(within(key).getByText("Good match").className).toBe("tag match");
  expect(within(key).getByText("Similar").className).toBe("tag similar");
  // A single Home's pin does nothing: only groups open.
  expect(map.queryByRole("button")).toBeNull();
});

/** Three Homes at one spot, the last one Similar, and one alone. */
const crowded = (): Home[] => {
  const [a, b, c, d] = spread(4) as [Home, Home, Home, Home];
  return [a, d, { ...b, location: a.location }, { ...c, location: a.location, similar: true }];
};

test("Homes too close to read apart share a pin that lists each one's full price, colored by kind", async () => {
  const { map } = await shownMap(crowded());
  const group = map.getByRole("button", { name: "3 homes, 2 good matches, 1 similar" });
  // At least one Match makes the whole group green.
  expect(group.closest(".map-pin")?.className).toBe("map-pin match");
  expect(group.getAttribute("aria-expanded")).toBe("false");

  fireEvent.click(group);

  expect(group.getAttribute("aria-expanded")).toBe("true");
  const list = map.getByRole("list", { name: "3 homes" });
  const rows = within(list).getAllByRole("listitem");
  expect(rows.map((row) => [row.className, row.textContent])).toEqual([
    ["match", "$101,000, Good match"],
    ["match", "$102,000, Good match"],
    ["similar", "$103,000, Similar"],
  ]);
});

test("a group with no Match is orange", async () => {
  const { map } = await shownMap(crowded().map((one) => ({ ...one, similar: true })));

  const group = map.getByRole("button", { name: "3 homes, 3 similar" });

  expect(group.closest(".map-pin")?.className).toBe("map-pin similar");
});

test.each([
  ["Escape", () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })],
  ["a press elsewhere", () => fireEvent.pointerDown(document.body)],
  ["a press outside the widget, in the chat", () => fireEvent.blur(window)],
  ["a second press on the group", () => fireEvent.click(document.activeElement as Element)],
])("%s closes a group's list", async (_, close) => {
  const { map } = await shownMap(crowded());
  const group = map.getByRole("button", { name: /^3 homes/ });
  group.focus();
  fireEvent.click(group);
  // A press inside the list, such as to scroll it, keeps it open.
  fireEvent.pointerDown(map.getByText(/\$101,000/));
  expect(map.getByRole("list", { name: "3 homes" })).toBeTruthy();

  close();

  expect(map.queryByRole("list", { name: "3 homes" })).toBeNull();
  expect(document.activeElement).toBe(group);
});

test("new pins from the panel close an open group's list", async () => {
  const { panel, map } = await panelAndMap([...crowded(), ...spread(10, 5)]);
  fireEvent.click(map.getAllByRole("button", { name: /^\d homes/ })[0] as HTMLElement);
  expect(map.getByRole("list", { name: /^\d homes$/ })).toBeTruthy();

  await act(async () => fireEvent.click(panel.getByRole("button", { name: "Show more" })));

  expect(map.queryByRole("list", { name: /^\d homes$/ })).toBeNull();
});

const criteria: Criteria = { city: "Austin, TX", status: "forSale", beds: { min: 3, priority: "must" } };
const anyBeds: Criteria = { city: "Austin, TX", status: "forSale" };

/** A search or Refinement answer with Chips the panel can remove. */
function editable(homes: Home[], of: Criteria, searchedAt = SEARCHED) {
  const { structuredContent, _meta } = searchResult(homes, undefined, searchedAt);
  const parts = { criteria: of, uncheckedRequests: [], chips: chipsFor(of, []) };
  return { structuredContent: { ...(structuredContent as object), ...parts }, _meta };
}

test("a Refinement in the panel moves the map to its Homes; with none it says so, and the map returns with the next", async () => {
  const answers = [spread(4, 40), [], spread(12, 60)];
  const channel = fakeChannel();
  // As the server does, each answer carries a time of its own.
  const refined = async () => editable(answers.shift() ?? [], criteria, SEARCHED + 90_000);
  const panelHost = fakeHost({ refined });
  const panel = within(render(<Widget host={panelHost.host} channel={channel.join()} />).container);
  await panelHost.deliver(editable(spread(23), criteria));
  const { map, container } = await shownMap(spread(23), channel);
  await act(async () => fireEvent.click(panel.getByRole("button", { name: "Show more" })));
  const removeBeds = () => act(async () => fireEvent.click(panel.getByRole("button", { name: "Remove 3+ bd" })));

  await removeBeds();
  expect(map.getByText("Homes 1–4 of 4")).toBeTruthy();
  expect(prices(container)).toEqual(["$140K", "$141K", "$142K", "$143K"]);

  await removeBeds();
  expect(container.textContent).toBe("No homes to map for the search in the panel.");

  await removeBeds();
  expect(map.getByText("Homes 1–10 of 12")).toBeTruthy();
  // The server ties each Refinement to the search it refined.
  expect(panelHost.refines.map(({ searchedAt }) => searchedAt)).toEqual([SEARCHED, SEARCHED, SEARCHED]);
});

test("after a reload, the panel opens on the refined search at its first 10 Homes, and the map matches it", async () => {
  const refinement = { criteria: anyBeds, uncheckedRequests: [] };
  const refinedHomes = spread(14, 60);
  const remembered = { refinement, map: (mapResult(refinedHomes)._meta as { map: ResultsMap }).map };
  const channel = fakeChannel();
  const { host, refines, contexts, messages, deliver } = fakeHost({
    remembered,
    refined: async () => editable(refinedHomes, anyBeds, SEARCHED + 90_000),
  });
  const panel = within(render(<Widget host={host} channel={channel.join()} />).container);

  // ChatGPT hands both restarted widgets their original answers.
  const { map } = await shownMap(spread(23), channel, { remembered });
  expect(map.getByText("Homes 1–10 of 14")).toBeTruthy();
  await deliver(editable(spread(23), criteria));

  expect(refines).toEqual([{ ...refinement, searchedAt: SEARCHED }]);
  expect(within(panel.getByRole("list", { name: "Homes" })).getAllByRole("listitem")).toHaveLength(10);
  expect(panel.getAllByText(/^60 Copy St/).length).toBeGreaterThan(0);
  expect(panel.queryByRole("button", { name: "Remove 3+ bd" })).toBeNull();
  expect(map.getByText("Homes 1–10 of 14")).toBeTruthy();
  // ChatGPT heard of the Refinement when it was made.
  expect([contexts, messages]).toEqual([[], []]);
});

test("a reloaded panel never flashes the search from before its Refinement", async () => {
  let answer = (_: ReturnType<typeof editable>) => {};
  const { host, deliver, setMode } = fakeHost({
    remembered: { refinement: { criteria: anyBeds, uncheckedRequests: [] } },
    refined: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  });
  const { container } = render(<Widget host={host} />);
  // ChatGPT may restart the widget right in the side panel.
  await setMode("fullscreen");

  await deliver(editable(spread(3), criteria));
  expect(container.textContent).toBe("Opening results…");

  await act(async () => answer(editable(spread(2, 60), anyBeds)));
  expect(within(container).getAllByText(/^60 Copy St/).length).toBeGreaterThan(0);
});

test("when a reloaded panel can't get its Refinement back, it shows the original search and the map follows it", async () => {
  const refinement = { criteria: anyBeds, uncheckedRequests: [] };
  const remembered = { refinement, map: (mapResult(spread(14, 60))._meta as { map: ResultsMap }).map };
  const channel = fakeChannel();
  const { host, deliver } = fakeHost({ remembered, refined: async () => ({ isError: true }) });
  const panel = within(render(<Widget host={host} channel={channel.join()} />).container);
  const { map } = await shownMap(spread(23), channel, { remembered });

  await deliver(editable(spread(23), criteria));

  expect(panel.getByRole("button", { name: "Remove 3+ bd" })).toBeTruthy();
  expect(map.getByText("Homes 1–10 of 23")).toBeTruthy();
});

test("after a reload, an earlier search's map keeps its own Homes", async () => {
  const { map } = await shownMap(spread(5), fakeChannel(), { newest: false });

  expect(map.getByText("Homes 1–5 of 5")).toBeTruthy();
});

test("what the panel says wins over a slower answer from the server", async () => {
  const channel = fakeChannel();
  const remembered = { map: (mapResult(spread(23))._meta as { map: ResultsMap }).map };
  const { map, answerNewest } = await shownMap(spread(23), channel, { remembered, holdNewest: true });
  const secondPage = resultsMaps(spread(23), () => null)[1] as ResultsMap;
  await act(async () => channel.post({ kind: "show", searchedAt: SEARCHED, map: secondPage }));

  await answerNewest();

  expect(map.getByText("Homes 11–20 of 23")).toBeTruthy();
});

test("after a reload, opening a Home still tells ChatGPT about the Refinement in the panel", async () => {
  const { host, contexts, deliver } = fakeHost({
    remembered: { refinement: { criteria: anyBeds, uncheckedRequests: [] } },
    refined: async () => editable(spread(2, 60), anyBeds),
  });
  const panel = within(render(<Widget host={host} />).container);
  await deliver(editable(spread(3), criteria));

  await act(async () => fireEvent.click(panel.getByRole("button", { name: /^Open 60 Copy St/ })));

  expect(contexts).toHaveLength(1);
  expect(contexts[0]).toContain(JSON.stringify({ criteria: anyBeds, uncheckedRequests: [] }));
  expect(contexts[0]).toContain("The person opened Home 1 of 2");
});

test("a Refinement whose listings can't be loaded clears the map too", async () => {
  const channel = fakeChannel();
  const { structuredContent, _meta } = editable([], criteria);
  // As the server answers without a Snapshot: no Homes, and no map pages.
  const { mapPages: _, ...unmapped } = _meta as Record<string, unknown>;
  const panelHost = fakeHost({ refined: async () => ({ structuredContent, _meta: unmapped }) });
  const panel = within(render(<Widget host={panelHost.host} channel={channel.join()} />).container);
  await panelHost.deliver(editable(spread(5), criteria));
  const { container } = await shownMap(spread(5), channel);

  await act(async () => fireEvent.click(panel.getByRole("button", { name: "Remove 3+ bd" })));

  expect(container.textContent).toBe("No homes to map for the search in the panel.");
});

test("after 'Show more' and a reload, the grid and the map are both back at the first 10 Homes", async () => {
  const before = await panelAndMap(spread(23));
  await act(async () => fireEvent.click(before.panel.getByRole("button", { name: "Show more" })));
  expect(before.map.getByText("Homes 11–20 of 23")).toBeTruthy();
  cleanup();

  const remembered = { refinement: null, map: (mapResult(spread(23))._meta as { map: ResultsMap }).map };
  const { panel, map } = await panelAndMap(spread(23), { remembered });

  expect(within(panel.getByRole("list", { name: "Homes" })).getAllByRole("listitem")).toHaveLength(10);
  expect(map.getByText("Homes 1–10 of 23")).toBeTruthy();
});

/** A reloaded panel that gave up waiting for its slow Refinement, so it shows the original search; `answer` ends the wait. */
async function slowRestore(options: Parameters<typeof fakeHost>[0] = {}) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let release = () => {};
  const fake = fakeHost({
    remembered: { refinement: { criteria: anyBeds, uncheckedRequests: [] } },
    refined: () =>
      new Promise((resolve) => {
        release = () => resolve(editable(spread(2, 60), anyBeds));
      }),
    ...options,
  });
  const { container } = render(<Widget host={fake.host} />);
  await fake.setMode("fullscreen");
  await fake.deliver(editable(spread(3), criteria));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5_000);
  });
  return { ...fake, panel: within(container), answer: () => act(async () => release()) };
}

test("while a slow Refinement is still coming back after a reload, no other can start, so neither lands over the other", async () => {
  const { panel, refines, answer } = await slowRestore();
  const removeBeds = panel.getByRole("button", { name: "Remove 3+ bd" });

  await act(async () => fireEvent.click(removeBeds));

  expect(removeBeds.getAttribute("aria-disabled")).toBe("true");
  expect(refines).toHaveLength(1);
  await answer();
  expect(panel.getAllByText(/^60 Copy St/).length).toBeGreaterThan(0);
  expect(panel.getByRole("list", { name: "Homes" }).getAttribute("aria-busy")).not.toBe("true");
});

test("when a slow Refinement comes back over an open Home, ChatGPT is told that no Home is open", async () => {
  const { panel, contexts, answer } = await slowRestore();
  await act(async () => fireEvent.click(panel.getByRole("button", { name: /^Open 1 Copy St/ })));
  expect(contexts.at(-1)).toContain("The person opened Home 1 of 3");

  await answer();

  expect(contexts).toHaveLength(2);
  expect(contexts.at(-1)).toContain(JSON.stringify({ criteria: anyBeds, uncheckedRequests: [] }));
  expect(contexts.at(-1)).not.toContain("The person opened Home");
});

test("a Refinement the person makes before the server answers wins over the remembered one", async () => {
  const { panel, refines, answer, answerNewest } = await slowRestore({ holdNewest: true });
  await act(async () => fireEvent.click(panel.getByRole("button", { name: "Remove 3+ bd" })));

  await answerNewest();
  await answer();

  expect(refines).toHaveLength(1);
  expect(panel.queryByRole("button", { name: "Remove 3+ bd" })).toBeNull();
});

test("an old Refinement that comes back after a new search leaves the new search alone", async () => {
  const waiting: ((result: ReturnType<typeof editable>) => void)[] = [];
  const { panel, deliver, contexts } = await slowRestore({
    refined: () => new Promise((resolve) => waiting.push(resolve)),
  });
  await deliver(editable(spread(4, 80), criteria, SEARCHED + 60_000));

  // The first search's Refinement answers; the second search is still waiting for its own.
  await act(async () => waiting[0]?.(editable(spread(2, 60), anyBeds)));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5_000);
  });

  expect(panel.getByRole("button", { name: "Remove 3+ bd" }).getAttribute("aria-disabled")).toBe("true");
  await act(async () => fireEvent.click(panel.getByRole("button", { name: /^Open 80 Copy St/ })));
  expect(contexts.at(-1)).toContain("The person opened Home 1 of 4");
  expect(contexts.at(-1)).not.toContain(JSON.stringify(anyBeds));
});
