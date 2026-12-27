import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, expect, test } from "vitest";
import { fakeGeoapify, mapImage } from "../../tests/geoapify-fixtures.ts";
import { emptyCacheDir, fakeRentCast, listings } from "../../tests/rentcast-fixtures.ts";
import { cachedHomes, cachedListings } from "../homes/cached-homes.ts";
import { createRentCastProvider } from "../homes/rentcast-snapshots.ts";
import { createMaps } from "../maps/geoapify-maps.ts";
import type { ResultsMap } from "../maps/results-map.ts";
import { createCityLookup } from "../places/city-lookup.ts";
import { createCommuteTimes } from "../places/commutes.ts";
import { createEverydayPlaces } from "../places/everyday-places.ts";
import { createChatMemory } from "./chat-memory.ts";
import { createHttpServer } from "./http.ts";

// The Results Map's street picture (spec #89), through the app over HTTP with a fake Geoapify: one picture per set of
// pinned Homes, fetched while the search answers, at an address only our server can issue.

const servers: ReturnType<typeof createHttpServer>[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

const DAY = 24 * 60 * 60 * 1000;
const start = Date.parse("2026-12-01T09:00:00.000Z");
const geoapifyKey = "map-secret-key";
const noKeys = { geoapifyKey: undefined, openRouteServiceKey: undefined, log: () => {} };

/** The app with maps on and an empty cache, which its first search fills from the fake RentCast. */
async function startApp({
  geoapify = fakeGeoapify(),
  rentCast = fakeRentCast(),
}: {
  geoapify?: Pick<ReturnType<typeof fakeGeoapify>, "fetch" | "requests">;
  rentCast?: ReturnType<typeof fakeRentCast>;
} = {}) {
  const clock = { days: 0 };
  const now = () => new Date(start + clock.days * DAY);
  const cacheDir = await emptyCacheDir();
  const logged: Record<string, unknown>[] = [];
  const log = (entry: Record<string, unknown>) => logged.push(entry);
  const maps = createMaps({
    publicUrl: "https://homes.example.dev",
    geoapifyKey,
    cacheDir,
    homes: cachedHomes(cachedListings({ cacheDir, now })),
    fetch: geoapify.fetch,
    now,
    log,
  });
  const server = createHttpServer({
    provider: createRentCastProvider({ cacheDir, apiKey: "test-key", live: true, fetch: rentCast.fetch, now }),
    readWidgetHtml: async () => "<!doctype html>",
    log,
    maps,
    memory: createChatMemory(),
    cached: cachedListings({ cacheDir, now }),
    places: createEverydayPlaces({ ...noKeys, cacheDir }),
    commutes: createCommuteTimes(noKeys),
    cities: createCityLookup({ geoapifyKey: undefined, cacheDir: "", log: () => {} }),
    photos: null,
  });
  servers.push(server);
  // A free port of this machine only: no request leaves localhost.
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const chatIds = { "openai/subject": "user-7f3a", "openai/session": "chat-91c2" };
  const call = async (name: string, args: Record<string, unknown> = {}, _meta: Record<string, unknown> = chatIds) => {
    const client = new Client({ name: "test-client", version: "0.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
    const result = await client.callTool({ name, arguments: args, _meta });
    await client.close();
    return result;
  };
  const search = (status = "forSale") =>
    call("search_homes", { query: "homes", criteria: { city: "Austin, TX", status } });
  const shownMap = async () => ((await call("show_results_map"))._meta as { map: ResultsMap }).map;
  /** Where the map widget loads its picture, on this test's server. */
  const picture = async () => {
    const { origin, pathname, search } = new URL((await shownMap()).pictureUrl ?? "");
    expect(origin).toBe("https://homes.example.dev");
    return new URL(`${base}${pathname}${search}`);
  };
  const savedPictures = () => readdir(join(cacheDir, "geoapify", "results-maps")).catch(() => [] as string[]);
  return { base, cacheDir, clock, geoapify, logged, call, search, shownMap, picture, savedPictures };
}

test("a search from a chat ChatGPT doesn't name gets no map, so it costs no picture", async () => {
  const app = await startApp();

  await app.call("search_homes", { query: "homes", criteria: { city: "Austin, TX", status: "forRent" } }, {});
  await app.search();
  const { view } = await app.shownMap();
  await expect.poll(app.savedPictures).not.toEqual([]);

  expect(app.geoapify.requests.map(({ searchParams }) => searchParams.get("center"))).toEqual([
    `lonlat:${view.lng},${view.lat}`,
  ]);
});

test("a picture Geoapify never answers for is given up on, and the log says it timed out", async () => {
  const signals: unknown[] = [];
  const stalled = async (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    signals.push(init?.signal);
    // Node rejects like this once the signal's time is up.
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  };
  const app = await startApp({ geoapify: { requests: [], fetch: stalled } });

  await app.search();

  await expect
    .poll(() => app.logged.filter(({ event }) => event === "results_map_picture"))
    .toMatchObject([{ outcome: "failed", error: "Geoapify couldn't be reached (TimeoutError)." }]);
  expect(signals).toEqual([expect.any(AbortSignal)]);
});

/** A fake Geoapify whose answers wait until `arrive` is called. */
function slowGeoapify() {
  const geoapify = fakeGeoapify();
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  const slow = async (input: string | URL | Request) => {
    const answer = await geoapify.fetch(input);
    await arrived;
    return answer;
  };
  return { requests: geoapify.requests, fetch: slow, arrive: () => arrive() };
}

test("the picture is drawn for the map's own area, fetched once however often it is asked for, and kept by the browser", async () => {
  const app = await startApp();
  await app.search();
  const { view } = await app.shownMap();
  const picture = await app.picture();

  const [first, second] = await Promise.all([fetch(picture), fetch(picture)]);
  await app.search();
  await fetch(picture);

  expect(new Uint8Array(await first.arrayBuffer())).toEqual(mapImage);
  expect(new Uint8Array(await second.arrayBuffer())).toEqual(mapImage);
  expect(first.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
  expect(app.geoapify.requests).toHaveLength(1);
  expect(Object.fromEntries(app.geoapify.requests[0]?.searchParams ?? [])).toEqual({
    style: "osm-bright",
    // The spike's size: sharp at scale 2, with its credit on one line.
    width: "700",
    height: "420",
    scaleFactor: "2",
    center: `lonlat:${view.lng},${view.lat}`,
    zoom: String(view.zoom),
    format: "jpeg",
    apiKey: geoapifyKey,
  });
});

test("a search answers before the picture arrives, and asking for it meanwhile sends no second request", async () => {
  const geoapify = slowGeoapify();
  const app = await startApp({ geoapify });

  const result = await app.search();
  const picture = await app.picture();
  const asked = [fetch(picture), fetch(picture)];

  expect((result._meta as { homes: unknown[] }).homes).toHaveLength(8);
  geoapify.arrive();
  for (const response of await Promise.all(asked)) expect(response.status).toBe(200);
  expect(geoapify.requests).toHaveLength(1);
});

test("only the first page's picture is fetched ahead: a later page's waits until Show more asks for it", async () => {
  const [first] = listings.forSale as Record<string, unknown>[];
  const copies = Array.from({ length: 14 }, (_, index) => ({
    ...first,
    id: `${100 + index}-Copy-St,-Austin,-TX-78723`,
    longitude: -97.9 + index * 0.01,
  }));
  const app = await startApp({ rentCast: fakeRentCast({ sale: { body: copies } }) });

  const { mapPages } = (await app.search())._meta as { mapPages: ResultsMap[] };
  await (await fetch(await app.picture())).arrayBuffer();

  expect(app.geoapify.requests).toHaveLength(1);
  const { pathname, search } = new URL(mapPages[1]?.pictureUrl ?? "");
  expect((await fetch(new URL(`${app.base}${pathname}${search}`))).status).toBe(200);
  expect(app.geoapify.requests).toHaveLength(2);
});

test.each([
  ["with a made-up signature", (url: URL) => url.searchParams.set("sig", "0".repeat(64))],
  ["with a signature of another length", (url: URL) => url.searchParams.set("sig", "0")],
  ["with no signature", (url: URL) => url.searchParams.delete("sig")],
  ["moved to another place", (url: URL) => url.searchParams.set("lat", "40.7")],
  ["zoomed in", (url: URL) => url.searchParams.set("zoom", "15.5")],
])("a picture address %s is refused and costs no Geoapify request", async (_, change) => {
  const app = await startApp();
  await app.search();
  const picture = await app.picture();
  await fetch(picture);
  change(picture);

  const response = await fetch(picture);

  expect(response.status).toBe(404);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(app.geoapify.requests).toHaveLength(1);
});

test("a picture address still works after a server restart, so an older chat's map keeps its streets", async () => {
  const before = await startApp();
  await before.search();
  const { pathname, search } = await before.picture();

  const after = await startApp();
  const response = await fetch(new URL(`${after.base}${pathname}${search}`));

  expect(response.status).toBe(200);
});

test("a picture is deleted 14 days after it was fetched, and the Home Cards' map cleanup leaves it alone", async () => {
  const app = await startApp();
  // This first search is a refresh from RentCast, which runs the Home Cards' cleanup; so is the rent search.
  await app.search();
  await fetch(await app.picture());
  const [forSale] = await app.savedPictures();
  expect(forSale).toMatch(/^[0-9a-f]{64}\.json$/);

  app.clock.days = 13;
  await app.search("forRent");
  await fetch(await app.picture());
  expect(await app.savedPictures()).toHaveLength(2);

  app.clock.days = 14;
  await app.search("forRent");
  await fetch(await app.picture());
  expect(await app.savedPictures()).toHaveLength(1);
  expect(await app.savedPictures()).not.toContain(forSale);
});

test("when Geoapify fails, the search still answers, the picture gets a 502, and no more requests go until a restart", async () => {
  const app = await startApp({ geoapify: fakeGeoapify({ status: 401 }) });

  const result = await app.search();
  const response = await fetch(await app.picture());
  const [berkman] = listings.forSale as { id: string }[];
  // The rule is shared with the Home Cards' maps.
  const card = await fetch(`${app.base}/map/${encodeURIComponent(berkman?.id ?? "")}`);

  expect((result._meta as { homes: unknown[] }).homes).toHaveLength(8);
  expect([response.status, card.status]).toEqual([502, 502]);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(app.geoapify.requests).toHaveLength(1);
  expect(await app.savedPictures()).toEqual([]);
});

test("no address, file or log line holds the Geoapify key, and no file or log line ties a map to a person", async () => {
  const app = await startApp();
  await app.search();
  const { view } = await app.shownMap();
  const picture = await app.picture();
  await fetch(picture);
  picture.searchParams.set("sig", "0");
  await fetch(picture);

  expect((await app.picture()).href).not.toContain(geoapifyKey);
  const files = (await readdir(app.cacheDir, { recursive: true, withFileTypes: true })).filter((one) => one.isFile());
  for (const { parentPath, name } of files) {
    const text = `${name} ${await readFile(join(parentPath, name), "latin1")}`;
    expect(text).not.toContain(geoapifyKey);
    expect(text).not.toMatch(/user-7f3a|chat-91c2/);
  }
  const log = JSON.stringify(app.logged);
  expect(log).not.toContain(geoapifyKey);
  expect(log).not.toMatch(/user-7f3a|chat-91c2/);
  expect(log).not.toContain(String(view.lat));
  const pictures = app.logged.filter(({ event }) => event === "results_map_picture");
  expect(pictures.map(({ outcome }) => outcome)).toEqual(["miss", "hit", "unknown"]);
});
