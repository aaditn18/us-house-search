import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { austinArea } from "../../tests/city-fixtures.ts";
import { austinGyms, austinLists, austinRoadMiles, fakePlaceProviders } from "../../tests/places-fixtures.ts";
import { emptyCacheDir } from "../../tests/rentcast-fixtures.ts";
import { type Home, type HomeId, placeKinds } from "../homes/home.ts";
import { createMaps } from "../maps/geoapify-maps.ts";
import { createEverydayPlaces } from "./everyday-places.ts";

const austin = austinArea;
const at = (id: string, lng: number, lat: number): Home => ({
  id: id as HomeId,
  status: "forSale",
  propertyType: "singleFamily",
  listedDate: null,
  price: { dollars: 500000 as Home["price"]["dollars"], per: "total" },
  beds: 3,
  baths: 2,
  squareFeet: null,
  address: { line: `${id} Secret St`, city: "Austin", state: "TX", zip: "78704" },
  location: { lat, lng },
  photoUrl: null,
  mapUrl: null,
  detailsUrl: "https://www.zillow.com/homes/test_rb/",
  matchReasons: [],
  similar: false,
});
// Gold's Gym is 0.6 miles north of Life Time in the recorded list; this Home stands between them, nearer Life Time.
const home = at("between", -97.8393, 30.2175);
const GOLDS = 30.223802;
const LIFE_TIME = 30.2152623;

type Providers = ReturnType<typeof fakePlaceProviders>;
async function placesWith(
  providers: Providers,
  options: { cacheDir?: string; now?: () => Date; openRouteServiceKey?: string | undefined; geoapifyKey?: string } = {},
) {
  const logged: Record<string, unknown>[] = [];
  const cacheDir = options.cacheDir ?? (await emptyCacheDir());
  const places = createEverydayPlaces({
    geoapifyKey: "geo-key",
    openRouteServiceKey: "ors-key",
    now: () => new Date("2026-12-27T12:00:00.000Z"),
    ...options,
    cacheDir,
    log: (entry) => logged.push(entry),
    fetch: providers.fetch,
    pauseMs: 0,
  });
  return { places, cacheDir, logged };
}

test("a Home's closest gym is the closest by road, not in a straight line, with its name", async () => {
  const providers = fakePlaceProviders({
    miles: ({ to: [, lat] }) => (lat === GOLDS ? 0.8349 : lat === LIFE_TIME ? 2.6 : 9),
  });
  const { places } = await placesWith(providers);

  await places.prepare(austin, [home]);
  const found = await places.closest(austin, [home], ["gym"]);

  expect(found.cantCheck).toEqual({});
  expect(found.homes[0]?.nearby).toEqual({ gym: { miles: 0.83, name: "Gold's Gym" } });
});

test("the road-miles request holds coordinates only: never an address, a Home's id or a place's name", async () => {
  const providers = fakePlaceProviders();
  const { places } = await placesWith(providers);

  await places.prepare(austin, [home]);

  expect(providers.matrixRequests).toHaveLength(1);
  const { headers, body } = providers.matrixRequests[0] as Providers["matrixRequests"][number];
  expect(headers.get("Authorization")).toBe("ors-key");
  expect(Object.keys(body).sort()).toEqual(["destinations", "locations", "metrics", "sources", "units"]);
  expect(body).toMatchObject({ sources: ["0"], destinations: ["1", "2", "3"], metrics: ["distance"], units: "mi" });
  expect(body.locations[0]).toEqual([-97.8393, 30.2175]);
});

test("a search never waits: the first says loading, works it out in the background, and a later one has it", async () => {
  const providers = fakePlaceProviders({ miles: () => 0.5 });
  const { places } = await placesWith(providers);

  const first = await places.closest(austin, [home], ["gym"]);
  expect(first).toMatchObject({ cantCheck: { "nearby:gym": "loading" }, homes: [{ nearby: {} }] });

  // Joins the background work the search started, and finds nothing left to do.
  await places.prepare(austin, [home]);
  const later = await places.closest(austin, [home], ["gym"]);
  expect(later.homes[0]?.nearby?.gym?.miles).toBe(0.5);
  expect(providers.matrixRequests).toHaveLength(1);
});

test("a Home no road joins to any gym is unknown, while the others are checked", async () => {
  const island = at("island", -97.7, 30.4);
  const { places } = await placesWith(fakePlaceProviders({ miles: ({ from: [lng] }) => (lng === -97.7 ? null : 1) }));

  await places.prepare(austin, [home, island]);
  const found = await places.closest(austin, [home, island], ["gym"]);

  expect(found.cantCheck).toEqual({});
  expect(found.homes.map(({ nearby }) => nearby?.gym?.miles ?? null)).toEqual([1, null]);
});

test("each list of places is asked for within the looked-up city's bounds, padded by 0.1 degrees", async () => {
  const providers = fakePlaceProviders();
  const { places } = await placesWith(providers);

  await places.prepare(austin, [home]);

  // Austin's bbox in the recorded city lookup is -97.9367663, 30.0985133 to -97.5605288, 30.5166255.
  expect(new Set(providers.listRequests.map((url) => url.searchParams.get("filter")))).toEqual(
    new Set(["rect:-98.0367663,29.9985133,-97.4605288,30.6166255"]),
  );
});

test("a restart sends no request, and new Homes are the only ones measured", async () => {
  const providers = fakePlaceProviders();
  const { places, cacheDir } = await placesWith(providers);
  await places.prepare(austin, [home]);
  expect(providers.listRequests).toHaveLength(4);

  const restarted = (await placesWith(providers, { cacheDir })).places;
  await restarted.prepare(austin, [home]);
  expect((await restarted.closest(austin, [home], ["gym"])).homes[0]?.nearby?.gym?.miles).toBe(1);
  expect(providers.matrixRequests).toHaveLength(1);

  await restarted.prepare(austin, [home, at("new", -97.75, 30.3)]);
  expect(providers.listRequests).toHaveLength(4);
  expect(providers.matrixRequests).toHaveLength(2);
  expect(providers.matrixRequests[1]?.body.locations[0]).toEqual([-97.75, 30.3]);
  expect(providers.matrixRequests[1]?.body.sources).toEqual(["0"]);
});

test("a list is fetched again once it is 90 days old, and its Homes are measured against the new one", async () => {
  const gymCategories = "sport.fitness.gym,sport.fitness.fitness_centre";
  const lists = { [gymCategories]: austinGyms.features };
  const providers = fakePlaceProviders({ lists, miles: ({ to: [, lat] }) => (lat === 30.2176 ? 0.1 : 1) });
  let today = new Date("2026-12-27T12:00:00.000Z");
  const { places } = await placesWith(providers, { now: () => today });
  await places.prepare(austin, [home]);

  today = new Date("2027-03-26T12:00:00.000Z");
  await places.prepare(austin, [home]);
  expect(providers.listRequests).toHaveLength(4);

  today = new Date("2027-03-27T12:00:00.000Z");
  const opened = { properties: { name: "New Gym", lon: -97.8393, lat: 30.2176, categories: [] } };
  lists[gymCategories] = [...austinGyms.features, opened];
  await places.prepare(austin, [home]);
  expect(providers.listRequests).toHaveLength(8);
  expect(providers.matrixRequests).toHaveLength(2);
  const found = await places.closest(austin, [home], ["gym"]);
  expect(found.homes[0]?.nearby?.gym).toEqual({ miles: 0.1, name: "New Gym" });
});

test("a failed refresh keeps the old list and its miles", async () => {
  const providers = fakePlaceProviders();
  let today = new Date("2026-12-27T12:00:00.000Z");
  const { places } = await placesWith(providers, { now: () => today });
  await places.prepare(austin, [home]);

  today = new Date("2027-04-30T12:00:00.000Z");
  providers.down.geoapify = true;
  await places.prepare(austin, [home]);

  const found = await places.closest(austin, [home], ["gym"]);
  expect(found).toMatchObject({ cantCheck: {}, homes: [{ nearby: { gym: { miles: 1 } } }] });
});

test("a failed request is not repeated by itself: it says unavailable, and the next search tries again", async () => {
  const providers = fakePlaceProviders();
  providers.down.openRouteService = true;
  const { places, logged } = await placesWith(providers);

  await places.prepare(austin, [home]);
  expect(providers.matrixRequests).toHaveLength(1);
  expect(logged.at(-1)).toMatchObject({
    event: "road_miles",
    outcome: "failed",
    error: "OpenRouteService answered 503.",
  });

  providers.down.openRouteService = false;
  const failed = await places.closest(austin, [home], ["gym"]);
  expect(failed.cantCheck).toEqual({ "nearby:gym": "unavailable" });
  await places.prepare(austin, [home]);
  expect((await places.closest(austin, [home], ["gym"])).homes[0]?.nearby?.gym?.miles).toBe(1);
});

test("one kind's list failing leaves the others checked", async () => {
  const providers = fakePlaceProviders();
  const { places } = await placesWith({
    ...providers,
    fetch: async (input, init) => {
      if (String(input).includes("commercial.supermarket")) return new Response("{}", { status: 500 });
      return providers.fetch(input, init);
    },
  });

  await places.prepare(austin, [home]);
  const found = await places.closest(austin, [home], ["gym", "grocery"]);

  expect(found.cantCheck).toEqual({ "nearby:grocery": "unavailable" });
  expect(found.homes[0]?.nearby).toMatchObject({ gym: { miles: 1 } });
});

test.each([{ openRouteServiceKey: undefined }, { geoapifyKey: "" }])(
  "with a key missing (%o), no request is sent and every kind is unavailable",
  async (missing) => {
    const providers = fakePlaceProviders();
    const { places } = await placesWith(providers, missing);

    await places.prepare(austin, [home]);
    const found = await places.closest(austin, [home], ["gym", "school"]);

    expect(found.cantCheck).toEqual({ "nearby:gym": "unavailable", "nearby:school": "unavailable" });
    expect(providers.listRequests).toHaveLength(0);
    expect(providers.matrixRequests).toHaveLength(0);
  },
);

test("a list longer than one page is read to its end", async () => {
  const gym = austinGyms.features[0] as (typeof austinGyms.features)[number];
  // 500 gyms far away fill the first page; the only one near the Home is on the second.
  const far = Array.from({ length: 500 }, () => gym);
  const near = { properties: { ...gym.properties, name: "Page Two Gym", lon: -97.8393, lat: 30.2176 } };
  const providers = fakePlaceProviders({
    miles: ({ to: [, lat] }) => (lat === 30.2176 ? 0.1 : 12),
    lists: { "sport.fitness.gym,sport.fitness.fitness_centre": [...far, near] },
  });
  const { places } = await placesWith(providers);

  await places.prepare(austin, [home]);

  const found = await places.closest(austin, [home], ["gym"]);
  expect(found.homes[0]?.nearby?.gym).toEqual({ miles: 0.1, name: "Page Two Gym" });
});

test("many Homes share requests of at most 3,500 pairs, and Homes at one spot are measured once", async () => {
  const gym = austinGyms.features[0] as (typeof austinGyms.features)[number];
  const grid = (count: number, from: number, step: number) =>
    Array.from({ length: count }, (_, index) => [from + (index % 20) * step, 30.1 + Math.floor(index / 20) * step]) as [
      number,
      number,
    ][];
  const gyms = grid(100, -97.995, 0.02).map(([lon, lat]) => ({ properties: { ...gym.properties, lon, lat } }));
  const homes = grid(400, -98, 0.01).map(([lng, lat], index) => at(`home-${index}`, lng, lat));
  const flat = at("flat-2", homes[0]?.location.lng ?? 0, homes[0]?.location.lat ?? 0);
  const providers = fakePlaceProviders({ lists: { "sport.fitness.gym,sport.fitness.fitness_centre": gyms } });
  const { places } = await placesWith(providers);

  await places.prepare(austin, [...homes, flat]);

  const sizes = providers.matrixRequests.map(({ body }) => {
    const { sources, destinations } = body as unknown as { sources: string[]; destinations: string[] };
    return { homes: sources.length, pairs: sources.length * destinations.length };
  });
  expect(sizes.reduce((sum, { homes: some }) => sum + some, 0)).toBe(400);
  expect(sizes.length).toBeGreaterThan(1);
  expect(sizes.every(({ pairs }) => pairs <= 3500)).toBe(true);
  const found = await places.closest(austin, [...homes, flat], ["gym"]);
  expect(found.homes.every(({ nearby }) => nearby?.gym?.miles === 1)).toBe(true);
});

test("map cleanup never deletes a saved list or a saved distance", async () => {
  const providers = fakePlaceProviders();
  const { places, cacheDir } = await placesWith(providers);
  await places.prepare(austin, [home]);
  const saved = async () => (await readdir(cacheDir, { recursive: true })).filter((name) => name.endsWith(".json"));
  const before = await saved();
  // Four lists, one matrix answer and the city's distances.
  expect(before).toHaveLength(6);

  const publicUrl = "https://homes.example.dev";
  await createMaps({ publicUrl, geoapifyKey: "geo-key", cacheDir, homes: async () => [], log: () => {} })?.prune();

  expect(await saved()).toEqual(before);
});

test("each provider call logs its outcome, counts and duration, and no log or file holds a key or an address", async () => {
  const providers = fakePlaceProviders();
  const { places, cacheDir, logged } = await placesWith(providers);

  await places.prepare(austin, [home]);

  expect(logged).toHaveLength(5);
  expect(logged).toContainEqual({
    event: "place_list",
    outcome: "fetched",
    kind: "gym",
    places: 6,
    durationMs: expect.any(Number),
  });
  expect(logged.at(-1)).toEqual({
    event: "road_miles",
    outcome: "measured",
    spots: 1,
    places: 3,
    durationMs: expect.any(Number),
  });
  const names = (await readdir(cacheDir, { recursive: true })).filter((name) => name.endsWith(".json"));
  const files = await Promise.all(names.map((name) => readFile(join(cacheDir, name), "utf8")));
  const written = JSON.stringify(logged) + files.join();
  expect(written).not.toMatch(/geo-key|ors-key|Secret St/);
  expect(JSON.stringify(logged)).not.toMatch(/97\.8|30\.2/);
});

test("the recorded lists and road miles read as each kind's closest place", async () => {
  const providers = fakePlaceProviders({ lists: austinLists });
  const { places } = await placesWith(providers);
  await places.prepare(austin, [home]);
  const found = await places.closest(austin, [home], [...placeKinds]);
  expect(found.cantCheck).toEqual({});
  expect(placeKinds.filter((kind) => !found.homes[0]?.nearby?.[kind])).toEqual([]);

  const gymsOnly = fakePlaceProviders();
  const real = await placesWith({
    ...gymsOnly,
    fetch: async (input, init) => (init?.body ? Response.json(austinRoadMiles) : gymsOnly.fetch(input, init)),
  });
  await real.places.prepare(austin, [home]);
  expect((await real.places.closest(austin, [home], ["gym"])).homes[0]?.nearby?.gym?.miles).toBe(1.49);
});

// 400 Homes among 100 gyms, which take several road-miles requests.
function manyHomes() {
  const gym = austinGyms.features[0] as (typeof austinGyms.features)[number];
  const grid = (count: number, west: number, step: number) =>
    Array.from({ length: count }, (_, index) => ({
      lng: west + (index % 20) * step,
      lat: 30.1 + Math.floor(index / 20) * step,
    }));
  const gyms = grid(100, -97.995, 0.02).map(({ lng, lat }) => ({ properties: { ...gym.properties, lon: lng, lat } }));
  return {
    homes: grid(400, -98, 0.01).map(({ lng, lat }, index) => at(`home-${index}`, lng, lat)),
    lists: { "sport.fitness.gym,sport.fitness.fitness_centre": gyms },
  };
}

// The providers, refusing the road-miles requests whose number, counted from 1, `refuses` picks.
function refusing(providers: Providers, refuses: (nth: number) => boolean): Providers {
  return {
    ...providers,
    fetch: async (input, init) => {
      const answer = await providers.fetch(input, init);
      return init?.body && refuses(providers.matrixRequests.length) ? new Response("{}", { status: 400 }) : answer;
    },
  };
}

test("a city measured only in part can't be checked yet, even after a restart, and keeps what it has", async () => {
  const { homes, lists } = manyHomes();
  const { places, cacheDir } = await placesWith(refusing(fakePlaceProviders({ lists }), (nth) => nth > 1));

  await places.prepare(austin, homes);
  expect((await places.closest(austin, homes, ["gym"])).cantCheck).toEqual({ "nearby:gym": "unavailable" });

  const again = fakePlaceProviders({ lists });
  const restarted = (await placesWith(again, { cacheDir })).places;
  expect((await restarted.closest(austin, homes, ["gym"])).cantCheck).toEqual({ "nearby:gym": "loading" });
  await restarted.prepare(austin, homes);
  expect((await restarted.closest(austin, homes, ["gym"])).cantCheck).toEqual({});
  const measuredAgain = again.matrixRequests.flatMap(({ body }) => body.sources as string[]).length;
  expect(measuredAgain).toBeGreaterThan(0);
  expect(measuredAgain).toBeLessThan(400);
});

test("one refused request leaves the rest of the city measured; two in a row stop the work", async () => {
  const { homes, lists } = manyHomes();
  const whole = fakePlaceProviders({ lists });
  await (await placesWith(whole)).places.prepare(austin, homes);
  const all = whole.matrixRequests.length;
  expect(all).toBeGreaterThan(2);

  const one = fakePlaceProviders({ lists });
  await (await placesWith(refusing(one, (nth) => nth === 1))).places.prepare(austin, homes);
  expect(one.matrixRequests).toHaveLength(all);

  const down = fakePlaceProviders({ lists });
  await (await placesWith(refusing(down, () => true))).places.prepare(austin, homes);
  expect(down.matrixRequests).toHaveLength(2);
});

test("a damaged distances file is rebuilt from the saved answers, with no new request", async () => {
  const providers = fakePlaceProviders();
  const { places, cacheDir } = await placesWith(providers);
  await places.prepare(austin, [home]);
  await writeFile(join(cacheDir, "openrouteservice", "everyday-places", "austin-tx.json"), "{ half");

  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const restarted = (await placesWith(providers, { cacheDir })).places;
  await restarted.prepare(austin, [home]);
  error.mockRestore();

  expect((await restarted.closest(austin, [home], ["gym"])).homes[0]?.nearby?.gym?.miles).toBe(1);
  expect(providers.matrixRequests).toHaveLength(1);
});
