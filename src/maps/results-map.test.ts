import { expect, test } from "vitest";
import type { Dollars, HomeId } from "../homes/home.ts";
import { fitView, type PinnedHome, placePins, resultsMaps, shortPrice } from "./results-map.ts";

function pinned(id: string, lat: number, lng: number, similar = false): PinnedHome {
  const price = { dollars: 395_000 as Dollars, per: "total" as const };
  return { id: id as HomeId, price, similar, location: { lat, lng } };
}

test("one Home sits at the center of a street-level map", () => {
  const homes = [pinned("a", 30.3, -97.7)];

  const view = fitView(homes);

  expect(view).toEqual({ lat: 30.3, lng: -97.7, zoom: 15 });
  expect(placePins(homes, view, 700)).toEqual([{ x: 350, y: 210, label: "$395K", homes }]);
});

test("the map is fitted to its Homes, with room for their labels at every edge", () => {
  // 0.1° apart fills the 500px between the 100px margins at zoom 11.77, rounded down: 512px of world at zoom 0, doubling each level.
  const homes = [pinned("west", 30.3, -97.8), pinned("east", 30.3, -97.7)];

  const view = fitView(homes);
  const [west, east] = placePins(homes, view, 700);

  expect(view).toEqual({ lat: 30.3, lng: -97.75, zoom: 11.77 });
  expect(west?.x).toBeCloseTo(100, -1);
  expect(east?.x).toBeCloseTo(600, -1);
});

test("in a phone-width chat, the outermost labels still fit on the map", () => {
  const rent = { dollars: 2_400 as Dollars, per: "month" as const };
  // One pair sets the area by its width, the other by its height.
  const pairs = [
    [pinned("west", 30.3, -97.9), pinned("east", 30.3, -97.6)],
    [pinned("north", 30.4, -97.7), pinned("south", 30.2, -97.7)],
  ].map((pair) => pair.map((one) => ({ ...one, price: rent })));

  const pins = pairs.flatMap((pair) => placePins(pair, fitView(pair), 320));

  expect(pins.map(({ label }) => label)).toEqual(Array(4).fill("$2,400/mo"));
  for (const { x, y } of pins) {
    // The label is about 86px wide and centered on its point, and stands 35px above it.
    expect(x).toBeGreaterThanOrEqual(43);
    expect(x).toBeLessThanOrEqual(320 - 43);
    expect(y).toBeGreaterThanOrEqual(35);
  }
});

test("a pin lands where Web Mercator puts it, whatever width the map is drawn at", () => {
  // At zoom 0 the world is 512px wide, so 90° of longitude is 128px; 66.51326° north is a quarter of the way up it.
  const homes = [pinned("a", 66.51326, 90)];
  const view = { lat: 0, lng: 0, zoom: 0 };

  const [wide] = placePins(homes, view, 700);
  const [narrow] = placePins(homes, view, 350);

  expect([wide?.x, wide?.y].map((at) => Math.round(at ?? 0))).toEqual([350 + 128, 210 - 128]);
  expect([narrow?.x, narrow?.y].map((at) => Math.round(at ?? 0))).toEqual([175 + 64, 105 - 64]);
});

test("ten Homes across the city keep every pin on the map, and no two labels touch", () => {
  const homes = Array.from({ length: 10 }, (_, index) =>
    pinned(String(index), 30.15 + ((index * 7) % 10) * 0.03, -97.9 + index * 0.03),
  );

  const pins = placePins(homes, fitView(homes), 700);

  expect(pins.flatMap((pin) => pin.homes)).toHaveLength(10);
  for (const { x, y } of pins) {
    expect(x).toBeGreaterThanOrEqual(99);
    expect(x).toBeLessThanOrEqual(601);
    expect(y).toBeGreaterThanOrEqual(79);
    expect(y).toBeLessThanOrEqual(341);
  }
  // A "$395K" label is over 50px wide and 28px high.
  for (const [index, a] of pins.entries())
    for (const b of pins.slice(index + 1)) expect(Math.abs(a.x - b.x) >= 50 || Math.abs(a.y - b.y) >= 28).toBe(true);
});

test("ten Homes on one street, and several at one spot, each share one pin in the grid's order", () => {
  // 0.0001° is about 5px at the closest zoom.
  const street = Array.from({ length: 10 }, (_, index) => pinned(String(index), 30.3, -97.7 + index * 0.0001));
  const spot = ["a", "b", "c"].map((id) => pinned(id, 30.3, -97.7));

  const [streetPin, ...more] = placePins(street, fitView(street), 700);
  const spotPins = placePins(spot, fitView(spot), 700);

  expect(more).toEqual([]);
  expect(streetPin?.label).toBe("10 homes");
  expect(streetPin?.homes.map(({ id }) => id)).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);
  expect(spotPins).toEqual([{ x: 350, y: 210, label: "3 homes", homes: spot }]);
});

test("Homes with a pin each on a wide map share one where the chat is narrow", () => {
  // The first two are 540 / 5 = 108px apart at 700px wide, and 46px at 300px.
  const homes = [pinned("a", 30.3, -97.8), pinned("b", 30.3, -97.78), pinned("c", 30.3, -97.7)];
  const view = fitView(homes);

  expect(placePins(homes, view, 700).map(({ label }) => label)).toEqual(["$395K", "$395K", "$395K"]);
  expect(placePins(homes, view, 300).map(({ label }) => label)).toEqual(["2 homes", "$395K"]);
});

test.each([
  [395_000, "total", "$395K"],
  [578_900, "total", "$579K"],
  [1_250_000, "total", "$1.25M"],
  [999_900, "total", "$1M"],
  [2_400, "month", "$2,400/mo"],
] as const)("a pin shortens %i per %s to %s", (dollars, per, label) => {
  expect(shortPrice({ dollars: dollars as Dollars, per })).toBe(label);
});

test("the grid's pages are one map each, saying which of its Homes they pin", () => {
  const homes = Array.from({ length: 23 }, (_, index) => pinned(String(index), 30.3, -97.7));

  const maps = resultsMaps(homes, ({ zoom }) => `/picture?zoom=${zoom}`);

  expect(maps.map(({ first, total, homes: pins }) => [first, total, pins.length])).toEqual([
    [1, 23, 10],
    [11, 23, 10],
    [21, 23, 3],
  ]);
  expect(maps[1]?.homes[0]?.id).toBe("10");
  expect(maps[1]?.pictureUrl).toBe("/picture?zoom=15");
  expect(resultsMaps([], () => null)).toEqual([]);
});
