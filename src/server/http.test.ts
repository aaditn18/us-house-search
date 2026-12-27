import { once } from "node:events";
import { readdir, readFile, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, expect, test } from "vitest";
import { fakeGeoapify, mapImage } from "../../tests/geoapify-fixtures.ts";
import { emptyCacheDir, fakeRentCast, listings, liveProvider } from "../../tests/rentcast-fixtures.ts";
import { cachedHomes, cachedListings } from "../homes/cached-homes.ts";
import { createRentCastProvider } from "../homes/rentcast-snapshots.ts";
import { createMaps } from "../maps/geoapify-maps.ts";
import { createCityLookup } from "../places/city-lookup.ts";
import { createCommuteTimes } from "../places/commutes.ts";
import { createEverydayPlaces } from "../places/everyday-places.ts";
import { createChatMemory } from "./chat-memory.ts";
import { createHttpServer } from "./http.ts";

const servers: ReturnType<typeof createHttpServer>[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

// With no keys, Everyday Places send no request.
const noPlaces = (cacheDir: string) =>
  createEverydayPlaces({ geoapifyKey: undefined, openRouteServiceKey: undefined, cacheDir, log: () => {} });

const noCommutes = createCommuteTimes({ geoapifyKey: undefined, openRouteServiceKey: undefined, log: () => {} });
// With no key, every city is searched under the name as typed.
const noLookup = createCityLookup({ geoapifyKey: undefined, cacheDir: "", log: () => {} });

// Starts the app on a free port of this machine only; no request leaves localhost.
async function listen(server: ReturnType<typeof createHttpServer>) {
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function start() {
  return listen(
    createHttpServer({
      provider: await liveProvider(),
      readWidgetHtml: async () => "<!doctype html>",
      log: () => {},
      maps: null,
      memory: createChatMemory(),
      cached: async () => new Map(),
      places: noPlaces(await emptyCacheDir()),
      commutes: noCommutes,
      cities: noLookup,
      photos: null,
    }),
  );
}

const DAY = 24 * 60 * 60 * 1000;
const day0 = new Date("2026-12-01T09:00:00.000Z");
const onDay = (days: number) => () => new Date(day0.getTime() + days * DAY);
const geoapifyKey = "map-secret-key";
const [berkman] = listings.forSale as { id: string; latitude: number; longitude: number }[];
const berkmanMap = `/map/${encodeURIComponent(berkman?.id ?? "")}`;

/** The app with Austin cached on day 0 and maps on, its clock on the given day. */
async function startWithMaps(
  options: {
    geoapify?: ReturnType<typeof fakeGeoapify>;
    day?: number;
    rentCast?: ReturnType<typeof fakeRentCast>;
  } = {},
) {
  const cacheDir = await emptyCacheDir();
  const filler = createRentCastProvider({
    cacheDir,
    apiKey: "test-key",
    live: true,
    fetch: fakeRentCast().fetch,
    now: onDay(0),
  });
  await filler.snapshot("Austin, TX", "sale");
  await filler.snapshot("Austin, TX", "rental");
  const now = onDay(options.day ?? 0);
  const geoapify = options.geoapify ?? fakeGeoapify();
  const logged: unknown[] = [];
  const maps = createMaps({
    publicUrl: "https://homes.example.dev",
    geoapifyKey,
    cacheDir,
    homes: cachedHomes(cachedListings({ cacheDir, now })),
    fetch: geoapify.fetch,
    log: (entry) => logged.push(entry),
  });
  const provider = createRentCastProvider({
    cacheDir,
    apiKey: "test-key",
    live: true,
    fetch: (options.rentCast ?? fakeRentCast()).fetch,
    now,
  });
  const base = await listen(
    createHttpServer({
      provider,
      readWidgetHtml: async () => "<!doctype html>",
      log: (entry) => logged.push(entry),
      maps,
      memory: createChatMemory(),
      cached: cachedListings({ cacheDir, now }),
      places: noPlaces(cacheDir),
      commutes: noCommutes,
      cities: noLookup,
      photos: null,
    }),
  );
  return { base, cacheDir, geoapify, logged };
}

// The Home Cards' and the Quick Look's saved maps; the Results Map's pictures sit in a folder beside them.
const savedMaps = async (cacheDir: string) =>
  (await readdir(join(cacheDir, "geoapify")).catch(() => [])).filter((name) => name.endsWith(".json"));

async function filesUnder(dir: string): Promise<{ path: string; text: string }[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        return { path, text: await readFile(path, "latin1") };
      }),
  );
}

test("an MCP client over Streamable HTTP can call search_homes at /mcp", async () => {
  const base = await start();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes in Austin", criteria: { city: "Austin, TX", status: "forSale" } },
  });
  await client.close();

  expect(result.isError).toBeFalsy();
  expect((result.structuredContent as { homes: unknown[] }).homes).toHaveLength(8);
});

test("any path other than /mcp and the map route is not found", async () => {
  const base = await start();

  const response = await fetch(`${base}/`);

  expect(response.status).toBe(404);
});

test("a cached Home's map is fetched once from Geoapify, centered on the Home, and served as an image", async () => {
  const { base, geoapify } = await startWithMaps();

  const first = await fetch(`${base}${berkmanMap}`);
  const second = await fetch(`${base}${berkmanMap}`);

  expect(first.status).toBe(200);
  expect(first.headers.get("Content-Type")).toBe("image/jpeg");
  expect(new Uint8Array(await first.arrayBuffer())).toEqual(mapImage);
  expect(new Uint8Array(await second.arrayBuffer())).toEqual(mapImage);
  expect(geoapify.requests).toHaveLength(1);
  const sent = geoapify.requests[0] as URL;
  expect(`${sent.origin}${sent.pathname}`).toBe("https://maps.geoapify.com/v1/staticmap");
  expect(Object.fromEntries(sent.searchParams)).toEqual({
    style: "osm-bright",
    // The most a Home Card's map shows, at twice its size for sharp screens: the owner's decision in ticket #65.
    width: "300",
    height: "220",
    scaleFactor: "2",
    center: `lonlat:${berkman?.longitude},${berkman?.latitude}`,
    zoom: "15",
    format: "jpeg",
    apiKey: geoapifyKey,
  });
});

test("a served map tells the browser to keep it, so a refined search repaints its repeated Homes at once", async () => {
  const { base } = await startWithMaps();
  const url = new URL((await mapUrls(base)).get(berkman?.id ?? "") ?? "");

  const response = await fetch(`${base}${url.pathname}${url.search}`);

  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
});

test.each([
  ["an old version, from a widget restarted after its Home moved", "?v=000000000000"],
  ["no version", ""],
])("a map URL with %s still gets the Home's map, but the browser doesn't keep it", async (_, search) => {
  const { base } = await startWithMaps();

  const response = await fetch(`${base}${berkmanMap}${search}`);

  expect(new Uint8Array(await response.arrayBuffer())).toEqual(mapImage);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test.each([
  ["a Geoapify failure", { geoapify: fakeGeoapify({ status: 401 }) }, berkmanMap],
  ["an unknown Home", {}, `/map/${encodeURIComponent("1-Nowhere-St,-Austin,-TX-78701")}`],
])("%s is never kept by the browser, so the next card asks again", async (_, options, path) => {
  const { base } = await startWithMaps(options);

  const response = await fetch(`${base}${path}`);

  expect(response.ok).toBe(false);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test("a Home that isn't in any cached Snapshot gets a 404 and costs no map", async () => {
  const { base, geoapify } = await startWithMaps();

  const response = await fetch(`${base}/map/${encodeURIComponent("1-Nowhere-St,-Austin,-TX-78701")}`);

  expect(response.status).toBe(404);
  expect(geoapify.requests).toEqual([]);
});

test("a Geoapify failure answers with an error status and saves nothing", async () => {
  const { base, cacheDir } = await startWithMaps({ geoapify: fakeGeoapify({ status: 401 }) });

  const response = await fetch(`${base}${berkmanMap}`);

  expect(response.status).toBe(502);
  expect(await savedMaps(cacheDir)).toEqual([]);
});

test("the Geoapify key appears in no saved file, file name or log line, and each map request is logged", async () => {
  const { base, cacheDir, logged } = await startWithMaps();

  await fetch(`${base}${berkmanMap}`);
  await fetch(`${base}${berkmanMap}`);
  await fetch(`${base}/map/unknown`);

  for (const { path, text } of await filesUnder(cacheDir)) {
    expect(path).not.toContain(geoapifyKey);
    expect(text).not.toContain(geoapifyKey);
  }
  expect(JSON.stringify(logged)).not.toContain(geoapifyKey);
  expect(logged).toEqual([
    { event: "map", outcome: "miss", durationMs: expect.any(Number) },
    { event: "map", outcome: "hit", durationMs: expect.any(Number) },
    { event: "map", outcome: "unknown", durationMs: expect.any(Number) },
  ]);
});

test("a saved map is deleted when a refresh drops its Home", async () => {
  // On day 15 the Snapshots have expired, and RentCast no longer lists Berkman.
  const withoutBerkman = fakeRentCast({
    sale: { body: listings.forSale.slice(1) },
    rental: { body: listings.forRent },
  });
  const { base, cacheDir } = await startWithMaps({ day: 15, rentCast: withoutBerkman });
  expect((await fetch(`${base}${berkmanMap}`)).status).toBe(200);
  expect(await savedMaps(cacheDir)).toHaveLength(1);

  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  await client.callTool({
    name: "search_homes",
    arguments: { query: "homes", criteria: { city: "Austin, TX", status: "forSale" } },
  });
  await client.close();

  expect(await savedMaps(cacheDir)).toEqual([]);
  expect((await fetch(`${base}${berkmanMap}`)).status).toBe(404);
});

async function searchAustin(base: string) {
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  await client.callTool({
    name: "search_homes",
    arguments: { query: "homes", criteria: { city: "Austin, TX", status: "forSale" } },
  });
  await client.close();
}

// The map URL search_homes gives the widget for each Home, by its id.
async function mapUrls(base: string): Promise<Map<string, string>> {
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes", criteria: { city: "Austin, TX", status: "forSale" } },
  });
  await client.close();
  const homes = (result._meta as { homes: { id: string; mapUrl: string }[] }).homes;
  return new Map(homes.map(({ id, mapUrl }) => [id, mapUrl]));
}

test("a Home's map URL serves its map, and only a Home that moves gets a new one, so no kept map is stale", async () => {
  const before = await startWithMaps();
  const moved = listings.forSale.map((listing, index) =>
    index === 0 ? { ...(listing as object), latitude: 30.31, longitude: -97.7 } : listing,
  );
  // Past the Snapshot's 14 days, so the search refreshes Austin with Berkman at its new spot.
  const after = await startWithMaps({ day: 15, rentCast: fakeRentCast({ sale: { body: moved } }) });

  const [was, now] = [await mapUrls(before.base), await mapUrls(after.base)];

  const id = berkman?.id ?? "";
  expect(now.get(id)).not.toBe(was.get(id));
  for (const [other, url] of now) if (other !== id) expect(url).toBe(was.get(other));
  const served = new URL(now.get(id) ?? "");
  const response = await fetch(`${after.base}${served.pathname}${served.search}`);
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(mapImage);
});

test("a refresh that drops a Home deletes its map even when the other kind's refresh fails", async () => {
  const rentCast = fakeRentCast({ sale: { body: listings.forSale.slice(1) }, rental: { body: [], status: 500 } });
  const { base, cacheDir } = await startWithMaps({ day: 15, rentCast });
  await fetch(`${base}${berkmanMap}`);

  await searchAustin(base);

  expect(await savedMaps(cacheDir)).toEqual([]);
});

test("a map shared by two Homes at one spot is kept while either is still cached", async () => {
  const [first, ...rest] = listings.forSale as Record<string, unknown>[];
  const unitB = {
    ...first,
    id: "4217-Berkman-Dr,-Unit-B,-Austin,-TX-78723",
    formattedAddress: "4217 Berkman Dr, Unit B, Austin, TX 78723",
    addressLine2: "Unit B",
  };
  const rentCast = fakeRentCast({ sale: { body: [unitB, ...rest] }, rental: { body: listings.forRent } });
  const { base, cacheDir } = await startWithMaps({ day: 15, rentCast });
  await fetch(`${base}${berkmanMap}`);

  await searchAustin(base);

  expect(await savedMaps(cacheDir)).toHaveLength(1);
});

test.each([
  ["Geoapify can't be reached", fakeGeoapify({ unreachable: true }), "Geoapify couldn't be reached (ENOTFOUND)."],
  [
    "Geoapify's answer isn't an image",
    fakeGeoapify({ contentType: "text/html" }),
    "Geoapify's answer wasn't an image.",
  ],
])("when %s, the map gets a 502, nothing is saved and the failure is logged", async (_, geoapify, error) => {
  const { base, cacheDir, logged } = await startWithMaps({ geoapify });

  const response = await fetch(`${base}${berkmanMap}`);

  expect(response.status).toBe(502);
  expect(await savedMaps(cacheDir)).toEqual([]);
  expect(logged).toEqual([{ event: "map", outcome: "failed", error, durationMs: expect.any(Number) }]);
});

test("after one failed map request, no more go to Geoapify until a restart", async () => {
  const geoapify = fakeGeoapify({ status: 401 });
  const { base } = await startWithMaps({ geoapify });
  const [, second] = listings.forSale as { id: string }[];

  await fetch(`${base}${berkmanMap}`);
  const again = await fetch(`${base}/map/${encodeURIComponent(second?.id ?? "")}`);

  expect(again.status).toBe(502);
  expect(geoapify.requests).toHaveLength(1);
});

test("a malformed map id is not found, like any other unknown id", async () => {
  const { base, geoapify } = await startWithMaps();

  const response = await fetch(`${base}/map/%E0%A4%A`);

  expect(response.status).toBe(404);
  expect(geoapify.requests).toEqual([]);
});

test("a damaged saved map is fetched again and replaced", async () => {
  const { base, cacheDir, geoapify } = await startWithMaps();
  await fetch(`${base}${berkmanMap}`);
  const [saved] = await readdir(join(cacheDir, "geoapify"));
  await writeFile(join(cacheDir, "geoapify", saved ?? ""), "{ not json");

  const response = await fetch(`${base}${berkmanMap}`);

  expect(response.status).toBe(200);
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(mapImage);
  expect(geoapify.requests).toHaveLength(2);
});

test("the Quick Look's map URL from open_home serves a map drawn at its own size, which the browser keeps", async () => {
  const { base, geoapify, cacheDir } = await startWithMaps();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  const opened = await client.callTool({ name: "open_home", arguments: { id: berkman?.id } });
  await client.close();
  const url = new URL((opened.structuredContent as { mapUrl: string }).mapUrl);

  const response = await fetch(`${base}${url.pathname}${url.search}`);
  await fetch(`${base}${berkmanMap}`);

  expect(new Uint8Array(await response.arrayBuffer())).toEqual(mapImage);
  expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
  const [quickLook, card] = geoapify.requests;
  // Twice the Quick Look's widest single-column picture, for sharp screens (spike #69).
  expect([quickLook?.searchParams.get("width"), quickLook?.searchParams.get("height")]).toEqual(["720", "400"]);
  expect([card?.searchParams.get("width"), card?.searchParams.get("height")]).toEqual(["300", "220"]);
  // Any other size asks for no more than a card's map, so an odd URL can't spend the map quota on a bigger one.
  await fetch(`${base}${berkmanMap}?size=huge`);
  expect(geoapify.requests).toHaveLength(2);
  // Both sizes are saved, and both kept while their Home is cached.
  await searchAustin(base);
  expect(await savedMaps(cacheDir)).toHaveLength(2);
});
