// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { fakeChannel, fakeHost, home, mapResult, searchResult } from "../../tests/fake-host.ts";
import type { Dollars, Home } from "../homes/home.ts";
import { MapWidget } from "./map-widget.tsx";
import { Widget } from "./widget.tsx";

afterEach(cleanup);

const SEARCHED = Date.parse("2026-12-27T22:16:05.000Z");

// Homes in two rows of five, about 6 km apart, priced $101K, $102K and so on by their place in the grid, so each has a pin.
const spread = (n: number, from = 1): Home[] =>
  Array.from({ length: n }, (_, index) => ({
    ...home(`${from + index} Copy St`),
    price: { dollars: ((100 + from + index) * 1000) as Dollars, per: "total" },
    location: { lat: 30.2 + (Math.floor(index / 5) % 2) * 0.1, lng: -97.8 + (index % 5) * 0.06 },
  }));

/** The map widget alone, holding show_results_map's result for these Homes. */
async function shownMap(homes: Home[], channel = fakeChannel()) {
  const fake = fakeHost();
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
