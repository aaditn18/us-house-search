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
