import { readFile } from "node:fs/promises";
import { expect, test, vi } from "vitest";
import { austinArea } from "../../tests/city-fixtures.ts";
import type { Commute, Priority } from "../homes/criteria.ts";
import type { Home, HomeId, Minutes } from "../homes/home.ts";
import { createCommuteTimes } from "./commutes.ts";

const recorded = async (path: string) =>
  JSON.parse(await readFile(new URL(`../../tests/fixtures/${path}.json`, import.meta.url), "utf8"));
// Real answers recorded on 2026-12-27: the address search for "1100 Congress Ave, Austin, TX 78701", and three Homes' drives downtown.
const congressAve = await recorded("geoapify/1100-congress-ave");
const driveTimes = await recorded("openrouteservice/austin-drive-times");

const austin = austinArea;
const at = (id: string, lng: number, lat = 30.25): Home => ({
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
const homes = [at("a", -97.71), at("b", -97.72), at("c", -97.73)];
const commute = (name: string, address: string, maxMinutes = 25): Commute => ({
  name,
  address,
  maxMinutes: maxMinutes as Minutes,
  priority: "must" as Priority,
});
const office = commute("Office", "1100 Congress Ave");

type Place = { lon?: number; lat?: number; result_type?: string; confidence?: number };
// The recorded address with some of its facts changed.
const placeLike = ({ confidence = 1, ...facts }: Place) => {
  const [result] = congressAve.results;
  return { ...congressAve, results: [{ ...result, ...facts, rank: { ...result.rank, confidence } }] };
};

/**
 * A fake of the two providers: Geoapify's address search answers `places` by the address asked, or the recorded
 * address; OpenRouteService's matrix answers 20 minutes for every pair unless `drive` says otherwise. `down` makes a
 * provider answer 503 and `slow` makes one never answer. Records every request.
 */
function fakeProviders({ places = {}, drive }: { places?: Record<string, unknown>; drive?: unknown } = {}) {
  const lookups: URL[] = [];
  const matrices: { headers: Headers; body: Record<string, unknown> & { locations: unknown[] } }[] = [];
  const down = { geoapify: false, openRouteService: false };
  const slow = { address: "", openRouteService: false };
  const never = (init?: RequestInit) =>
    new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    // As the real one does, so a request made after the search gave up fails.
    init?.signal?.throwIfAborted();
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === "api.geoapify.com") {
      lookups.push(url);
      if (slow.address && url.searchParams.get("text") === slow.address) return never(init);
      if (down.geoapify) return json({ message: "Service Unavailable" }, 503);
      return json(places[url.searchParams.get("text") ?? ""] ?? congressAve);
    }
    const body = JSON.parse(String(init?.body));
    matrices.push({ headers: new Headers(init?.headers), body });
    if (slow.openRouteService) return never(init);
    if (down.openRouteService) return json({ error: "Service Unavailable" }, 503);
    return json(drive ?? { durations: body.sources.map(() => body.destinations.map(() => 1200)) });
  };
  return { fetch, lookups, matrices, down, slow };
}

function timesWith(
  providers: ReturnType<typeof fakeProviders>,
  options: { geoapifyKey?: string; openRouteServiceKey?: string } = {},
) {
  const logged: Record<string, unknown>[] = [];
  const times = createCommuteTimes({
    geoapifyKey: "geo-key",
    openRouteServiceKey: "ors-key",
    ...options,
    log: (entry) => logged.push(entry),
    fetch: providers.fetch,
    giveUpMs: 50,
  });
  return { times, logged };
}

test("each Home gets its recorded drive in whole minutes, and the search gets the full address matched", async () => {
  const { times } = timesWith(fakeProviders({ drive: driveTimes }));

  const found = await times.drives(austin, homes, [office]);

  // 1,437 s, 1,398 s and 1,269 s.
  expect(found.homes.map(({ commutes }) => commutes)).toEqual([{ office: 24 }, { office: 23 }, { office: 21 }]);
  expect(found.cantCheck).toEqual({});
  expect(found.addresses).toEqual({ office: "1100 Congress Avenue, Austin, TX 78701, United States of America" });
});

test("a whole city's Homes are timed in requests of at most 3,500 pairs, as OpenRouteService's free plan takes", async () => {
  const providers = fakeProviders();
  const { times } = timesWith(providers);
  // 4,000 Homes, each at its own spot, as a large city's Listings for sale are, and two Commute Locations.
  const city = Array.from({ length: 4000 }, (_, index) => at(`h${index}`, -97.9 + index * 0.0001));

  const found = await times.drives(austin, city, [office, commute("gym", "1100 CONGRESS AVE", 30)]);

  const pairs = providers.matrices.map(
    ({ body }) => (body.sources as unknown[]).length * (body.destinations as unknown[]).length,
  );
  expect(pairs.every((count) => count <= 3500)).toBe(true);
  expect(pairs.reduce((sum, count) => sum + count, 0)).toBe(4000);
  expect(found.cantCheck).toEqual({});
  expect(found.homes.every(({ commutes }) => commutes?.office === 20 && commutes?.gym === 20)).toBe(true);
});

test("the address is searched within 100 miles of the looked-up city's centre, and OpenRouteService gets coordinates only", async () => {
  const providers = fakeProviders();
  const { times } = timesWith(providers);

  await times.drives(austin, homes, [office]);

  expect(providers.lookups[0]?.searchParams.get("text")).toBe("1100 Congress Ave");
  // Austin's centre in the recorded city lookup.
  expect(providers.lookups[0]?.searchParams.get("filter")).toBe("circle:-97.7436995,30.2711286,160934");
  expect(providers.lookups[0]?.searchParams.get("bias")).toBe("proximity:-97.7436995,30.2711286");
  expect(providers.matrices).toHaveLength(1);
  expect(providers.matrices[0]?.headers.get("Authorization")).toBe("ors-key");
  expect(providers.matrices[0]?.body).toEqual({
    locations: [
      [-97.71, 30.25],
      [-97.72, 30.25],
      [-97.73, 30.25],
      [-97.739758, 30.276513],
    ],
    sources: ["0", "1", "2"],
    destinations: ["3"],
    metrics: ["duration"],
  });
});

test("several Commute Locations share one request, and Homes at one spot are asked about once", async () => {
  const providers = fakeProviders({
    places: { "UT Austin": placeLike({ lon: -97.7341, lat: 30.2849, result_type: "amenity" }) },
  });
  const { times } = timesWith(providers);

  const found = await times.drives(
    austin,
    [...homes, at("a2", -97.71)],
    [office, commute("UT Austin", "UT Austin", 20)],
  );

  expect(providers.lookups).toHaveLength(2);
  expect(providers.matrices).toHaveLength(1);
  expect(providers.matrices[0]?.body).toMatchObject({ sources: ["0", "1", "2"], destinations: ["3", "4"] });
  expect(found.homes[3]?.commutes).toEqual({ office: 20, "ut austin": 20 });
});

test("a new limit or name sends nothing, a new Home is the only one asked about, and all is forgotten after a day", async () => {
  const providers = fakeProviders();
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const { times } = timesWith(providers);
  await times.drives(austin, homes, [office]);

  const changed = await times.drives(austin, homes, [commute("Work", "1100 congress ave", 35)]);
  expect(changed.homes[0]?.commutes).toEqual({ work: 20 });
  expect([providers.lookups.length, providers.matrices.length]).toEqual([1, 1]);

  await times.drives(austin, [...homes, at("new", -97.8)], [office]);
  expect(providers.matrices[1]?.body.locations).toEqual([
    [-97.8, 30.25],
    [-97.739758, 30.276513],
  ]);

  vi.advanceTimersByTime(24 * 60 * 60 * 1000);
  vi.useRealTimers();
  await times.drives(austin, homes, [office]);
  expect([providers.lookups.length, providers.matrices.length]).toEqual([2, 3]);
});

test.each([
  ["a landmark", { result_type: "amenity" }, true],
  ["a whole street", { result_type: "street" }, false],
  ["a city", { result_type: "city" }, false],
  ["an unsure match", { confidence: 0.5 }, false],
])("%s counts as the address: %s → %s", async (_, facts, counts) => {
  const providers = fakeProviders({ places: { "1100 Congress Ave": placeLike(facts) } });
  const { times } = timesWith(providers);

  const found = await times.drives(austin, homes, [office]);

  expect(found.cantCheck).toEqual(counts ? {} : { "commute:office": "addressNotFound" });
  expect(providers.matrices).toHaveLength(counts ? 1 : 0);
});

test("an address that matches nothing is not found, and the other Commute Location still counts", async () => {
  const providers = fakeProviders({ places: { nowhere: { results: [] } } });
  const { times } = timesWith(providers);

  const found = await times.drives(austin, homes, [office, commute("gran", "nowhere")]);

  expect(found.cantCheck).toEqual({ "commute:gran": "addressNotFound" });
  expect(found.homes[0]?.commutes).toEqual({ office: 20 });
});

test("a Home no road joins to the place is unknown, while the others are timed", async () => {
  const { times } = timesWith(fakeProviders({ drive: { durations: [[600], [null], [20]] } }));

  const found = await times.drives(austin, homes, [office]);

  expect(found.homes.map(({ commutes }) => commutes?.office)).toEqual([10, null, 1]);
});

test.each(["geoapify", "openRouteService"] as const)(
  "when %s fails, the drive can't be checked, nothing repeats by itself, and the next search tries again",
  async (provider) => {
    const providers = fakeProviders();
    providers.down[provider] = true;
    const { times, logged } = timesWith(providers);

    const failed = await times.drives(austin, homes, [office]);
    expect(failed.cantCheck).toEqual({ "commute:office": "unavailable" });
    expect(providers.lookups.length + providers.matrices.length).toBe(provider === "geoapify" ? 1 : 2);
    expect(logged.at(-1)).toMatchObject({ outcome: "failed", error: expect.stringContaining("503") });

    providers.down[provider] = false;
    expect((await times.drives(austin, homes, [office])).cantCheck).toEqual({});
  },
);

test("two Commute Locations at one address, ignoring case, look it up once", async () => {
  const providers = fakeProviders();
  const { times } = timesWith(providers);

  const found = await times.drives(austin, homes, [office, commute("gym", "1100 CONGRESS AVE")]);

  expect(providers.lookups).toHaveLength(1);
  expect(found.homes[0]?.commutes).toEqual({ office: 20, gym: 20 });
});

test("one slow address lookup leaves the other Commute Location timed", async () => {
  const providers = fakeProviders();
  providers.slow.address = "gran's house";
  const { times } = timesWith(providers);

  const found = await times.drives(austin, homes, [office, commute("gran", "gran's house")]);

  expect(found.cantCheck).toEqual({ "commute:gran": "unavailable" });
  expect(found.homes[0]?.commutes).toEqual({ office: 20 });
});

test("a search gives up on a slow answer", async () => {
  const providers = fakeProviders();
  providers.slow.openRouteService = true;
  const { times, logged } = timesWith(providers);

  const found = await times.drives(austin, homes, [office]);

  expect(found.cantCheck).toEqual({ "commute:office": "unavailable" });
  expect(logged.at(-1)).toMatchObject({ event: "travel_times", outcome: "failed" });
});

test.each([{ geoapifyKey: "" }, { openRouteServiceKey: "" }])(
  "with a key missing (%o), nothing is sent and the drive can't be checked",
  async (missing) => {
    const providers = fakeProviders();
    const { times } = timesWith(providers, missing);

    const found = await times.drives(austin, homes, [office]);

    expect(found.cantCheck).toEqual({ "commute:office": "unavailable" });
    expect(providers.lookups).toHaveLength(0);
    expect(providers.matrices).toHaveLength(0);
  },
);

test("each provider call logs its outcome, counts and duration, never an address, name, coordinate or limit", async () => {
  const { times, logged } = timesWith(fakeProviders());

  await times.drives(austin, homes, [office]);

  expect(logged).toEqual([
    { event: "address_lookup", outcome: "found", durationMs: expect.any(Number) },
    { event: "travel_times", outcome: "timed", homes: 3, commuteLocations: 1, durationMs: expect.any(Number) },
  ]);
});
