import { mkdtempSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import { austinLookup, fakeCityLookups } from "../../tests/city-fixtures.ts";
import { emptyCacheDir, fakeRentCast, listings, liveProvider, realAustin } from "../../tests/rentcast-fixtures.ts";
import { fakeSerpApi } from "../../tests/serpapi-fixtures.ts";
import { cacheFile, writeWhole } from "../cache/api-cache.ts";
import { type CachedListings, cachedHomes, cachedListings } from "../homes/cached-homes.ts";
import type { NotChecked, WhyNot } from "../homes/criteria.ts";
import type { Miles, Minutes, PlaceKind } from "../homes/home.ts";
import { createRentCastProvider, type ListingsProvider } from "../homes/rentcast-snapshots.ts";
import { createMaps, type Maps } from "../maps/geoapify-maps.ts";
import type { ResultsMap } from "../maps/results-map.ts";
import { createSerpApiPhotos, type ListingPhotos } from "../photos/serpapi-photos.ts";
import { type CityLookup, createCityLookup } from "../places/city-lookup.ts";
import type { CommuteTimes } from "../places/commutes.ts";
import type { EverydayPlaces } from "../places/everyday-places.ts";
import { type ChatMemory, createChatMemory } from "./chat-memory.ts";
import { createServer } from "./create-server.ts";

const widgetHtml = "<!doctype html><div id=root></div>";

type LogEntry = Record<string, unknown>;

async function connect(
  inputs: {
    provider?: ListingsProvider;
    logged?: LogEntry[];
    maps?: Maps | null;
    readWidgetHtml?: (widget: string) => Promise<string>;
    memory?: ChatMemory;
    cached?: () => Promise<CachedListings>;
    photos?: ListingPhotos | null;
    places?: EverydayPlaces;
    commutes?: CommuteTimes;
    cities?: CityLookup;
  } = {},
) {
  const logged = inputs.logged ?? [];
  const server = await createServer({
    cities: inputs.cities ?? cityLookup(fakeCityLookups()),
    provider: inputs.provider ?? (await liveProvider()),
    readWidgetHtml: inputs.readWidgetHtml ?? (async () => widgetHtml),
    log: (entry) => logged.push(entry),
    maps: inputs.maps ?? null,
    memory: inputs.memory ?? createChatMemory(),
    cached: inputs.cached ?? (async () => new Map()),
    photos: inputs.photos ?? null,
    places: inputs.places ?? fakePlaces({}),
    commutes: inputs.commutes ?? fakeCommutes({}),
  });
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  return client;
}

/**
 * Everyday Places that give every Home the same miles per kind; a kind given a reason can't be checked. Records the
 * Homes each city was prepared with.
 */
function fakePlaces(known: Partial<Record<PlaceKind, number | WhyNot>>) {
  const prepared: { city: string; homes: number }[] = [];
  const places: EverydayPlaces = {
    closest: async (_city, homes, kinds) => {
      const asked = kinds.map((kind) => [kind, known[kind] ?? "unavailable"] as const);
      const miles = asked.filter(([, value]) => typeof value === "number");
      return {
        homes: homes.map((home) => ({
          ...home,
          nearby: Object.fromEntries(miles.map(([kind, value]) => [kind, { miles: value as Miles, name: null }])),
        })),
        cantCheck: Object.fromEntries(
          asked.filter(([, value]) => typeof value === "string").map(([kind, why]) => [`nearby:${kind}`, why]),
        ) as NotChecked,
      };
    },
    prepare: async ({ city }, homes) => {
      prepared.push({ city, homes: homes.length });
    },
  };
  return Object.assign(places, { prepared });
}

/**
 * Commute times that give every Home the same minutes to a Commute Location, by its name in lower case; one given a
 * reason can't be checked. Each found address reads "Matched <address>".
 */
function fakeCommutes(known: Record<string, number | WhyNot>): CommuteTimes {
  return {
    drives: async (_city, homes, commutes) => {
      const asked = commutes.map(({ name, address }) => {
        const key = name.toLowerCase();
        return { key, address, value: known[key] ?? "unavailable" };
      });
      const timed = asked.filter(({ value }) => typeof value === "number");
      return {
        homes: homes.map((home) => ({
          ...home,
          commutes: Object.fromEntries(timed.map(({ key, value }) => [key, value as Minutes])),
        })),
        cantCheck: Object.fromEntries(
          asked.filter(({ value }) => typeof value === "string").map(({ key, value }) => [`commute:${key}`, value]),
        ) as NotChecked,
        addresses: Object.fromEntries(timed.map(({ key, address }) => [key, `Matched ${address}`])),
      };
    },
  };
}

/** Geoapify's city lookup over the fake, with a fresh cache of its own, so every test's first lookup is sent. */
function cityLookup(lookups: { fetch: typeof globalThis.fetch }, cacheDir = mkdtempSync(join(tmpdir(), "cities-"))) {
  return createCityLookup({ geoapifyKey: "test-key", cacheDir, fetch: lookups.fetch, log: () => {} });
}

/** The widget address the tool advertises, which is where the client reads the widget from. */
async function widgetUri(client: Client): Promise<string> {
  const { tools } = await client.listTools();
  return String((tools[0]?._meta as { ui?: { resourceUri?: string } } | undefined)?.ui?.resourceUri);
}

// The 8 fake sale listings and two more copies of the first under new ids, so a search for sale fills all 10 places
// with Matches; the copies leave the price range and the price per square foot standout as they were.
const tenForSale = [
  ...listings.forSale,
  ...["500-Extra-St,-Austin,-TX-78723", "600-Extra-St,-Austin,-TX-78723"].map((id) => ({
    ...(listings.forSale as Record<string, unknown>[])[0],
    id,
  })),
];

// A city of 1,200 Listings for sale: three of RentCast's pages of 500. Each is a copy of a real fixture record at its
// own address, listed a day apart, the newest first.
const manyForSale = Array.from({ length: 1200 }, (_, index) => ({
  ...(listings.forSale as Record<string, unknown>[])[0],
  id: `${1000 + index}-Long-St,-Austin,-TX-78723`,
  listedDate: new Date(Date.UTC(2026, 11, 20) - index * 86_400_000).toISOString(),
}));

test("a city with more Listings than one page is fetched whole, 500 at a time, and each page is counted", async () => {
  const rentCast = fakeRentCast({ sale: { body: manyForSale } });
  const logged: LogEntry[] = [];
  const client = await connect({ provider: await liveProvider(rentCast), logged });

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes", criteria: { city: "Austin, TX", status: "forSale" } },
  });

  const pages = rentCast.requests.map(({ url }) => [
    url.searchParams.get("offset"),
    url.searchParams.get("limit"),
    url.searchParams.get("includeTotalCount"),
  ]);
  // Only the first page asks for the count, as RentCast's docs advise, since it slows an answer down. Its offset is
  // RentCast's default of 0, so a city's first page is the request each Snapshot was cached under before paging.
  expect(pages).toEqual([
    [null, "500", "true"],
    ["500", "500", null],
    ["1000", "500", null],
  ]);
  expect(result.structuredContent).toMatchObject({
    summary: "1,200 matches in Austin, TX, from all 1,200 of the city's listings.",
    sample: false,
  });
  expect(logged[0]).toMatchObject({ source: "live", requestsUsed: 3 });
});

test("a page that fails leaves the pages that arrived as a Sample, and no request is sent after it until a restart", async () => {
  const rentCast = fakeRentCast({ sale: { body: manyForSale, failAt: [1000] } });
  const logged: LogEntry[] = [];
  const client = await connect({ provider: await liveProvider(rentCast), logged });
  const search = (status: string) =>
    client.callTool({ name: "search_homes", arguments: { query: "homes", criteria: { city: "Austin, TX", status } } });

  const sale = await search("forSale");
  const sent = rentCast.requests.length;
  const rent = await search("forRent");

  // Pages 2 and 3 were sent together; page 2's 500 Listings arrived, page 3's 200 didn't.
  expect(sent).toBe(3);
  expect(sale.structuredContent).toMatchObject({
    summary: "1,000 matches in Austin, TX, from 1,000 of the city's 1,200 listings.",
    sample: true,
  });
  expect(logged[0]).toMatchObject({ errors: ["Austin, TX sale: RentCast answered 503."] });
  expect(rentCast.requests).toHaveLength(sent);
  expect(rent.structuredContent).toMatchObject({ homes: [] });
});

test("a Snapshot cached as one page before paging is fetched again whole when live, and served as it is when not", async () => {
  const cacheDir = await emptyCacheDir();
  const firstPage = {
    method: "GET",
    url: "https://api.rentcast.io/v1/listings/sale?city=Austin&state=TX&status=Active&limit=500&includeTotalCount=true",
  };
  // The shape every Snapshot was saved in before paging: one page, with no word on whether it is complete.
  const onePage = {
    request: firstPage,
    fetchedAt: new Date().toISOString(),
    total: 1200,
    body: manyForSale.slice(0, 500),
  };
  await writeWhole(cacheFile(join(cacheDir, "rentcast"), firstPage), onePage);
  const rentCast = fakeRentCast({ sale: { body: manyForSale } });
  const provider = (live: boolean) =>
    createRentCastProvider({ cacheDir, apiKey: "test-key", live, fetch: rentCast.fetch });
  const search = async (live: boolean) =>
    (await connect({ provider: provider(live) })).callTool({
      name: "search_homes",
      arguments: { query: "homes", criteria: { city: "Austin, TX", status: "forSale" } },
    });

  const offline = await search(false);
  const sentOffline = rentCast.requests.length;
  const online = await search(true);

  expect(sentOffline).toBe(0);
  expect(offline.structuredContent).toMatchObject({ sample: true });
  expect(rentCast.requests).toHaveLength(3);
  expect(online.structuredContent).toMatchObject({
    summary: "1,200 matches in Austin, TX, from all 1,200 of the city's listings.",
  });
});

test("more_homes answers the next 50 Matches of the same Criteria with their map pages, from the cache alone", async () => {
  const rentCast = fakeRentCast({ sale: { body: manyForSale } });
  const client = await connect({ provider: await liveProvider(rentCast) });
  const found = await client.callTool({ ...austin, _meta: alexChat });
  const { criteria } = found.structuredContent as { criteria: unknown };
  const mapBefore = mapIn(await showMap(client)).map;
  const sent = rentCast.requests.length;
  // After the last Match the panel holds, by its id: the 50th, the 1,150th and the last of all.
  const more = (number: number) => {
    const after = `${999 + number}-Long-St,-Austin,-TX-78723`;
    return client.callTool({
      name: "more_homes",
      arguments: { criteria, uncheckedRequests: [], after },
      _meta: alexChat,
    });
  };
  const idsOf = (result: { _meta?: unknown }) =>
    (result._meta as { homes: { id: string }[] }).homes.map(({ id }) => id);
  const street = (from: number, count: number) =>
    Array.from({ length: count }, (_, index) => `${from + index}-Long-St,-Austin,-TX-78723`);

  const second = await more(50);
  const last = await more(1150);
  const past = await more(1200);

  // Newest listed first, as in the first answer, which held the first 50.
  expect(idsOf(found)).toEqual(street(1000, 50));
  expect(idsOf(second)).toEqual(street(1050, 50));
  expect(idsOf(last)).toEqual(street(2150, 50));
  expect(idsOf(past)).toEqual([]);
  const pages = (second._meta as { mapPages: { first: number; total: number; homes: unknown[] }[] }).mapPages;
  expect(pages.map(({ first, total, homes }) => [first, total, homes.length])).toEqual([
    [51, 1200, 10],
    [61, 1200, 10],
    [71, 1200, 10],
    [81, 1200, 10],
    [91, 1200, 10],
  ]);
  expect(rentCast.requests).toHaveLength(sent);
  // Loading more changes nothing the chat remembers: the map tool still shows the search's first page.
  expect(mapIn(await showMap(client)).map).toEqual(mapBefore);
});

// A search of the 1,200-Listing city, then a press of Show more past its first 50, on a clock the test moves.
async function searchThenMore(cacheDir: string, rentCast: ReturnType<typeof fakeRentCast>, clock: { at: Date }) {
  const provider = createRentCastProvider({
    cacheDir,
    apiKey: "test-key",
    live: true,
    fetch: rentCast.fetch,
    now: () => clock.at,
  });
  const client = await connect({ provider });
  const found = await client.callTool({ ...austin, _meta: alexChat });
  const { criteria } = found.structuredContent as { criteria: unknown };
  return (after: string) =>
    client.callTool({ name: "more_homes", arguments: { criteria, uncheckedRequests: [], after }, _meta: alexChat });
}

test("more_homes reads only the cache, so a Snapshot that expires after the search is never fetched again for it", async () => {
  const rentCast = fakeRentCast({ sale: { body: manyForSale } });
  const clock = { at: new Date("2026-12-28T10:00:00Z") };
  const more = await searchThenMore(await emptyCacheDir(), rentCast, clock);
  const sent = rentCast.requests.length;

  clock.at = new Date("2027-01-20T10:00:00Z");
  const next = await more("1049-Long-St,-Austin,-TX-78723");

  expect(rentCast.requests).toHaveLength(sent);
  expect((next._meta as { homes: { id: string }[] }).homes[0]?.id).toBe("1050-Long-St,-Austin,-TX-78723");
});

test("more_homes says the results changed when the last Home the panel holds is no longer a Match", async () => {
  const more = await searchThenMore(await emptyCacheDir(), fakeRentCast({ sale: { body: manyForSale } }), {
    at: new Date("2026-12-28T10:00:00Z"),
  });

  const result = await more("1-Gone-St,-Austin,-TX-78723");

  expect(result.isError).toBe(true);
  expect(result.content).toEqual([
    { type: "text", text: "The results changed since this search, so no more can be loaded: search again." },
  ]);
});

test("a refresh that loses a page keeps the complete Snapshot it would replace, and serves it with its age", async () => {
  const cacheDir = await emptyCacheDir();
  const clock = { at: new Date("2026-12-01T10:00:00Z") };
  await searchThenMore(cacheDir, fakeRentCast({ sale: { body: manyForSale } }), clock);
  clock.at = new Date("2026-12-28T10:00:00Z");
  const failing = fakeRentCast({ sale: { body: manyForSale, failAt: [500] } });
  const provider = createRentCastProvider({
    cacheDir,
    apiKey: "test-key",
    live: true,
    fetch: failing.fetch,
    now: () => clock.at,
  });

  const result = await (await connect({ provider })).callTool(austin);
  const offline = createRentCastProvider({ cacheDir, apiKey: "test-key", live: false, now: () => clock.at });
  const later = await (await connect({ provider: offline })).callTool(austin);

  for (const answer of [result, later]) {
    expect(answer.structuredContent).toMatchObject({
      summary:
        "1,200 matches in Austin, TX, from all 1,200 of the city's listings. Prices from 27 days ago: live data is unavailable.",
    });
  }
});

test("pages after the first are sent at most 4 at a time, and their Listings keep RentCast's order", async () => {
  const many = Array.from({ length: 6000 }, (_, index) => ({
    ...manyForSale[0],
    id: `${index}-Wide-St,-Austin,-TX-78723`,
  }));
  const rentCast = fakeRentCast({ sale: { body: many } });
  let open = 0;
  let most = 0;
  let held: (() => void)[] = [];
  let quiet: ReturnType<typeof setTimeout> | undefined;
  // RentCast's fake, holding each later page's answer until no new page has come for 50 ms: a provider that keeps to
  // its cap has every page it may send open by then, and one with no cap would have all 11.
  const slow = async (input: string | URL | Request, init?: RequestInit) => {
    if (new URL(input instanceof Request ? input.url : input).searchParams.has("offset")) {
      open += 1;
      most = Math.max(most, open);
      const answered = new Promise<void>((resolve) => held.push(resolve));
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        for (const release of held) release();
        held = [];
      }, 50);
      await answered;
      open -= 1;
    }
    return rentCast.fetch(input, init);
  };
  const provider = createRentCastProvider({
    cacheDir: await emptyCacheDir(),
    apiKey: "test-key",
    live: true,
    fetch: slow,
  });

  const snapshot = await provider.snapshot("Austin, TX", "sale");

  expect(rentCast.requests).toHaveLength(12);
  expect(most).toBe(4);
  expect("listings" in snapshot && (snapshot.listings as { id: string }[]).map(({ id }) => id)).toEqual(
    many.map(({ id }) => id),
  );
});

// The Matches among the Homes shown, which come before any Similar Homes.
const matchIds = (homes: { id: string; similar?: boolean }[]) =>
  homes.filter(({ similar }) => !similar).map(({ id }) => id);

test("search_homes gives the widget full Homes in _meta, and the model only a short reference to each Home shown", async () => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes for sale in Austin", criteria: { city: "Austin, TX", status: "forSale" } },
  });

  const { homes } = result.structuredContent as { homes: Record<string, unknown>[] };
  // The model's reference: what it needs to talk about one Home, and nothing to re-list or map them with.
  expect(homes[0]).toEqual({
    position: 1,
    status: "forSale",
    id: "3109-Govalle-Ave,-Austin,-TX-78702",
    address: "3109 Govalle Ave, Austin, TX 78702",
    price: { dollars: 615000, per: "total" },
    beds: 3,
    baths: 2.5,
    squareFeet: 1690,
    matchReasons: ["✓ For sale in Austin, TX"],
    similar: false,
  });
  expect(homes.map(({ position }) => position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  const widget = (result._meta as { homes: Record<string, unknown>[] }).homes;
  expect(widget).toHaveLength(8);
  expect(widget[0]).toMatchObject({
    id: "3109-Govalle-Ave,-Austin,-TX-78702",
    propertyType: "townhouse",
    location: { lat: expect.any(Number), lng: expect.any(Number) },
    mapUrl: null,
  });
});

test("search_homes sends every Home to the widget with its Zillow link, and the model's references carry none", async () => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes to rent in Austin", criteria: { city: "Austin, TX", status: "forRent" } },
  });

  const widget = (result._meta as { homes: { id: string; detailsUrl?: unknown }[] }).homes;
  expect(widget.find(({ id }) => id === "907-W-Annie-St,-Unit-4,-Austin,-TX-78704")?.detailsUrl).toBe(
    "https://www.zillow.com/homes/907-W-Annie-St-Unit-4-Austin-TX-78704_rb/",
  );
  expect(widget.every(({ detailsUrl }) => typeof detailsUrl === "string")).toBe(true);
  const { homes } = result.structuredContent as { homes: Record<string, unknown>[] };
  expect(homes.length).toBeGreaterThan(0);
  expect(homes.some((ref) => "detailsUrl" in ref)).toBe(false);
});

// 60 Matches for sale: the 8 fake sale listings and 52 copies of the first under new ids, listed a day apart so the
// order is newest first by id number, each $10,000 dearer than the one before, so the first 10 cost $300k to $390k.
const sixtyForSale = [
  ...listings.forSale,
  ...Array.from({ length: 52 }, (_, index) => ({
    ...(listings.forSale as Record<string, unknown>[])[0],
    id: `${100 + index}-Copy-St,-Austin,-TX-78723`,
    listedDate: new Date(Date.UTC(2026, 11, 20) - index * 86_400_000).toISOString(),
    price: 300_000 + index * 10_000,
  })),
];

test("with many Matches, search_homes gives the widget 50 Homes and the model only the first 10 references", async () => {
  const client = await connect({ provider: await liveProvider(fakeRentCast({ sale: { body: sixtyForSale } })) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes for sale in Austin", criteria: { city: "Austin, TX", status: "forSale" } },
  });

  const content = result.structuredContent as {
    matches: number;
    similar: number;
    cheaperMax: Record<string, number>;
    homes: { id: string; position: number }[];
  };
  const widget = (result._meta as { homes: { id: string; similar: boolean }[] }).homes;
  expect({ matches: content.matches, similar: content.similar }).toEqual({ matches: 60, similar: 0 });
  expect(widget).toHaveLength(50);
  expect(widget.every(({ similar }) => !similar)).toBe(true);
  // The model's view of a search is unchanged: the first 10 Homes, numbered from 1.
  expect(content.homes.map(({ position }) => position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect(content.homes.map(({ id }) => id)).toEqual(widget.slice(0, 10).map(({ id }) => id));
  expect(widget.slice(0, 3).map(({ id }) => id)).toEqual([
    "100-Copy-St,-Austin,-TX-78723",
    "101-Copy-St,-Austin,-TX-78723",
    "102-Copy-St,-Austin,-TX-78723",
  ]);
  // "Cheaper" reads the 10 Homes the model sees: their median, $345,000, less 10%, rounded down to $5,000.
  expect(content.cheaperMax).toEqual({ forSale: 310000 });
});

test("with few Matches, Similar Homes still fill only up to 10 places in the widget too", async () => {
  // 1 Match and 9 Similar Homes, as the count line test over the real Austin records shows.
  const rentCast = fakeRentCast({ sale: { body: realAustin.forSale }, rental: { body: [] } });
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "a 3+ bed house in Austin under $600k",
      criteria: {
        city: "Austin, TX",
        status: "forSale",
        price: { max: 600000, priority: "must" },
        beds: { min: 3, priority: "must" },
        propertyTypes: { types: ["singleFamily"], priority: "must" },
      },
    },
  });

  const widget = (result._meta as { homes: { similar: boolean }[] }).homes;
  expect(widget.map(({ similar }) => similar)).toEqual([false, true, true, true, true, true, true, true, true, true]);
  expect((result.structuredContent as { homes: unknown[] }).homes).toHaveLength(10);
});

// The ticket's example, over the real Austin records: of the 18 for sale, four townhouses and condos have 3+ bd, 2+ ba
// and 1,500+ sq ft, and one of them is in 78704.
const townhouseOrCondo = {
  city: "Austin, TX",
  status: "forSale",
  beds: { min: 3, priority: "must" },
  baths: { min: 2, priority: "must" },
  squareFeet: { min: 1500, priority: "must" },
  propertyTypes: { types: ["townhouse", "condo"], priority: "must" },
};

test("search_homes keeps only Homes meeting every bed, bath, size and property type Criterion, with a chip each", async () => {
  const rentCast = fakeRentCast({ sale: { body: realAustin.forSale }, rental: { body: realAustin.forRent } });
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "a 3+ bed, 2+ bath townhouse or condo over 1,500 sq ft", criteria: townhouseOrCondo },
  });

  const content = result.structuredContent as { summary: string; chips: { label: string }[]; homes: { id: string }[] };
  expect(matchIds(content.homes)).toEqual([
    "1008-Brickell-Loop,-Unit-A,-Austin,-TX-78744",
    "1208-W-Oltorf-St,-Unit-A,-Austin,-TX-78704",
    "103-Cartwheel-Bnd,-Unit-51,-Austin,-TX-78738",
    "1006-Baylor-St,-Unit-201,-Austin,-TX-78703",
  ]);
  expect(content.chips.map(({ label }) => label)).toEqual([
    "Austin, TX",
    "For sale",
    "3+ bd",
    "2+ ba",
    "1,500+ sq ft",
    "Townhouse or condo",
  ]);
  expect(content.summary).toBe("4 of the 18 Austin, TX homes we checked meet all your criteria. 6 similar homes:");
  // The model gets each Home's Match Reasons too, the same list its card shows: every Criterion, in Criteria order.
  const refs = content.homes as unknown as { matchReasons: string[] }[];
  const met = (type: string) => ["✓ 3+ bd", "✓ 2+ ba", "✓ 1,500+ sq ft", `✓ ${type}`];
  expect(refs.slice(0, 4).map(({ matchReasons }) => matchReasons)).toEqual([
    met("Townhouse"),
    met("Townhouse"),
    met("Condo"),
    met("Condo"),
  ]);
});

test("a nice-to-have ranks Matches without excluding any, and an Unchecked Request comes back as a Can't check chip", async () => {
  const rentCast = fakeRentCast({ sale: { body: realAustin.forSale }, rental: { body: realAustin.forRent } });
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "3 bed in Austin under $600k, ideally a townhouse, and charming",
      criteria: {
        city: "Austin, TX",
        status: "forSale",
        price: { max: 600000, priority: "must" },
        beds: { min: 3, max: 3, priority: "must" },
        propertyTypes: { types: ["townhouse"], priority: "nice" },
      },
      uncheckedRequests: ["charming"],
    },
  });

  const content = result.structuredContent as {
    chips: { label: string; priority: string }[];
    uncheckedRequests: string[];
    homes: { id: string; matchReasons: string[] }[];
  };
  // Of the 18 for sale, six have 3 bd at $600k or less: the two townhouses first, newest first, then the rest.
  expect(matchIds(content.homes)).toEqual([
    "1008-Brickell-Loop,-Unit-A,-Austin,-TX-78744",
    "11716-Norwegian-Wood-Dr,-Austin,-TX-78758",
    "1013-Lucinda-Williams-Dr,-Austin,-TX-78744",
    "103-Cartwheel-Bnd,-Unit-51,-Austin,-TX-78738",
    "12609-Dessau-Rd,-Lot-158,-Austin,-TX-78754",
    "12609-Dessau-Rd,-Lot-375,-Austin,-TX-78754",
  ]);
  expect(content.chips.slice(-2)).toEqual([
    { label: "Preferred: Townhouse", priority: "nice" },
    { label: "Can't check: charming", priority: "unchecked" },
  ]);
  expect(content.uncheckedRequests).toEqual(["charming"]);
  expect(result.content).toContainEqual(
    expect.objectContaining({ text: expect.stringContaining("Can't check: charming.") }),
  );
});

test("search_homes shows a repeated Unchecked Request once", async () => {
  const rentCast = fakeRentCast({ sale: { body: realAustin.forSale }, rental: { body: realAustin.forRent } });
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "charming homes in Austin, really charming",
      criteria: { city: "Austin, TX", status: "forSale" },
      uncheckedRequests: ["charming", " charming "],
    },
  });

  const content = result.structuredContent as { chips: { label: string }[]; uncheckedRequests: string[] };
  expect(content.uncheckedRequests).toEqual(["charming"]);
  expect(content.chips.filter(({ label }) => label.startsWith("Can't check"))).toEqual([
    { label: "Can't check: charming", priority: "unchecked" },
  ]);
});

test("a wish within a need ranks the Homes meeting it first and reads inside its need's chip", async () => {
  const rentCast = fakeRentCast({ sale: { body: realAustin.forSale }, rental: { body: realAustin.forRent } });
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "3+ bed for sale under $700k in 78754 or 78758, ideally 4 beds, and I'd love 78758",
      criteria: {
        city: "Austin, TX",
        status: "forSale",
        price: { max: 700000, priority: "must" },
        beds: { min: 3, priority: "must", ideally: { min: 4, max: 4 } },
        zips: { codes: ["78754", "78758"], priority: "must", ideally: { codes: ["78758"] } },
      },
    },
  });

  const content = result.structuredContent as {
    summary: string;
    chips: { label: string; priority: string }[];
    homes: { id: string; matchReasons: string[] }[];
  };
  // Of the six real records meeting the need, the 4-bed in 78758 meets both wishes; then those meeting one, newest
  // first; then the rest.
  expect(matchIds(content.homes)).toEqual([
    "12303-Dellrey-Dr,-Austin,-TX-78758",
    "12609-Dessau-Rd,-Lot-456,-Austin,-TX-78754",
    "11716-Norwegian-Wood-Dr,-Austin,-TX-78758",
    "10608-Plains-Trl,-Unit-B,-Austin,-TX-78758",
    "12609-Dessau-Rd,-Lot-158,-Austin,-TX-78754",
    "12609-Dessau-Rd,-Lot-375,-Austin,-TX-78754",
  ]);
  expect(content.homes.map(({ matchReasons }) => matchReasons[1])).toEqual([
    "✓ 4 bd",
    "✓ 4 bd",
    "✓ 3+ bd",
    "✓ 3+ bd",
    "✓ 3+ bd",
    "✓ 3+ bd",
  ]);
  // Each wish reads inside its need's must-have chip, never as a chip of its own.
  expect(content.chips).toEqual([
    { label: "Austin, TX", priority: "must" },
    { label: "78754 or 78758, ideally 78758", priority: "must" },
    { label: "For sale", priority: "must" },
    { label: "Under $700k", priority: "must" },
    { label: "3+ bd, ideally 4 bd", priority: "must" },
  ]);
  // The 18 checked are the whole city's, so the line names the city though the ZIPs narrow the place.
  expect(content.summary).toBe("6 of the 18 Austin, TX homes we checked meet all your criteria.");
});

test("every Criterion takes a wish the same way, and a wish with no need is a plain nice-to-have", async () => {
  const rentCast = fakeRentCast({ sale: { body: realAustin.forSale }, rental: { body: realAustin.forRent } });
  const client = await connect({ provider: await liveProvider(rentCast) });
  const chipsOf = async (criteria: Record<string, unknown>) => {
    const result = await client.callTool({
      name: "search_homes",
      arguments: { query: "homes in Austin", criteria: { city: "Austin, TX", status: "forSale", ...criteria } },
    });
    return (result.structuredContent as { chips: { label: string }[] }).chips.map(({ label }) => label).slice(1);
  };

  expect(
    await chipsOf({
      price: { max: 600000, priority: "must", ideally: { max: 400000 } },
      baths: { min: 2, priority: "must", ideally: { min: 3 } },
      squareFeet: { min: 1500, priority: "must", ideally: { min: 2000 } },
      propertyTypes: { types: ["townhouse", "condo"], priority: "must", ideally: { types: ["townhouse"] } },
    }),
  ).toEqual([
    "For sale",
    "Under $600k, ideally under $400k",
    "2+ ba, ideally 3+ ba",
    "1,500+ sq ft, ideally 2,000+ sq ft",
    "Townhouse or condo, ideally townhouse",
  ]);
  // "Ideally 4 beds", with no need on beds, is a plain nice-to-have.
  expect(await chipsOf({ beds: { priority: "must", ideally: { min: 4, max: 4 } } })).toEqual([
    "For sale",
    "Preferred: 4 bd",
  ]);
});

// The real Austin records for sale, searched with the Criteria given; complete unless total says how many there are.
// With a total past one page, the second page fails, so the Snapshot is a Sample of the city.
async function searchRealAustin(criteria: Record<string, unknown>, total?: number) {
  const sale = { body: realAustin.forSale, ...(total === undefined ? {} : { total, failAt: [500] }) };
  const client = await connect({ provider: await liveProvider(fakeRentCast({ sale, rental: { body: [] } })) });
  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes for sale in Austin", criteria: { city: "Austin, TX", status: "forSale", ...criteria } },
  });
  return result.structuredContent as {
    summary: string;
    matches: number;
    similar: number;
    homes: { id: string; similar: boolean; matchReasons: string[] }[];
  };
}

test("fewer than 10 Matches: Similar Homes fill the places, near misses first, and the line says how many", async () => {
  // "A 3+ bed house under $600k": three must-haves besides city and Status, so a Similar Home meets at least one.
  const content = await searchRealAustin({
    price: { max: 600000, priority: "must" },
    beds: { min: 3, priority: "must" },
    propertyTypes: { types: ["singleFamily"], priority: "must" },
  });

  expect(content.summary).toBe("1 of the 18 Austin, TX homes we checked meets all your criteria. 9 similar homes:");
  expect({ matches: content.matches, similar: content.similar }).toEqual({ matches: 1, similar: 9 });
  expect(content.homes.map(({ id, similar }) => [id.split(",")[0], similar])).toEqual([
    ["1013-Lucinda-Williams-Dr", false],
    // Step 1, one near miss each, in turns: $24.5k over, then the townhouses, newest first.
    ["1002-Walter-St", true],
    ["1008-Brickell-Loop", true],
    ["11716-Norwegian-Wood-Dr", true],
    // Step 2: one far miss each (a condo, manufactured or multi-family home), newest first; then two misses.
    ["103-Cartwheel-Bnd", true],
    ["12609-Dessau-Rd", true],
    ["12303-Dellrey-Dr", true],
    ["12609-Dessau-Rd", true],
    ["12609-Dessau-Rd", true],
    ["10608-Plains-Trl", true],
  ]);
  // Over $750k (25% past $600k) never shows: not the $899k townhouse, not the $1.2M multi-family.
  expect(content.homes.map(({ id }) => id)).not.toContain("1208-W-Oltorf-St,-Unit-A,-Austin,-TX-78704");
  expect(content.homes.slice(1, 3).map(({ matchReasons }) => matchReasons)).toEqual([
    ["✓ 3+ bd", "✓ Single-family", "✗ $24.5k over $600k"],
    ["✓ Under $600k", "✓ 3+ bd", "✗ Townhouse, not single-family"],
  ]);
});

test.each([
  [
    "no Matches",
    { price: { max: 300000, priority: "must" }, beds: { min: 3, priority: "must" } },
    undefined,
    "No homes meet all your criteria. 1 similar home in 78744:",
  ],
  [
    "no Matches, with only part of the city loaded",
    { price: { max: 300000, priority: "must" }, beds: { min: 3, priority: "must" } },
    1234,
    "None of the 18 Austin, TX homes we checked meet all your criteria. 1 similar home:",
  ],
  [
    "nothing similar either",
    { price: { max: 200000, priority: "must" } },
    undefined,
    "No homes meet all your criteria.",
  ],
  [
    "some Matches and nothing similar",
    // The $405k house misses both, so it meets fewer than half and isn't similar.
    { price: { max: 350000, priority: "must" }, propertyTypes: { types: ["townhouse"], priority: "must" } },
    undefined,
    "1 of the 18 Austin, TX homes we checked meets all your criteria.",
  ],
])("the line reads as the spec gives it with %s", async (_, facts, total, line) => {
  const content = await searchRealAustin({ zips: { codes: ["78744"], priority: "must" }, ...facts }, total);

  expect(content.summary).toBe(line);
});

test("ZIPs wished for with no ZIPs needed read inside the city chip, and the line still names the city", async () => {
  const rentCast = fakeRentCast({ sale: { body: realAustin.forSale }, rental: { body: realAustin.forRent } });
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "3 bed homes for sale in Austin, ideally the Domain",
      criteria: {
        city: "Austin, TX",
        status: "forSale",
        beds: { min: 3, max: 3, priority: "must" },
        zips: { codes: ["78758", "78759"], priority: "nice" },
      },
    },
  });

  const content = result.structuredContent as {
    summary: string;
    chips: { label: string; priority: string }[];
    homes: { id: string }[];
  };
  expect(content.chips.slice(0, 2)).toEqual([
    { label: "Austin, TX, ideally 78758 or 78759", priority: "must" },
    { label: "For sale", priority: "must" },
  ]);
  // Nothing outside the wished ZIPs is hidden: the 78758 townhouse just comes first.
  expect(content.homes[0]?.id).toBe("11716-Norwegian-Wood-Dr,-Austin,-TX-78758");
  expect(content.summary).toMatch(/ of the 18 Austin, TX homes we checked /);
});

test("a wish may leave open a bound its need already sets", async () => {
  const rentCast = fakeRentCast({ sale: { body: realAustin.forSale }, rental: { body: realAustin.forRent } });
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "1,500 to 2,500 sq ft, ideally 2,000+",
      criteria: {
        city: "Austin, TX",
        status: "forSale",
        squareFeet: { min: 1500, max: 2500, priority: "must", ideally: { min: 2000 } },
      },
    },
  });

  expect(result.isError).toBeFalsy();
  const content = result.structuredContent as { chips: { label: string }[] };
  expect(content.chips.at(-1)?.label).toBe("1,500–2,500 sq ft, ideally 2,000+ sq ft");
});

test("with ZIPs, search_homes keeps only Homes in them, and the line counts the city's Homes it checked", async () => {
  const rentCast = fakeRentCast({ sale: { body: realAustin.forSale }, rental: { body: realAustin.forRent } });
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "a 3+ bed, 2+ bath townhouse or condo over 1,500 sq ft in 78704 or 78703",
      criteria: { ...townhouseOrCondo, zips: { codes: ["78704", "78703"], priority: "must" } },
    },
  });

  const content = result.structuredContent as { summary: string; chips: { label: string }[]; homes: { id: string }[] };
  expect(matchIds(content.homes)).toEqual([
    "1208-W-Oltorf-St,-Unit-A,-Austin,-TX-78704",
    "1006-Baylor-St,-Unit-201,-Austin,-TX-78703",
  ]);
  expect(content.chips.map(({ label }) => label).slice(0, 2)).toEqual(["Austin, TX", "78704 or 78703"]);
  expect(content.summary).toBe("2 of the 18 Austin, TX homes we checked meet all your criteria. 1 similar home:");
});

test("search_homes shows only Homes for sale at or under the price, newest listed first, with chips and a count line", async () => {
  const rentCast = fakeRentCast();
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "homes for sale in Austin under $600k",
      criteria: { city: "Austin, TX", status: "forSale", price: { max: 600000, priority: "must" } },
    },
  });

  expect(result.isError).toBeFalsy();
  const content = result.structuredContent as {
    criteria: unknown;
    summary: string;
    chips: unknown;
    homes: { id: string }[];
  };
  // The applied Criteria come back, so a refinement such as "cheaper" edits them (ADR 0003).
  expect(content.criteria).toEqual({ city: "Austin, TX", status: "forSale", price: { max: 600000, priority: "must" } });
  expect(matchIds(content.homes)).toEqual([
    "7113-Lancret-Hill-Dr,-Austin,-TX-78745",
    "5309-Avenue-F,-Austin,-TX-78751",
    "1407-Manor-Rd,-Unit-12,-Austin,-TX-78722",
    "1913-Cedar-Ave,-Austin,-TX-78702",
    "2817-Wheless-Ln,-Austin,-TX-78723",
    "4217-Berkman-Dr,-Austin,-TX-78723",
    "6611-Shadywood-Dr,-Austin,-TX-78745",
  ]);
  expect(content.summary).toBe("7 of the 8 Austin, TX homes we checked meet all your criteria. 1 similar home:");
  expect(content.chips).toEqual([
    { label: "Austin, TX", priority: "must" },
    { label: "For sale", priority: "must" },
    { label: "Under $600k", priority: "must" },
  ]);
  // A search for sale reads only the sale listings, so it never spends a request on rentals.
  expect(rentCast.requests.map(({ url }) => url.pathname)).toEqual(["/v1/listings/sale"]);
});

test("a search with one Match says it meets all the criteria", async () => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "a rental over $2,000 a month",
      criteria: { city: "Austin, TX", status: "forRent", price: { min: 2000, priority: "must" } },
    },
  });

  expect((result.structuredContent as { summary: string }).summary).toBe(
    "1 of the 2 Austin, TX homes we checked meets all your criteria. 1 similar home:",
  );
});

test.each([
  ["a sale maximum", { status: "forSale", price: { max: 600000, priority: "must" } }, "Under $600k"],
  ["a sale range", { status: "forSale", price: { min: 400000, max: 650000, priority: "must" } }, "$400k–$650k"],
  ["a sale minimum in millions", { status: "forSale", price: { min: 1250000, priority: "must" } }, "Over $1.25M"],
  [
    "a sale maximum with no short form",
    { status: "forSale", price: { max: 598543, priority: "must" } },
    "Under $598,543",
  ],
  ["a rent maximum", { status: "forRent", price: { max: 2500, priority: "must" } }, "Under $2,500/mo"],
  ["a rent range", { status: "forRent", price: { min: 1500, max: 2500, priority: "must" } }, "$1,500–$2,500/mo"],
])("the price chip reads %s the way people say it", async (_, criteria, label) => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes in Austin", criteria: { city: "Austin, TX", ...criteria } },
  });

  expect((result.structuredContent as { chips: { label: string }[] }).chips.map((chip) => chip.label)).toEqual([
    "Austin, TX",
    criteria.status === "forSale" ? "For sale" : "For rent",
    label,
  ]);
});

test.each([
  ["at least 3 beds", { beds: { min: 3, priority: "must" } }, "3+ bd"],
  ["at most 2 beds", { beds: { max: 2, priority: "must" } }, "Up to 2 bd"],
  ["2 to 4 beds", { beds: { min: 2, max: 4, priority: "must" } }, "2–4 bd"],
  ["exactly 3 beds", { beds: { min: 3, max: 3, priority: "must" } }, "3 bd"],
  ["at least 2.5 baths", { baths: { min: 2.5, priority: "must" } }, "2.5+ ba"],
  ["a size range", { squareFeet: { min: 1500, max: 2000, priority: "must" } }, "1,500–2,000 sq ft"],
  [
    "three property types",
    { propertyTypes: { types: ["singleFamily", "townhouse", "condo"], priority: "must" } },
    "Single-family, townhouse or condo",
  ],
  ["three ZIPs", { zips: { codes: ["78704", "78745", "78702"], priority: "must" } }, "78704, 78745 or 78702"],
  ["a repeated ZIP once", { zips: { codes: ["78704", "78704"], priority: "must" } }, "78704"],
])("a chip reads %s the way people say it", async (_, criteria, label) => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes in Austin", criteria: { city: "Austin, TX", status: "forSale", ...criteria } },
  });

  expect((result.structuredContent as { chips: { label: string }[] }).chips.map((chip) => chip.label)).toContain(label);
});

test("a minimum of 0 beds or baths filters on nothing, so a Home whose count is unknown stays, with no chip", async () => {
  const [berkman] = listings.forSale as Record<string, unknown>[];
  const uncounted = { ...berkman, bedrooms: null, bathrooms: null };
  const rentCast = fakeRentCast({ sale: { body: [uncounted] }, rental: { body: [] } });
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "homes",
      criteria: {
        city: "Austin, TX",
        status: "forSale",
        beds: { min: 0, priority: "must" },
        baths: { min: 0, priority: "must" },
      },
    },
  });

  const content = result.structuredContent as { chips: { label: string }[]; homes: { id: string }[] };
  expect(matchIds(content.homes)).toEqual(["4217-Berkman-Dr,-Austin,-TX-78723"]);
  expect(content.chips.map(({ label }) => label)).toEqual(["Austin, TX", "For sale"]);
});

test.each([
  ["forSale", "For sale"],
  ["forRent", "For rent"],
])("a search with Status %s has the %s chip", async (status, label) => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes", criteria: { city: "Austin, TX", status } },
  });

  expect((result.structuredContent as { chips: unknown }).chips).toEqual([
    { label: "Austin, TX", priority: "must" },
    { label, priority: "must" },
  ]);
});

test("a city never cached is looked up, then fetched under its official spelling and served in the same search", async () => {
  const rentCast = fakeRentCast();
  const lookups = fakeCityLookups();
  const client = await connect({ provider: await liveProvider(rentCast), cities: cityLookup(lookups) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes for sale in san antonio", criteria: { city: "san antonio, tx", status: "forSale" } },
  });

  expect(result.isError).toBeFalsy();
  expect(lookups.requests.map((url) => url.searchParams.get("text"))).toEqual(["san antonio, tx"]);
  // RentCast's city and state are case-sensitive, so it gets the city as Geoapify spells it.
  expect(rentCast.requests.map(({ url }) => [url.searchParams.get("city"), url.searchParams.get("state")])).toEqual([
    ["San Antonio", "TX"],
  ]);
  expect(result.structuredContent).toMatchObject({
    city: "San Antonio, TX",
    summary: "8 of the 8 San Antonio, TX homes we checked meet all your criteria.",
  });
});

test("searches of a new city at once share its lookup and one RentCast request for each kind of listing", async () => {
  const rentCast = fakeRentCast();
  const lookups = fakeCityLookups();
  const client = await connect({ provider: await liveProvider(rentCast), cities: cityLookup(lookups) });
  const search = (status: string) =>
    client.callTool({ name: "search_homes", arguments: { query: "homes", criteria: { city: "Boise, ID", status } } });

  const results = await Promise.all([search("forSale"), search("forSale"), search("forRent"), search("forRent")]);

  expect(results.map(({ isError }) => isError)).toEqual([undefined, undefined, undefined, undefined]);
  expect(lookups.requests).toHaveLength(1);
  expect(rentCast.requests.map(({ url }) => url.pathname).sort()).toEqual([
    "/v1/listings/rental/long-term",
    "/v1/listings/sale",
  ]);
});

test("when the city lookup fails, the Homes still come back, and Everyday Places and commutes are Can't check", async () => {
  const lookups = fakeCityLookups();
  lookups.down.geoapify = true;
  const office = { name: "office", address: "100 Main St", maxMinutes: 25, priority: "must" };
  const client = await connect({
    cities: cityLookup(lookups),
    places: fakePlaces({ gym: 0.8 }),
    commutes: fakeCommutes({ office: 20 }),
  });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "homes near a gym, 25 min to my office",
      criteria: {
        city: "Austin, TX",
        status: "forSale",
        nearby: [{ kind: "gym", maxMiles: 1, priority: "must" }],
        commutes: [office],
      },
    },
  });

  expect(result.structuredContent).toMatchObject({ city: "Austin, TX", matches: 8 });
  const { chips } = result.structuredContent as { chips: unknown[] };
  expect(chips).toContainEqual({
    label: "Can't check: gym within 1 mi, not available right now",
    priority: "unchecked",
  });
  expect(chips).toContainEqual({
    label: "Can't check: ≤ 25 min to office, not available right now",
    priority: "unchecked",
  });
});

// The city lookup's edges, at the server (spec #98): Geoapify's recorded Austin result, changed one field at a time.
const [austinResult] = austinLookup.results;
const searchFor = (client: Client, city: string, extra: Record<string, unknown> = {}) =>
  client.callTool({
    name: "search_homes",
    arguments: { query: "homes", criteria: { city, status: "forSale", ...extra } },
  });

test.each([
  ["only a city of that name in another state", [{ ...austinResult, state_code: "MN" }]],
  ["a result that is no city", [{ ...austinResult, result_type: "postcode" }]],
])("a lookup that finds %s answers that there is no such city, and costs no RentCast request", async (_, results) => {
  const rentCast = fakeRentCast();
  const lookups = fakeCityLookups();
  lookups.instead.results = results;
  const client = await connect({ provider: await liveProvider(rentCast), cities: cityLookup(lookups) });

  const result = await searchFor(client, "Austin, TX");

  expect(result.structuredContent).toMatchObject({ summary: "No US city called Austin, TX. Check the spelling." });
  expect(rentCast.requests).toEqual([]);
});

test("a lookup keeps the first result in the state asked for, so a city of the same name elsewhere ranked first is passed over", async () => {
  const lookups = fakeCityLookups();
  lookups.instead.results = [
    { ...austinResult, city: "Kansas City", state_code: "MO" },
    { ...austinResult, city: "Kansas City", state_code: "KS" },
  ];
  const rentCast = fakeRentCast();
  const client = await connect({ provider: await liveProvider(rentCast), cities: cityLookup(lookups) });

  const result = await searchFor(client, "Kansas City, KS");

  expect(result.structuredContent).toMatchObject({ city: "Kansas City, KS" });
  expect(lookups.requests[0]?.searchParams.get("limit")).toBe("5");
  expect(rentCast.requests.map(({ url }) => url.searchParams.get("state"))).toEqual(["KS"]);
});

test("an answer from Geoapify that isn't JSON is a failed lookup: the Homes still come back", async () => {
  const lookups = fakeCityLookups();
  lookups.instead.raw = "<html>Bad gateway</html>";
  const client = await connect({ cities: cityLookup(lookups), places: fakePlaces({ gym: 0.8 }) });

  const result = await searchFor(client, "Austin, TX", { nearby: [{ kind: "gym", maxMiles: 1, priority: "must" }] });

  expect(result.structuredContent).toMatchObject({ city: "Austin, TX", matches: 8 });
  expect((result.structuredContent as { chips: unknown[] }).chips).toContainEqual({
    label: "Can't check: gym within 1 mi, not available right now",
    priority: "unchecked",
  });
});

test("a city is looked up once in any casing, and its saved answer serves every later search for 90 days", async () => {
  const lookups = fakeCityLookups();
  const cacheDir = mkdtempSync(join(tmpdir(), "cities-"));
  const first = await connect({ cities: cityLookup(lookups, cacheDir) });
  const restarted = await connect({ cities: cityLookup(lookups, cacheDir) });

  await searchFor(first, "austin, tx");
  await searchFor(first, "AUSTIN, TX");
  const later = await searchFor(restarted, "Austin, TX");

  expect(lookups.requests.map((url) => url.searchParams.get("text"))).toEqual(["austin, tx"]);
  expect(later.structuredContent).toMatchObject({ city: "Austin, TX" });
});

test("after 90 days the city is looked up again, and when that fails the old answer still finds its places", async () => {
  const lookups = fakeCityLookups();
  const cacheDir = mkdtempSync(join(tmpdir(), "cities-"));
  const lookupOn = (day: number) =>
    createCityLookup({
      geoapifyKey: "test-key",
      cacheDir,
      fetch: lookups.fetch,
      log: () => {},
      now: () => new Date(Date.UTC(2026, 0, 1 + day)),
    });
  const gym = { nearby: [{ kind: "gym", maxMiles: 1, priority: "must" }] };
  await searchFor(await connect({ cities: lookupOn(0) }), "Austin, TX");
  lookups.down.geoapify = true;

  const result = await searchFor(
    await connect({ cities: lookupOn(91), places: fakePlaces({ gym: 0.8 }) }),
    "Austin, TX",
    gym,
  );

  expect(lookups.requests).toHaveLength(2);
  expect((result.structuredContent as { chips: unknown[] }).chips).toContainEqual({
    label: "Gym within 1 mi",
    priority: "must",
  });
});

test("with no lookup to spell it, a city typed in lower case reaches RentCast with each word capitalized", async () => {
  const rentCast = fakeRentCast();
  const lookups = fakeCityLookups();
  lookups.down.geoapify = true;
  const client = await connect({ provider: await liveProvider(rentCast), cities: cityLookup(lookups) });

  const result = await searchFor(client, "san antonio, tx");

  expect(rentCast.requests.map(({ url }) => url.searchParams.get("city"))).toEqual(["San Antonio"]);
  expect(result.structuredContent).toMatchObject({ city: "San Antonio, TX" });
});

test("a city Geoapify doesn't know is named back to the person to check, and costs no RentCast request", async () => {
  const rentCast = fakeRentCast();
  const lookups = fakeCityLookups();
  const logged: LogEntry[] = [];
  const client = await connect({ provider: await liveProvider(rentCast), cities: cityLookup(lookups), logged });

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes in austn", criteria: { city: "Austn, TX", status: "forSale" } },
  });

  expect(result.isError).toBeFalsy();
  expect(result.content).toEqual([{ type: "text", text: "No US city called Austn, TX. Check the spelling." }]);
  expect(result.structuredContent).toMatchObject({ city: "Austn, TX", homes: [] });
  expect(lookups.requests).toHaveLength(1);
  expect(rentCast.requests).toEqual([]);
  expect(logged).toEqual([expect.objectContaining({ outcome: "cityNotFound", homes: 0 })]);
});

test.each([
  ["forSale", "for sale"],
  ["forRent", "for rent"],
] as const)(
  "a real city where RentCast lists no homes %s says so, rather than that none match",
  async (status, words) => {
    const rentCast = fakeRentCast({ sale: { body: [], total: 0 }, rental: { body: [], total: 0 } });
    const logged: LogEntry[] = [];
    const client = await connect({ provider: await liveProvider(rentCast), logged });

    const result = await client.callTool({
      name: "search_homes",
      arguments: { query: "homes in marfa", criteria: { city: "Marfa, TX", status } },
    });

    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([{ type: "text", text: `RentCast lists no homes ${words} in Marfa, TX.` }]);
    expect(result.structuredContent).toMatchObject({ city: "Marfa, TX", homes: [] });
    expect(rentCast.requests).toHaveLength(1);
    expect(logged).toEqual([expect.objectContaining({ outcome: "noListings", homes: 0 })]);

    // The empty answer is a Snapshot like any other, so asking again within 14 days costs nothing.
    const again = await client.callTool({
      name: "search_homes",
      arguments: { query: "homes in marfa", criteria: { city: "Marfa, TX", status } },
    });
    expect(again.content).toEqual(result.content);
    expect(rentCast.requests).toHaveLength(1);
  },
);

test.each([
  ["no city", { status: "forSale" }],
  ["an empty city", { city: "", status: "forSale" }],
])(
  "search_homes given %s tells ChatGPT to pass the city and its state or ask, and fetches nothing",
  async (_, criteria) => {
    const rentCast = fakeRentCast();
    const lookups = fakeCityLookups();
    const logged: LogEntry[] = [];
    const client = await connect({ provider: await liveProvider(rentCast), cities: cityLookup(lookups), logged });

    const result = await client.callTool({ name: "search_homes", arguments: { query: "3 bed under $600k", criteria } });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([
      {
        type: "text",
        text: "criteria.city is missing: pass the US city the person named, with its two-letter state, as 'City, ST', or ask them which city and state they mean.",
      },
    ]);
    expect(rentCast.requests).toEqual([]);
    expect(lookups.requests).toEqual([]);
    expect(logged).toEqual([expect.objectContaining({ outcome: "askedForCity", source: null, homes: 0 })]);
    expect(JSON.stringify(logged)).not.toContain("600k");
  },
);

test("search_homes shows the 10 newest listed Homes, one per property, and counts every Home it checked", async () => {
  const [berkman] = listings.forSale as Record<string, unknown>[];
  const newest = { ...berkman, id: "100-Newest-St,-Austin,-TX-78701", listedDate: "2026-12-20T00:00:00.000Z" };
  const older = { ...berkman, id: "300-Older-St,-Austin,-TX-78701", listedDate: "2026-10-01T00:00:00.000Z" };
  const undated = { ...berkman, id: "200-Undated-St,-Austin,-TX-78701", listedDate: null };
  // The same property again, seen more recently at a lower price, so that record is the one kept.
  const berkmanAgain = { ...berkman, price: 575000, lastSeenDate: "2026-12-18T00:00:00.000Z" };
  const rentCast = fakeRentCast({ sale: { body: [...listings.forSale, newest, older, undated, berkmanAgain] } });
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool(austin);

  const { homes, summary } = result.structuredContent as {
    homes: { id: string; price: { dollars: number } }[];
    summary: string;
  };
  // By listed date: the undated record falls past the 10th place.
  expect(homes.map(({ id }) => id)).toEqual([
    "100-Newest-St,-Austin,-TX-78701",
    "3109-Govalle-Ave,-Austin,-TX-78702",
    "7113-Lancret-Hill-Dr,-Austin,-TX-78745",
    "5309-Avenue-F,-Austin,-TX-78751",
    "1407-Manor-Rd,-Unit-12,-Austin,-TX-78722",
    "1913-Cedar-Ave,-Austin,-TX-78702",
    "2817-Wheless-Ln,-Austin,-TX-78723",
    "4217-Berkman-Dr,-Austin,-TX-78723",
    "6611-Shadywood-Dr,-Austin,-TX-78745",
    "300-Older-St,-Austin,-TX-78701",
  ]);
  expect(homes.find(({ id }) => id === berkman?.id)?.price.dollars).toBe(575000);
  // The 8 fixtures, the newest, the older and the undated record: Berkman counts once.
  expect(summary).toBe("11 matches in Austin, TX, from all 11 of the city's listings.");
});

test("search_homes tells the model what it applied, and says so when a Snapshot is only a Sample of the city", async () => {
  const complete = await connect({ provider: await liveProvider(fakeRentCast({ sale: { body: tenForSale } })) });
  const sampled = await connect({
    // Its second page fails, so only the first page's Listings are searched.
    provider: await liveProvider(fakeRentCast({ sale: { body: tenForSale, total: 1234, failAt: [500] } })),
  });
  const search = {
    name: "search_homes",
    arguments: { query: "homes", criteria: { city: "Austin, TX", status: "forSale" } },
  };

  const fromComplete = await complete.callTool(search);
  const fromSample = await sampled.callTool(search);

  expect(fromComplete.content).toEqual([
    {
      type: "text",
      text: "10 matches in Austin, TX, from all 10 of the city's listings. " + austinSaleTail,
    },
  ]);
  expect(fromSample.content).toEqual([
    {
      type: "text",
      text: "10 matches in Austin, TX, from 10 of the city's 1,234 listings. " + austinSaleTail,
    },
  ]);
  expect(fromSample.structuredContent).toMatchObject({
    summary: "10 matches in Austin, TX, from 10 of the city's 1,234 listings.",
  });
});

test.each([
  ["live fetching is off", { apiKey: "test-key", live: false }],
  ["there is no API key", { apiKey: undefined, live: true }],
])("a city with no Snapshot is reported as not cached yet, and nothing is fetched, when %s", async (_, settings) => {
  const rentCast = fakeRentCast();
  const provider = createRentCastProvider({ cacheDir: await emptyCacheDir(), fetch: rentCast.fetch, ...settings });
  const logged: LogEntry[] = [];
  const client = await connect({ provider, logged });

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "a home near a park", criteria: { city: "San Francisco, CA", status: "forSale" } },
  });

  expect(result.isError).toBeFalsy();
  expect(result.content).toEqual([
    { type: "text", text: "San Francisco, CA listings aren't available yet, so there are no homes to show." },
  ]);
  expect(result.structuredContent).toMatchObject({ city: "San Francisco, CA", homes: [] });
  expect(rentCast.requests).toEqual([]);
  expect(logged).toEqual([expect.objectContaining({ outcome: "notCached", source: null, homes: 0 })]);
  expect(JSON.stringify(logged)).not.toContain("park");
});

test("a city with no Snapshot still gives the Results Panel the search's chips, so the person can fix it there", async () => {
  const provider = createRentCastProvider({
    cacheDir: await emptyCacheDir(),
    fetch: fakeRentCast().fetch,
    apiKey: undefined,
    live: false,
  });
  const client = await connect({ provider });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "a charming 2+ bed for rent in San Francisco",
      criteria: { city: "San Francisco, CA", status: "forRent", beds: { min: 2, priority: "must" } },
      uncheckedRequests: ["charming"],
    },
  });

  expect((result.structuredContent as { chips: unknown[] }).chips).toEqual([
    { label: "San Francisco, CA", priority: "must" },
    { label: "For rent", priority: "must" },
    { label: "2+ bd", priority: "must" },
    { label: "Can't check: charming", priority: "unchecked" },
  ]);
});

// The Results Panel's title: the must-have Property Types (or Homes), the Status and the city only, the owner's decision
// in #71; the chips show every other Criterion.
test.each([
  ["for sale with no other Criteria", { status: "forSale" }, "Homes for sale in Austin, TX"],
  ["for rent with no other Criteria", { status: "forRent" }, "Homes for rent in Austin, TX"],
  [
    "beds and a sale price",
    { status: "forSale", beds: { min: 3, priority: "must" }, price: { max: 600000, priority: "must" } },
    "Homes for sale in Austin, TX",
  ],
  [
    "an exact bed count and a rent minimum",
    { status: "forRent", beds: { min: 1, max: 1, priority: "must" }, price: { min: 2000, priority: "must" } },
    "Homes for rent in Austin, TX",
  ],
  [
    "every kind of must-have",
    {
      status: "forSale",
      beds: { min: 3, priority: "must" },
      baths: { min: 2, priority: "must" },
      squareFeet: { min: 1500, priority: "must" },
      propertyTypes: { types: ["townhouse", "condo"], priority: "must" },
      zips: { codes: ["78704", "78703"], priority: "must" },
      price: { min: 400000, max: 650000, priority: "must" },
    },
    "Townhouses or condos for sale in Austin, TX",
  ],
  [
    "a rent range, a bath maximum and a size range",
    {
      status: "forRent",
      baths: { max: 1, priority: "must" },
      squareFeet: { min: 500, max: 900, priority: "must" },
      price: { min: 1500, max: 2500, priority: "must" },
    },
    "Homes for rent in Austin, TX",
  ],
  [
    "a maximum after the first size, in lower case mid-sentence",
    { status: "forSale", beds: { min: 3, priority: "must" }, baths: { max: 2, priority: "must" } },
    "Homes for sale in Austin, TX",
  ],
  [
    "single-family homes or land",
    { status: "forSale", propertyTypes: { types: ["singleFamily", "land"], priority: "must" } },
    "Single-family homes or land for sale in Austin, TX",
  ],
  [
    "only nice-to-haves and a wish, which rank Homes but never decide a Match",
    {
      status: "forSale",
      beds: { min: 3, priority: "must", ideally: { min: 4, max: 4 } },
      price: { max: 600000, priority: "nice" },
      propertyTypes: { types: ["townhouse"], priority: "nice" },
      zips: { codes: ["78704"], priority: "nice" },
    },
    "Homes for sale in Austin, TX",
  ],
])("the result's title reads %s as the Results Panel shows it", async (_, criteria, title) => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes in Austin", criteria: { city: "Austin, TX", ...criteria } },
  });

  expect(result.isError).toBeFalsy();
  expect((result.structuredContent as { title: unknown }).title).toBe(title);
});

test("a result carries its title with its count of Matches and Similar Homes, for sale and for rent", async () => {
  const client = await connect();
  const search = async (query: string, criteria: Record<string, unknown>) =>
    (
      await client.callTool({
        name: "search_homes",
        arguments: { query, criteria: { city: "Austin, TX", ...criteria } },
      })
    ).structuredContent as { title: string; matches: number; similar: number };

  const sale = await search("homes for sale in Austin under $600k", {
    status: "forSale",
    price: { max: 600000, priority: "must" },
  });
  const rent = await search("a rental over $2,000 a month", {
    status: "forRent",
    price: { min: 2000, priority: "must" },
  });

  // The same fake data as the count lines "7 of the 8 … 1 similar home" and "1 of the 2 … 1 similar home".
  expect({ title: sale.title, matches: sale.matches, similar: sale.similar }).toEqual({
    title: "Homes for sale in Austin, TX",
    matches: 7,
    similar: 1,
  });
  expect({ title: rent.title, matches: rent.matches, similar: rent.similar }).toEqual({
    title: "Homes for rent in Austin, TX",
    matches: 1,
    similar: 1,
  });
});

test.each([
  [
    "a city that isn't cached",
    "Homes for rent in San Francisco, CA",
    { query: "homes", criteria: { city: "San Francisco, CA", status: "forRent" } },
  ],
  [
    "a city Geoapify doesn't know",
    "Homes for sale in Austn, TX",
    { query: "homes in austn", criteria: { city: "Austn, TX", status: "forSale" } },
  ],
])("%s has the title %j, and no note since nothing was checked", async (_, title, args) => {
  const provider = createRentCastProvider({
    cacheDir: await emptyCacheDir(),
    fetch: fakeRentCast().fetch,
    apiKey: undefined,
    live: false,
  });
  const client = await connect({ provider });

  const result = await client.callTool({ name: "search_homes", arguments: args });

  expect(result.structuredContent).toMatchObject({ title, note: null });
});

// The note under the Results Panel's grid (ticket #51): the coverage and the age the count line gives today.
test.each([
  ["every Listing of the city", { body: tenForSale }, "From all 10 of Austin's listings."],
  [
    "only part of the city's Listings",
    { body: tenForSale, total: 1234, failAt: [500] },
    "From 10 of Austin's 1,234 listings.",
  ],
])("the note under the grid says the search checked %s", async (_, sale, note) => {
  const client = await connect({ provider: await liveProvider(fakeRentCast({ sale })) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes", criteria: { city: "Austin, TX", status: "forSale" } },
  });

  expect((result.structuredContent as { note: unknown }).note).toBe(note);
});

test("a fetched Snapshot is saved in the repo's API cache format and serves later servers with live fetching off", async () => {
  const cacheDir = await emptyCacheDir();
  const filler = createRentCastProvider({
    cacheDir,
    apiKey: "test-key",
    live: true,
    fetch: fakeRentCast({ sale: { body: listings.forSale, total: 1234 } }).fetch,
    now: () => new Date("2026-12-25T09:30:00.000Z"),
  });
  await (await connect({ provider: filler })).callTool({
    name: "search_homes",
    arguments: { query: "x", criteria: { city: "Austin, TX", status: "forSale" } },
  });
  const offline = fakeRentCast();
  const later = createRentCastProvider({ cacheDir, apiKey: "test-key", live: false, fetch: offline.fetch });

  const result = await (await connect({ provider: later })).callTool({
    name: "search_homes",
    arguments: { query: "homes", criteria: { city: "Austin, TX", status: "forSale" } },
  });

  expect((result.structuredContent as { homes: unknown[] }).homes).toHaveLength(8);
  expect(offline.requests).toEqual([]);
  // The cache file contract from CLAUDE.md (External APIs), which the fill script and the running app share.
  const folder = join(cacheDir, "rentcast");
  const files = await readdir(folder);
  expect(files).toHaveLength(1);
  const saved = await Promise.all(files.map(async (file) => JSON.parse(await readFile(join(folder, file), "utf8"))));
  expect(saved).toContainEqual({
    request: {
      method: "GET",
      url: "https://api.rentcast.io/v1/listings/sale?city=Austin&state=TX&status=Active&limit=500&includeTotalCount=true",
    },
    fetchedAt: "2026-12-25T09:30:00.000Z",
    total: 1234,
    // Every page of the city in one list: here its later two pages came back empty.
    body: listings.forSale,
    complete: true,
  });
  expect(files.every((file) => /^[0-9a-f]{64}\.json$/.test(file))).toBe(true);
  expect(JSON.stringify(saved)).not.toContain("test-key");
});

test.each([
  ["refuses the request", { body: { message: "Too many requests" }, status: 429 }, "RentCast answered 429"],
  ["leaves out the total", { body: [], total: null }, "RentCast's answer"],
  ["answers with something other than a list", { body: { message: "moved" } }, "RentCast's answer"],
])(
  "a live search where RentCast %s says the city is unavailable, logs why, and saves nothing",
  async (_, served, error) => {
    const cacheDir = await emptyCacheDir();
    const rentCast = fakeRentCast({ sale: served, rental: served });
    const provider = createRentCastProvider({ cacheDir, apiKey: "test-key", live: true, fetch: rentCast.fetch });
    const logged: LogEntry[] = [];
    const client = await connect({ provider, logged });
    const search = {
      name: "search_homes",
      arguments: { query: "homes", criteria: { city: "Austin, TX", status: "forSale" } },
    };

    const result = await client.callTool(search);
    const again = await client.callTool(search);

    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([
      {
        type: "text",
        text: "Austin, TX listings can't be loaded right now, so there are no homes to show.",
      },
    ]);
    expect(logged[0]).toMatchObject({
      outcome: "unavailable",
      errors: [expect.stringContaining(error)],
      durationMs: expect.any(Number),
    });
    expect(again.isError).toBeFalsy();
    const saved = await readdir(join(cacheDir, "rentcast")).catch(() => []);
    expect(saved).toEqual([]);
  },
);

test.each([
  [
    "forSale",
    8,
    "https://api.rentcast.io/v1/listings/sale?city=Austin&state=TX&status=Active&limit=500&includeTotalCount=true",
  ],
  [
    "forRent",
    2,
    "https://api.rentcast.io/v1/listings/rental/long-term?city=Austin&state=TX&status=Active&limit=500&includeTotalCount=true",
  ],
])(
  "the first live search for %s fetches one whole-city request of its listing kind only, and a repeat fetches nothing",
  async (status, count, url) => {
    const rentCast = fakeRentCast();
    const client = await connect({ provider: await liveProvider(rentCast) });
    const search = {
      name: "search_homes",
      arguments: { query: "a home with a yard", criteria: { city: "Austin, TX", status } },
    };

    const first = await client.callTool(search);
    const repeat = await client.callTool(search);

    expect(first.isError).toBeFalsy();
    expect((first.structuredContent as { homes: unknown[] }).homes).toHaveLength(count);
    expect(repeat.structuredContent).toEqual(first.structuredContent);
    expect(rentCast.requests.map(({ url }) => url.href)).toEqual([url]);
    expect(rentCast.requests.map(({ headers }) => headers.get("X-Api-Key"))).toEqual(["test-key"]);
  },
);

test("search_homes returns rentals for rent at a monthly price, with unknown facts as null", async () => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes to rent in Austin", criteria: { city: "Austin, TX", status: "forRent" } },
  });

  const { homes } = result._meta as { homes: unknown[] };
  expect(homes).toContainEqual({
    id: "907-W-Annie-St,-Unit-4,-Austin,-TX-78704",
    status: "forRent",
    propertyType: "apartment",
    listedDate: "2026-12-10T00:00:00.000Z",
    price: { dollars: 1450, per: "month" },
    beds: 1,
    baths: 1,
    squareFeet: null,
    address: { line: "907 W Annie St, Unit 4", city: "Austin", state: "TX", zip: "78704" },
    location: { lat: 30.24987, lng: -97.76102 },
    photoUrl: null,
    mapUrl: null,
    detailsUrl: "https://www.zillow.com/homes/907-W-Annie-St-Unit-4-Austin-TX-78704_rb/",
    matchReasons: ["✓ For rent in Austin, TX"],
    similar: false,
  });
  expect(homes).toContainEqual({
    id: "2013-Arborside-Dr,-Austin,-TX-78754",
    status: "forRent",
    propertyType: "singleFamily",
    listedDate: "2026-12-03T00:00:00.000Z",
    price: { dollars: 2200, per: "month" },
    beds: 3,
    baths: 2.5,
    squareFeet: 1878,
    address: { line: "2013 Arborside Dr", city: "Austin", state: "TX", zip: "78754" },
    location: { lat: 30.35127, lng: -97.63391 },
    photoUrl: null,
    mapUrl: null,
    detailsUrl: "https://www.zillow.com/homes/2013-Arborside-Dr-Austin-TX-78754_rb/",
    matchReasons: ["✓ For rent in Austin, TX"],
    similar: false,
  });
});

// Real records (realAustin), served one at a time so the Home under test is the only one returned.
const realRecord = (id: string) =>
  [...realAustin.forSale, ...realAustin.forRent].find((record) => (record as { id: string }).id === id);

test.each([
  ["Single Family", "1002-Walter-St,-Austin,-TX-78702", "sale", "singleFamily", "2025-08-19T00:00:00.000Z"],
  ["Condo", "1000-W-26th-St,-Apt-208,-Austin,-TX-78705", "sale", "condo", "2026-12-24T00:00:00.000Z"],
  ["Townhouse", "1008-Brickell-Loop,-Unit-A,-Austin,-TX-78744", "sale", "townhouse", "2026-12-23T00:00:00.000Z"],
  ["Multi-Family", "10608-Plains-Trl,-Unit-B,-Austin,-TX-78758", "sale", "multiFamily", "2025-05-01T00:00:00.000Z"],
  ["Manufactured", "12609-Dessau-Rd,-Lot-158,-Austin,-TX-78754", "sale", "manufactured", "2025-01-09T00:00:00.000Z"],
  ["Land", "10002-Highway-Fm-969-Rd,-Austin,-TX-78724", "sale", "land", "2025-10-21T00:00:00.000Z"],
  ["Apartment", "1010-W-23rd-St,-Apt-10,-Austin,-TX-78705", "rental", "apartment", "2026-12-24T00:00:00.000Z"],
])(
  "search_homes returns a RentCast %s listing, asked for by its property type, with its listed date",
  async (_, id, kind, propertyType, listedDate) => {
    const served = { body: [realRecord(id)] };
    const empty = { body: [] };
    const rentCast = fakeRentCast(kind === "sale" ? { sale: served, rental: empty } : { sale: empty, rental: served });
    const client = await connect({ provider: await liveProvider(rentCast) });

    const result = await client.callTool({
      name: "search_homes",
      arguments: {
        query: "homes",
        criteria: {
          city: "Austin, TX",
          status: kind === "sale" ? "forSale" : "forRent",
          propertyTypes: { types: [propertyType], priority: "must" },
        },
      },
    });

    expect((result._meta as { homes: unknown[] }).homes).toEqual([
      expect.objectContaining({ id, propertyType, listedDate }),
    ]);
  },
);

test.each([
  ["a property type RentCast added later", { propertyType: "Houseboat" }, { propertyType: null }],
  ["no property type", { propertyType: undefined }, { propertyType: null }],
  ["a property type that isn't text", { propertyType: 7 }, { propertyType: null }],
  ["no listed date", { listedDate: undefined }, { listedDate: null }],
  ["an unreadable listed date", { listedDate: "soon" }, { listedDate: null }],
])("a listing with %s is still returned, with that fact unknown", async (_, change, unknown) => {
  const record = { ...(realRecord("1002-Walter-St,-Austin,-TX-78702") as Record<string, unknown>), ...change };
  const rentCast = fakeRentCast({ sale: { body: [record] }, rental: { body: [] } });
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool(austin);

  expect((result._meta as { homes: unknown[] }).homes).toEqual([
    expect.objectContaining({ id: "1002-Walter-St,-Austin,-TX-78702", ...unknown }),
  ]);
});

test("search_homes is advertised as a read-only tool that reaches real listings and shows the home cards widget", async () => {
  const client = await connect();

  const { tools } = await client.listTools();

  // The tools after the map's are the widget's own, which the model never sees (ADR 0004, spec #49).
  expect(tools.map((tool) => tool.name)).toEqual([
    "search_homes",
    "show_results_map",
    "refine_search",
    "more_homes",
    "is_newest_search",
    "open_home",
    "zillow_listing",
  ]);
  const visibility = ({ _meta }: { _meta?: unknown }) =>
    (_meta as { ui?: { visibility?: string[] } } | undefined)?.ui?.visibility;
  expect(tools.slice(2).map(visibility)).toEqual([["app"], ["app"], ["app"], ["app"], ["app"]]);
  expect(tools[0]?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: true });
  expect(tools[0]?.description).toContain(
    "Any US city works: pass the one the person names as criteria.city, as 'City, ST' with its two-letter state.",
  );
  // ChatGPT turns vague words into Criteria the app can filter on, by its own judgment, and the chips show the result.
  expect(tools[0]?.description).toContain(
    "Translate vague or undefined words into criteria the app can filter on, by your own judgment",
  );
  expect(tools[0]?.description).toContain(
    "a neighborhood, street or area the person names becomes the ZIP codes that cover it, in whichever city they search",
  );
  // Fair housing (FOLLOWUPS row 18): the person's own household may shape the home as nice-to-haves only, and who
  // lives nearby is never a Criterion or an Unchecked Request.
  expect(tools[0]?.description).toContain(
    "The person's own household needs ('a family with young kids', 'I work from home') may become nice-to-haves about the home itself",
  );
  expect(tools[0]?.description).toContain("never must-haves");
  expect(tools[0]?.description).toContain(
    "Never turn words about who lives nearby (other families, ages, religion, race, disability and the like) into criteria or uncheckedRequests",
  );
  expect(tools[0]?.description).toContain(
    "priority nice when they would like it, however they phrase it ('ideally', 'I'd love', 'bonus if', 'if possible')",
  );
  expect(tools[0]?.description).toContain("City and status are always must-haves.");
  // The panel calls them Required and Preferred, so the chat uses the same words.
  expect(tools[0]?.description).toContain(
    "When you talk to the person, call a must-have required and a nice-to-have preferred, as the panel does.",
  );
  expect(tools[0]?.description).toContain("Pass what no criterion can express as uncheckedRequests");
  // A reason explains a price ChatGPT worked out; it never stands in for one.
  expect(tools[0]?.description).toContain("A mismatchReason explains a price; it never replaces one");
  // The query check's way out, for a difference ChatGPT made on purpose.
  expect(tools[0]?.description).toContain(
    "When the tool says the criteria disagree with a number the person stated, correct them; if the difference is on purpose",
  );
  // A refinement re-sends the Unchecked Requests too, so their chips never silently drop out.
  expect(tools[0]?.description).toContain("pass the criteria and uncheckedRequests every time");
  // A wish beside a need on the same fact goes in that criterion's ideally, for every kind of criterion.
  expect(tools[0]?.description).toContain(
    "When one fact has both a need and a wish, pass the need with priority must and the wish as its ideally",
  );
  expect(tools[0]?.description).not.toContain("the wish as an uncheckedRequest");
  // Counts read as said: a bare number is exact, and only words like "at least" make it a minimum.
  expect(tools[0]?.description).toContain("a bare number is exact ('1 bed' is beds.min 1 and beds.max 1)");
  expect(tools[0]?.description).toContain("'at least', 'or more' or '3+' sets only min");
  expect(tools[0]?.inputSchema.properties?.criteria).toMatchObject({
    type: "object",
    properties: { city: { type: "string" }, status: { enum: ["forSale", "forRent"] } },
  });
  // Every search has one Status: the person's words, then the price against $25,000, then for sale (ADR 0005).
  expect(tools[0]?.description).toContain(
    "criteria.status is forSale or forRent, never both: the person's words decide ('rent', 'lease' or 'a month' " +
      "mean forRent; 'buy', 'for sale' or 'mortgage' mean forSale and win over 'a month'), otherwise the price ($25,000 or " +
      "more is forSale, less is forRent), otherwise forSale.",
  );
  expect(await widgetUri(client)).toMatch(/^ui:\/\/widget\/home-cards-[0-9a-f]{12}\.html$/);
});

test("the home cards widget is served as an MCP Apps resource", async () => {
  const client = await connect();

  const uri = await widgetUri(client);

  const { contents } = await client.readResource({ uri });

  expect(contents).toEqual([
    expect.objectContaining({
      uri,
      mimeType: "text/html;profile=mcp-app",
      text: "<!doctype html><div id=root></div>",
    }),
  ]);
});

test.each([
  [
    "Status either",
    { status: "either" },
    "criteria.status is forSale or forRent, never both: the person's words decide ('rent', 'lease' or 'a month' " +
      "mean forRent; 'buy', 'for sale' or 'mortgage' mean forSale and win over 'a month'), otherwise the price ($25,000 or " +
      "more is forSale, less is forRent), otherwise forSale.",
  ],
  [
    "a minimum price above the maximum",
    { status: "forSale", price: { min: 700000, max: 600000, priority: "must" } },
    "price.min must be at most",
  ],
  ["no Status", {}, "status"],
  ["a Status it doesn't know", { status: "sold" }, "status"],
  ["a price that isn't positive", { status: "forRent", price: { max: 0, priority: "must" } }, "price"],
  // A chip shows whole dollars, so a fractional limit would filter on a number the card never states.
  ["a price with cents", { status: "forSale", price: { max: 599999.5, priority: "must" } }, "whole dollars"],
  ["a ZIP that isn't 5 digits", { status: "forSale", zips: { codes: ["7870"], priority: "must" } }, "must be 5 digits"],
  [
    "11 ZIPs",
    { status: "forSale", zips: { codes: Array.from({ length: 11 }, (_, i) => `787${10 + i}`), priority: "must" } },
    "at most 10 ZIPs",
  ],
  [
    "more beds as the minimum than the maximum",
    { status: "forSale", beds: { min: 4, max: 3, priority: "must" } },
    "beds.min must be at most",
  ],
  ["a range without a priority", { status: "forSale", beds: { min: 3 } }, "priority"],
  [
    "a wish on a nice-to-have",
    { status: "forSale", beds: { min: 3, priority: "nice", ideally: { min: 4 } } },
    "beds.ideally needs priority must",
  ],
  [
    "a wish whose minimum is above its maximum",
    { status: "forSale", beds: { min: 3, priority: "must", ideally: { min: 5, max: 4 } } },
    "beds.ideally.min must be at most",
  ],
  [
    "a wished price above the need's maximum",
    { status: "forSale", price: { max: 500000, priority: "must", ideally: { max: 600000 } } },
    "price.ideally must lie within criteria.price",
  ],
  [
    "a wish outside its need",
    { status: "forSale", squareFeet: { min: 2000, priority: "must", ideally: { min: 1500 } } },
    "squareFeet.ideally must lie within criteria.squareFeet",
  ],
  [
    "a wished ZIP that isn't one of the ZIPs",
    { status: "forSale", zips: { codes: ["78704"], priority: "must", ideally: { codes: ["78745"] } } },
    "zips.ideally must lie within criteria.zips",
  ],
  [
    "a wished property type that isn't one of the types",
    { status: "forSale", propertyTypes: { types: ["condo"], priority: "must", ideally: { types: ["townhouse"] } } },
    "propertyTypes.ideally must lie within criteria.propertyTypes",
  ],
  ["a quarter bath", { status: "forSale", baths: { min: 2.25, priority: "must" } }, "whole or half baths"],
  [
    "a property type it doesn't know",
    { status: "forSale", propertyTypes: { types: ["castle"], priority: "must" } },
    "propertyTypes",
  ],
])(
  "search_homes rejects Criteria with %s, with an error the model can act on, and fetches nothing",
  async (_, criteria, message) => {
    const rentCast = fakeRentCast();
    const client = await connect({ provider: await liveProvider(rentCast) });

    const result = await client.callTool({
      name: "search_homes",
      arguments: { query: "homes in Austin", criteria: { city: "Austin, TX", ...criteria } },
    });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain(message);
    expect(rentCast.requests).toEqual([]);
  },
);

test.each([
  ["six of them", ["a", "b", "c", "d", "e", "f"], "at most 5"],
  ["one over 60 characters", ["x".repeat(61)], "at most 60 characters"],
  ["an empty one", ["  "], "uncheckedRequests"],
])("search_homes rejects Unchecked Requests with %s, and fetches nothing", async (_, uncheckedRequests, message) => {
  const rentCast = fakeRentCast();
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes in Austin", criteria: { city: "Austin, TX", status: "forSale" }, uncheckedRequests },
  });

  expect(result.isError).toBe(true);
  expect(JSON.stringify(result.content)).toContain(message);
  expect(rentCast.requests).toEqual([]);
});

test.each([
  ["empty", ""],
  ["over 500 characters", "a".repeat(501)],
])("search_homes rejects a request that is %s with an error the model can act on", async (_, query) => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query, criteria: { city: "Austin, TX", status: "forSale" } },
  });

  expect(result.isError).toBe(true);
  expect(JSON.stringify(result.content)).toContain("1 to 500 characters");
});

test.each([
  ["a state rather than a city", "Texas"],
  ["a city without its state", "Austin"],
  ["a state with no comma before it", "austin tx"],
  ["a state that doesn't exist", "Springfield, XX"],
])(
  "search_homes sends Criteria naming %s back to ChatGPT to fill the state in, and fetches nothing",
  async (_, city) => {
    const rentCast = fakeRentCast();
    const lookups = fakeCityLookups();
    const client = await connect({ provider: await liveProvider(rentCast), cities: cityLookup(lookups) });

    const result = await client.callTool({
      name: "search_homes",
      arguments: { query: "homes near downtown", criteria: { city, status: "forSale" } },
    });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain(
      "criteria.city must be a US city and its two-letter state, as 'City, ST': fill the state in from the person's words, or ask them which state they mean.",
    );
    expect(rentCast.requests).toEqual([]);
    expect(lookups.requests).toEqual([]);
  },
);

test("no tool's text names a city, a neighborhood or an address in one, so ChatGPT searches any US city alike", async () => {
  const client = await connect();

  const { tools } = await client.listTools();

  // The names the tool text held before any city could be searched (roadmap #17).
  const text = JSON.stringify(tools.map(({ description, inputSchema }) => ({ description, inputSchema })));
  for (const name of ["Austin", "San Francisco", "Domain", "UT ", "Congress", "78758", "78759"]) {
    expect(text).not.toContain(name);
  }
});

test("search_homes skips each Listing missing its id, address, price or status, counts them, and returns every valid Home", async () => {
  const logged: LogEntry[] = [];
  // A real fixture record with exactly one required field removed, so each rule is proved on its own.
  const without = (field: string) => {
    const record: Record<string, unknown> = {
      ...(listings.forSale as Record<string, unknown>[])[0],
      id: `bad-${field}`,
    };
    delete record[field];
    return record;
  };
  const badRecords = ["id", "addressLine1", "price", "status"].map(without);
  const rentCast = fakeRentCast({ sale: { body: [...listings.forSale, ...badRecords] } });
  const client = await connect({ provider: await liveProvider(rentCast), logged });

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes", criteria: { city: "Austin, TX", status: "forSale" } },
  });

  expect(result.isError).toBeFalsy();
  const { homes, summary } = result.structuredContent as { homes: { id: string }[]; summary: string };
  expect(summary).toBe("8 of the 8 Austin, TX homes we checked meet all your criteria.");
  expect(homes.map(({ id }) => id).filter((id) => id.startsWith("bad-"))).toEqual([]);
  expect(logged).toEqual([
    expect.objectContaining({
      event: "search_homes",
      homes: 8,
      skipped: 4,
      skippedFields: ["addressLine1", "id", "price", "status"],
    }),
  ]);
});

test("each search_homes call is logged with counts and timing, never with the request", async () => {
  const logged: LogEntry[] = [];
  const client = await connect({ logged });
  const request = "quiet street near Zilker Park for my family";

  await client.callTool({
    name: "search_homes",
    arguments: { query: request, criteria: { city: "Austin, TX", status: "forSale" } },
  });

  expect(logged).toEqual([
    {
      event: "search_homes",
      outcome: "results",
      source: "live",
      ageDays: 0,
      requestsUsed: 1,
      homes: 8,
      matches: 8,
      similar: 0,
      ids: { user: false, conversation: false },
      metaKeys: [],
      skipped: 0,
      skippedFields: [],
      durationMs: expect.any(Number),
    },
  ]);
  expect(JSON.stringify(logged)).not.toContain("Zilker");
});

test.each([
  ["both ids", { "openai/subject": "user-7f3a", "openai/session": "chat-91c2" }, { user: true, conversation: true }],
  ["only the user id", { "openai/subject": "user-7f3a" }, { user: true, conversation: false }],
  [
    "an empty conversation id",
    { "openai/subject": "user-7f3a", "openai/session": "" },
    { user: true, conversation: false },
  ],
  ["ids that aren't text", { "openai/subject": 7, "openai/session": {} }, { user: false, conversation: false }],
])("a call with %s logs which ids ChatGPT sent, never their values", async (_, meta, ids) => {
  const logged: LogEntry[] = [];
  const client = await connect({ logged });

  await client.callTool({ name: "search_homes", arguments: austin.arguments, _meta: meta });

  // The key names, never the values, so a missing id is told apart from one sent under another name.
  expect(logged).toEqual([expect.objectContaining({ outcome: "results", ids, metaKeys: Object.keys(meta).sort() })]);
  expect(JSON.stringify(logged)).not.toContain("user-7f3a");
  expect(JSON.stringify(logged)).not.toContain("chat-91c2");
});

// Freshness, the request cap and failures (ticket #13). Austin is filled on day 0; each test moves its own clock.
const DAY = 24 * 60 * 60 * 1000;
const day0 = new Date("2026-12-01T09:00:00.000Z");
const onDay = (days: number) => () => new Date(day0.getTime() + days * DAY);
const down = { body: { message: "Service unavailable" }, status: 503 };
// What the tool text adds after the line for an Austin search for sale on the fake data: the Criteria, the headline
// and the reply rule. Prices per square foot of the six single-family homes run from $302 to $363, median $335.60, so
// none stands out 15% below it, and the headline is the 8 Matches' price range.
const austinSaleTail =
  "Criteria: Austin, TX; For sale. Headline: Matches for sale run from $449k to $615k. Reply in at most three " +
  "sentences: what was found, what couldn't be checked, and what changed " +
  "or how you read vague words; the headline; " +
  "one next step as a question. Say the Homes and chips are in the panel, where the person can edit the chips, or " +
  "they can just tell you what to change. Never list, tabulate or re-filter the Homes the cards show, or draw a map of " +
  "your own; never call a Similar Home a match; use a Home's reference only when the person asks about that Home; never describe who an " +
  "area suits or call it safe.";

const austin = {
  name: "search_homes",
  arguments: { query: "homes", criteria: { city: "Austin, TX", status: "forSale" } },
};

async function austinFilledOnDay0() {
  const cacheDir = await emptyCacheDir();
  const filler = createRentCastProvider({
    cacheDir,
    apiKey: "test-key",
    live: true,
    fetch: fakeRentCast().fetch,
    now: onDay(0),
  });
  await filler.snapshot("Austin, TX", "sale");
  return cacheDir;
}

async function searchAustin(
  cacheDir: string,
  settings: {
    day: number;
    live?: boolean;
    rentCast?: Pick<ReturnType<typeof fakeRentCast>, "fetch" | "requests">;
    criteria?: Record<string, unknown>;
  },
) {
  const rentCast = settings.rentCast ?? fakeRentCast();
  const logged: LogEntry[] = [];
  const provider = createRentCastProvider({
    cacheDir,
    apiKey: "test-key",
    live: settings.live ?? true,
    fetch: rentCast.fetch,
    now: onDay(settings.day),
  });
  const search = settings.criteria
    ? {
        ...austin,
        arguments: { ...austin.arguments, criteria: { ...austin.arguments.criteria, ...settings.criteria } },
      }
    : austin;
  const result = await (await connect({ provider, logged })).callTool(search);
  return {
    result,
    logged,
    requests: rentCast.requests,
    summary: (result.structuredContent as { summary?: string } | undefined)?.summary,
  };
}

async function cacheFiles(cacheDir: string) {
  const dir = join(cacheDir, "rentcast");
  const names = (await readdir(dir)).sort();
  return Promise.all(names.map(async (name) => [name, await readFile(join(dir, name), "utf8")]));
}

// A refresh that RentCast answers with fewer Listings, so a test can tell refreshed Homes from cached ones.
const refreshed = () => fakeRentCast({ sale: { body: listings.forSale.slice(0, 3) }, rental: { body: [] } });

test("a Snapshot younger than 14 days is served from the cache with no request", async () => {
  const cacheDir = await austinFilledOnDay0();

  const { requests, summary, logged } = await searchAustin(cacheDir, { day: 13, rentCast: refreshed() });

  expect(requests).toEqual([]);
  expect(summary).toBe("8 of the 8 Austin, TX homes we checked meet all your criteria.");
  expect(logged[0]).toMatchObject({ outcome: "results", source: "cache", ageDays: 13 });
});

test("an expired Snapshot is refreshed when live fetching is on, and the refresh replaces it in the cache", async () => {
  const cacheDir = await austinFilledOnDay0();

  const { requests, summary, logged } = await searchAustin(cacheDir, { day: 15, rentCast: refreshed() });
  const nextDay = await searchAustin(cacheDir, { day: 16, live: false });

  expect(requests).toHaveLength(1);
  expect(summary).toBe("3 of the 3 Austin, TX homes we checked meet all your criteria.");
  expect(logged[0]).toMatchObject({ outcome: "results", source: "live", ageDays: 0 });
  // The next day, with live fetching off, the cache holds the refreshed Snapshot, a day old.
  expect(nextDay.requests).toEqual([]);
  expect(nextDay.summary).toBe("3 of the 3 Austin, TX homes we checked meet all your criteria.");
  expect(nextDay.logged[0]).toMatchObject({ source: "cache", ageDays: 1 });
});

test("an expired Snapshot is served from the cache with its age when live fetching is off", async () => {
  const cacheDir = await austinFilledOnDay0();

  const { requests, result, logged } = await searchAustin(cacheDir, { day: 15, live: false, rentCast: refreshed() });

  expect(requests).toEqual([]);
  expect(result.content).toEqual([
    {
      type: "text",
      text:
        "8 of the 8 Austin, TX homes we checked meet all your criteria. Prices from 15 days ago: live data is unavailable. " +
        austinSaleTail,
    },
  ]);
  expect(result.structuredContent).toMatchObject({
    staleDays: 15,
    note: "From all 8 of Austin's listings. Prices from 15 days ago: live data is unavailable.",
  });
  expect(logged[0]).toMatchObject({ outcome: "results", source: "stale", ageDays: 15 });
});

test("a failed refresh keeps the old Snapshot, serves it with its age, sends one request and leaves the cache unchanged", async () => {
  const cacheDir = await austinFilledOnDay0();
  const before = await cacheFiles(cacheDir);

  const { requests, summary, logged } = await searchAustin(cacheDir, {
    day: 20,
    rentCast: fakeRentCast({ sale: down, rental: down }),
  });

  expect(requests.map(({ url }) => url.pathname)).toEqual(["/v1/listings/sale"]);
  expect(summary).toBe(
    "8 of the 8 Austin, TX homes we checked meet all your criteria. Prices from 20 days ago: live data is unavailable.",
  );
  expect(logged[0]).toMatchObject({ source: "stale", ageDays: 20, errors: [expect.stringContaining("503")] });
  expect(await cacheFiles(cacheDir)).toEqual(before);
});

test("with no Snapshot and a failed request, the city is unavailable right now", async () => {
  const { result, logged } = await searchAustin(await emptyCacheDir(), {
    day: 0,
    rentCast: fakeRentCast({ sale: down, rental: down }),
  });

  expect(result.structuredContent).toMatchObject({
    homes: [],
    summary: "Austin, TX listings can't be loaded right now, so there are no homes to show.",
  });
  expect(logged[0]).toMatchObject({ outcome: "unavailable", source: null, ageDays: null, requestsUsed: 1 });
});

test("past 45 RentCast requests in 31 days the next is still sent, and the counter keeps counting (spec #98)", async () => {
  const cacheDir = await austinFilledOnDay0(); // 1 request on day 0
  const failing = () => fakeRentCast({ sale: down, rental: down });
  for (let search = 0; search < 44; search++) await searchAustin(cacheDir, { day: 15, rentCast: failing() }); // 44 more

  const next = await searchAustin(cacheDir, { day: 15, rentCast: refreshed() });

  expect(next.requests).toHaveLength(1);
  expect(next.summary).toBe("3 of the 3 Austin, TX homes we checked meet all your criteria.");
  expect(next.logged[0]).toMatchObject({ source: "live", requestsUsed: 46 });
});

test("with old prices and Similar Homes, the line gives the age before the Similar Homes it introduces", async () => {
  const cacheDir = await austinFilledOnDay0();
  const unreachable = { requests: [], fetch: () => Promise.reject(new TypeError("fetch failed")) };

  const { summary } = await searchAustin(cacheDir, {
    day: 20,
    rentCast: unreachable,
    criteria: { status: "forSale", price: { max: 600000, priority: "must" } },
  });

  expect(summary).toBe(
    "7 of the 8 Austin, TX homes we checked meet all your criteria. Prices from 20 days ago: live data is unavailable. 1 similar home:",
  );
});

test.each([
  ["a network error", new TypeError("fetch failed")],
  ["a rejection that isn't an Error", "aborted"],
])("a refresh that fails with %s serves the old Snapshot with its age, and counts the request", async (_, reason) => {
  const cacheDir = await austinFilledOnDay0();
  const unreachable = {
    requests: [],
    fetch: async () => {
      throw reason;
    },
  };

  const { summary, logged } = await searchAustin(cacheDir, { day: 20, rentCast: unreachable });

  expect(summary).toBe(
    "8 of the 8 Austin, TX homes we checked meet all your criteria. Prices from 20 days ago: live data is unavailable.",
  );
  expect(logged[0]).toMatchObject({
    source: "stale",
    requestsUsed: 2,
    errors: [expect.stringContaining("couldn't be reached")],
  });
});

test("after a failed request the server sends no more until it restarts, and keeps serving the old Snapshot", async () => {
  const cacheDir = await austinFilledOnDay0();
  const rentCast = fakeRentCast({ sale: down, rental: down });
  const provider = createRentCastProvider({
    cacheDir,
    apiKey: "test-key",
    live: true,
    fetch: rentCast.fetch,
    now: onDay(20),
  });
  const logged: LogEntry[] = [];
  const client = await connect({ provider, logged });

  await client.callTool(austin);
  const later = await client.callTool(austin);

  expect(rentCast.requests).toHaveLength(1); // from the first search only
  expect((later.structuredContent as { summary: string }).summary).toBe(
    "8 of the 8 Austin, TX homes we checked meet all your criteria. Prices from 20 days ago: live data is unavailable.",
  );
  expect(logged[1]).toMatchObject({ source: "stale", errors: [expect.stringContaining("restart")] });
});

test("a call that throws is logged as failed, with its duration", async () => {
  // A cache the disk can't read, say: the provider's own errors are never caught on the way.
  const unreadable: ListingsProvider = {
    snapshot: async () => {
      throw new Error("EIO: i/o error, read");
    },
    requestsUsed: async () => 0,
  };
  const logged: LogEntry[] = [];
  const client = await connect({ provider: unreadable, logged });

  const result = await client.callTool(austin);

  expect(result.isError).toBe(true);
  expect(logged).toEqual([expect.objectContaining({ outcome: "failed", durationMs: expect.any(Number) })]);
});

// Maps (ticket #14): the factory the server is started with decides whether Homes carry a map URL.
const mapsWith = async (settings: { publicUrl?: string; geoapifyKey?: string }) =>
  createMaps({
    publicUrl: settings.publicUrl,
    geoapifyKey: settings.geoapifyKey,
    cacheDir: await emptyCacheDir(),
    homes: async () => [],
    log: () => {},
  });

test.each([
  ["both settings are present", { publicUrl: "https://homes.example.dev", geoapifyKey: "map-key" }, true],
  ["PUBLIC_URL is missing", { geoapifyKey: "map-key" }, false],
  ["GEOAPIFY_API_KEY is missing", { publicUrl: "https://homes.example.dev" }, false],
])("each Home carries its map URL only when %s", async (_, settings, mapped) => {
  const client = await connect({ maps: await mapsWith(settings) });

  const result = await client.callTool(austin);

  const homes = (result._meta as { homes: { id: string; mapUrl: string | null }[] }).homes;
  expect(homes).toHaveLength(8);
  // The version after ? changes with the map's image request, so the browser never keeps a stale map (ticket #65).
  if (mapped) {
    expect(homes[0]?.mapUrl).toMatch(
      /^https:\/\/homes\.example\.dev\/map\/3109-Govalle-Ave%2C-Austin%2C-TX-78702\?v=[0-9a-f]{12}$/,
    );
  } else expect(homes[0]?.mapUrl).toBeNull();
  expect(homes.every((home) => (home.mapUrl === null) === !mapped)).toBe(true);
});

test("the widget resource lets images load only from the server's public origin, and links open on Zillow with no safety dialog", async () => {
  const on = await connect({
    maps: await mapsWith({ publicUrl: "https://homes.example.dev", geoapifyKey: "map-key" }),
  });
  const off = await connect({ maps: null });

  const [withMaps] = (await on.readResource({ uri: await widgetUri(on) })).contents;
  const [withoutMaps] = (await off.readResource({ uri: await widgetUri(off) })).contents;

  // ChatGPT reads redirect_domains only from its own legacy CSP form, which repeats the standard one (spike #69).
  expect(withMaps?._meta).toEqual({
    ui: { csp: { resourceDomains: ["https://homes.example.dev"] } },
    "openai/widgetCSP": {
      resource_domains: ["https://homes.example.dev"],
      connect_domains: [],
      redirect_domains: ["https://www.zillow.com"],
    },
  });
  expect(withoutMaps?._meta).toEqual({
    ui: { csp: { resourceDomains: [] } },
    "openai/widgetCSP": { resource_domains: [], connect_domains: [], redirect_domains: ["https://www.zillow.com"] },
  });
});

test("the widget resource lets images load from Zillow's image servers only when listing photos are on", async () => {
  const maps = await mapsWith({ publicUrl: "https://homes.example.dev", geoapifyKey: "map-key" });
  const photos = createSerpApiPhotos({ source: "serpapi", apiKey: "serp-key", cacheDir: await emptyCacheDir() });
  const on = await connect({ maps, photos });
  const off = await connect({ maps, photos: null });

  const [withPhotos] = (await on.readResource({ uri: await widgetUri(on) })).contents;
  const [withoutPhotos] = (await off.readResource({ uri: await widgetUri(off) })).contents;

  const both = ["https://homes.example.dev", "https://photos.zillowstatic.com"];
  expect(withPhotos?._meta).toMatchObject({
    ui: { csp: { resourceDomains: both } },
    "openai/widgetCSP": { resource_domains: both },
  });
  expect(withoutPhotos?._meta).toMatchObject({
    ui: { csp: { resourceDomains: ["https://homes.example.dev"] } },
    "openai/widgetCSP": { resource_domains: ["https://homes.example.dev"] },
  });
  // A new CSP is a new widget address, so ChatGPT fetches the widget that may load the photos.
  expect(await widgetUri(on)).not.toBe(await widgetUri(off));
});

test("a failed map cleanup still returns the search's Homes", async () => {
  const maps = createMaps({
    publicUrl: "https://homes.example.dev",
    geoapifyKey: "map-key",
    cacheDir: await emptyCacheDir(),
    homes: async () => {
      throw new Error("unreadable Snapshot");
    },
    log: () => {},
  });
  // The default provider fetches live, so the search refreshes and then cleans up saved maps.
  const client = await connect({ maps });

  const result = await client.callTool(austin);

  expect(result.isError).toBeFalsy();
  expect((result.structuredContent as { homes: unknown[] }).homes).toHaveLength(8);
});

test("the widget's address changes whenever its contents or its image origin change, so ChatGPT never shows a cached old widget", async () => {
  const maps = await mapsWith({ publicUrl: "https://homes.example.dev", geoapifyKey: "map-key" });
  const otherMaps = await mapsWith({ publicUrl: "https://other.example.dev", geoapifyKey: "map-key" });

  const first = await widgetUri(await connect({ maps }));
  const sameAgain = await widgetUri(await connect({ maps }));
  const newBuild = await widgetUri(
    await connect({ maps, readWidgetHtml: async () => "<!doctype html><div id=root></div><!-- v2 -->" }),
  );
  const newOrigin = await widgetUri(await connect({ maps: otherMaps }));

  expect(sameAgain).toBe(first);
  expect(new Set([first, newBuild, newOrigin]).size).toBe(3);
});

test("a new widget build is served on the next request, at a new address, without restarting the server", async () => {
  let bundle = "<!doctype html><div id=root></div><!-- v1 -->";
  const readWidgetHtml = async () => bundle;

  const before = await connect({ readWidgetHtml });
  const oldUri = await widgetUri(before);
  bundle = "<!doctype html><div id=root></div><!-- v2 -->";
  const after = await connect({ readWidgetHtml });
  const newUri = await widgetUri(after);

  expect(newUri).not.toBe(oldUri);
  const [served] = (await after.readResource({ uri: newUri })).contents;
  expect(served).toEqual(expect.objectContaining({ text: "<!doctype html><div id=root></div><!-- v2 -->" }));
});

test("a chat still holding an older widget address gets the newest build there, and other addresses are not the widget", async () => {
  let bundle = "<!doctype html><div id=root></div><!-- v1 -->";
  const readWidgetHtml = async () => bundle;
  const oldUri = await widgetUri(await connect({ readWidgetHtml }));
  bundle = "<!doctype html><div id=root></div><!-- v2 -->";
  const client = await connect({ readWidgetHtml });

  const [served] = (await client.readResource({ uri: oldUri })).contents;

  expect(served).toEqual({
    uri: oldUri,
    mimeType: "text/html;profile=mcp-app",
    text: "<!doctype html><div id=root></div><!-- v2 -->",
    _meta: {
      ui: { csp: { resourceDomains: [] } },
      "openai/widgetCSP": { resource_domains: [], connect_domains: [], redirect_domains: ["https://www.zillow.com"] },
    },
  });
  await expect(client.readResource({ uri: "ui://widget/other.html" })).rejects.toThrow();
});

// The 25 test prompts: what ChatGPT should send for each, and which numbers its query states.
type Bounds = { min?: number; max?: number; priority: string };
type Prompt = {
  query: string;
  states: ("price" | "beds")[];
  mismatchReason?: string;
  criteria: Record<string, unknown> & { price?: Bounds; beds?: Bounds };
  uncheckedRequests?: string[];
};
const prompts: Prompt[] = JSON.parse(
  await readFile(new URL("../../tests/fixtures/prompts.json", import.meta.url), "utf8"),
);
const argumentsOf = ({ query, criteria, uncheckedRequests, mismatchReason }: Prompt) => ({
  query,
  criteria,
  ...(uncheckedRequests ? { uncheckedRequests } : {}),
  ...(mismatchReason ? { mismatchReason } : {}),
});

test.each(prompts.map((prompt) => [prompt.query, prompt]))(
  "search_homes accepts %j with its expected Criteria",
  async (_, prompt) => {
    const client = await connect({
      provider: await liveProvider(
        fakeRentCast({ sale: { body: realAustin.forSale }, rental: { body: realAustin.forRent } }),
      ),
    });

    const result = await client.callTool({ name: "search_homes", arguments: argumentsOf(prompt) });

    expect(result.isError ?? false).toBe(false);
    expect((result.structuredContent as { criteria: unknown }).criteria).toEqual(prompt.criteria);
  },
);

// Each prompt with no mismatchReason, with one stated field moved off what the query says: prices doubled, beds 3 more.
const moved = (bounds: Bounds, by: (value: number) => number) => ({
  ...bounds,
  ...(bounds.min === undefined ? {} : { min: by(bounds.min) }),
  ...(bounds.max === undefined ? {} : { max: by(bounds.max) }),
});
const altered = prompts
  .filter(({ mismatchReason }) => !mismatchReason)
  .flatMap((prompt) =>
    prompt.states.map((field) => {
      const bounds = prompt.criteria[field];
      if (!bounds) throw new Error(`${prompt.query} states ${field} but its Criteria have none`);
      const by = field === "price" ? (value: number) => value * 2 : (value: number) => value + 3;
      return [
        `${field} in ${JSON.stringify(prompt.query)}`,
        field,
        { ...prompt, criteria: { ...prompt.criteria, [field]: moved(bounds, by) } },
      ] as const;
    }),
  );

test.each(altered)(
  "search_homes rejects the %s once altered, naming the field, and fetches nothing",
  async (_, field, prompt) => {
    const rentCast = fakeRentCast();
    const client = await connect({ provider: await liveProvider(rentCast) });

    const result = await client.callTool({ name: "search_homes", arguments: argumentsOf(prompt) });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain(`criteria.${field}`);
    expect(rentCast.requests).toEqual([]);
  },
);

test("a mismatch names the field and both numbers, a resend with a mismatchReason is accepted, and the log keeps no number", async () => {
  const logged: LogEntry[] = [];
  const client = await connect({ logged });
  const query = "3 bed in Austin under $600k";
  const criteria = {
    city: "Austin, TX",
    status: "forSale",
    price: { max: 450000, priority: "must" },
    beds: { min: 3, max: 3, priority: "must" },
  };

  const rejected = await client.callTool({ name: "search_homes", arguments: { query, criteria } });
  const resent = await client.callTool({
    name: "search_homes",
    arguments: { query, criteria, mismatchReason: "approximate" },
  });

  expect(rejected.isError).toBe(true);
  expect(rejected.content).toEqual([
    {
      type: "text",
      text: "The request states $600,000, but criteria.price is under $450,000. Correct criteria.price, or resend the same criteria with a mismatchReason: income, monthlyPayment, otherCost, limitRemoved, approximate or other.",
    },
  ]);
  expect(resent.isError ?? false).toBe(false);
  expect(logged.map(({ outcome, mismatch }) => ({ outcome, mismatch }))).toEqual([
    { outcome: "mismatch", mismatch: { field: "price" } },
    { outcome: "results", mismatch: { field: "price", reason: "approximate" } },
  ]);
  // durationMs is a number too, so it is left out of the search for leaked numbers.
  for (const { durationMs: _duration, ...entry } of logged) {
    expect(JSON.stringify(entry)).not.toMatch(/600|450|3 bed/);
  }
});

test("homes under $600,000 sent as for rent are rejected, telling ChatGPT the search is for sale, and fetch nothing", async () => {
  const rentCast = fakeRentCast();
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "find me homes in Austin under $600,000",
      criteria: { city: "Austin, TX", status: "forRent", price: { max: 600000, priority: "must" } },
    },
  });

  expect(result.isError).toBe(true);
  expect(result.content).toEqual([
    {
      type: "text",
      text: "criteria.status is forRent, but criteria.price has a bound of $600,000: a price of $25,000 or more is for sale. Correct criteria.status, or, if the person's words say otherwise, resend the same criteria with mismatchReason other.",
    },
  ]);
  expect(rentCast.requests).toEqual([]);
});

test.each([
  [
    "a sale price under $25,000",
    "homes for sale in Austin under $2,500",
    { status: "forSale", price: { max: 2500, priority: "must" } },
    "criteria.status is forSale, but criteria.price has a bound of $2,500: a price under $25,000 is for rent.",
  ],
  [
    "a rent with a minimum of $25,000",
    "homes in Austin over $25,000",
    { status: "forRent", price: { min: 25000, priority: "must" } },
    "criteria.status is forRent, but criteria.price has a bound of $25,000: a price of $25,000 or more is for sale.",
  ],
])("%s is rejected as contradicting its Status", async (_, query, criteria, message) => {
  const client = await connect();

  const result = await client.callTool({ name: "search_homes", arguments: { query, criteria: austinWith(criteria) } });

  expect(result.isError).toBe(true);
  expect(JSON.stringify(result.content)).toContain(message);
});

test.each([
  [
    "a rent just under $25,000",
    "homes in Austin under $24,999",
    { status: "forRent", price: { max: 24999, priority: "must" } },
    undefined,
  ],
  [
    "a sale price of exactly $25,000",
    "homes in Austin over $25,000",
    { status: "forSale", price: { min: 25000, priority: "must" } },
    undefined,
  ],
  [
    "a $30,000-a-month penthouse, with a mismatchReason",
    "a $30,000 a month penthouse in Austin",
    { status: "forRent", price: { max: 30000, priority: "must" } },
    "other",
  ],
  [
    "a lot for sale under $20,000, with a mismatchReason",
    "buy a lot in Austin for under $20,000",
    {
      status: "forSale",
      price: { max: 20000, priority: "must" },
      propertyTypes: { types: ["land"], priority: "must" },
    },
    "other",
  ],
])("%s is accepted", async (_, query, criteria, mismatchReason) => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query, criteria: austinWith(criteria), ...(mismatchReason ? { mismatchReason } : {}) },
  });

  expect(result.isError ?? false).toBe(false);
});

test("a bed count that disagrees names both counts", async () => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "three bedrooms in Austin",
      criteria: { city: "Austin, TX", status: "forSale", beds: { min: 2, max: 2, priority: "must" } },
    },
  });

  expect(result.isError).toBe(true);
  expect(JSON.stringify(result.content)).toContain("The request states 3 beds, but criteria.beds is 2 bd.");
});

test("search_homes rejects a mismatchReason outside the fixed list, and fetches nothing", async () => {
  const rentCast = fakeRentCast();
  const client = await connect({ provider: await liveProvider(rentCast) });

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "homes in Austin",
      criteria: { city: "Austin, TX", status: "forSale" },
      mismatchReason: "the person changed their mind",
    },
  });

  expect(result.isError).toBe(true);
  expect(JSON.stringify(result.content)).toContain("mismatchReason");
  expect(rentCast.requests).toEqual([]);
});

const austinWith = (criteria: Record<string, unknown>) => ({ city: "Austin, TX", ...criteria });

test.each([
  [
    "a size range",
    "2,000-3,000 sq ft in Austin",
    { status: "forSale", squareFeet: { min: 2000, max: 3000, priority: "must" } },
  ],
  [
    "a hyphenated size",
    "a 2,000-square-foot home in Austin",
    { status: "forSale", squareFeet: { min: 2000, priority: "must" } },
  ],
  ["$1.2 mil", "homes in Austin up to $1.2 mil", { status: "forSale", price: { max: 1200000, priority: "must" } }],
  ["$1.2MM", "homes in Austin up to $1.2MM", { status: "forSale", price: { max: 1200000, priority: "must" } }],
  [
    "1.2m to 1.5m",
    "1.2m to 1.5m in Austin",
    { status: "forSale", price: { min: 1200000, max: 1500000, priority: "must" } },
  ],
  ["a drive in minutes", "homes in Austin, 30m to my office and 20m from UT Austin", { status: "forSale" }],
  ["4 bds", "4 bds in Austin", { status: "forSale", beds: { min: 4, max: 4, priority: "must" } }],
  ["3 brs", "3 brs in Austin", { status: "forSale", beds: { min: 3, max: 3, priority: "must" } }],
  ["ten bedrooms", "ten bedrooms in Austin", { status: "forSale", beds: { min: 10, max: 10, priority: "must" } }],
  ["11 beds, past ten", "11 beds in Austin", { status: "forSale", beds: { min: 2, max: 2, priority: "must" } }],
  ["1.5 bedrooms, not a count", "1.5 bedrooms in Austin", { status: "forSale" }],
  [
    "2,500 a month with no dollar sign",
    "homes for rent in Austin, 2,500 a month",
    { status: "forRent", price: { max: 2500, priority: "must" } },
  ],
])("the query check reads %s correctly and accepts the matching Criteria", async (_, query, criteria) => {
  const client = await connect();

  const result = await client.callTool({ name: "search_homes", arguments: { query, criteria: austinWith(criteria) } });

  expect(result.isError ?? false).toBe(false);
});

test.each([
  ["3 bed", { min: 2 }, "3 bed in Austin"],
  ["3 bed", { min: 4 }, "3 bed in Austin"],
  ["3 bed", { max: 4 }, "3 bed in Austin"],
  ["3 bed", { max: 2 }, "3 bed in Austin"],
  ["more than 3 beds", { min: 2 }, "more than 3 beds in Austin"],
  ["more than 3 beds", { max: 4 }, "more than 3 beds in Austin"],
  ["fewer than 3 beds", { max: 4 }, "fewer than 3 beds in Austin"],
  ["fewer than 3 beds", { min: 2 }, "fewer than 3 beds in Austin"],
  ["4 bds", { min: 3, max: 3 }, "4 bds in Austin"],
])(
  "the query check rejects %s sent as beds %j: one past a bound only for more than or fewer than",
  async (_, beds, query) => {
    const client = await connect();

    const result = await client.callTool({
      name: "search_homes",
      arguments: { query, criteria: austinWith({ status: "forSale", beds: { ...beds, priority: "must" } }) },
    });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("criteria.beds");
  },
);

test.each(prompts.filter(({ mismatchReason }) => mismatchReason).map((prompt) => [prompt.query, prompt]))(
  "search_homes rejects %j without its mismatchReason, so the reason is what lets it through",
  async (_, prompt) => {
    const client = await connect();

    const { mismatchReason: _reason, ...withoutReason } = prompt;
    const result = await client.callTool({ name: "search_homes", arguments: argumentsOf(withoutReason) });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("criteria.price");
  },
);

test("a price with commas only, said per month, is still checked", async () => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "homes for rent in Austin, 2,500 a month",
      criteria: { city: "Austin, TX", status: "forRent", price: { max: 1500, priority: "must" } },
    },
  });

  expect(result.isError).toBe(true);
  expect(JSON.stringify(result.content)).toContain("The request states $2,500, but criteria.price is under $1,500.");
});

const incomeQuery = "I make $120k a year, what can I afford in Austin?";

test.each([
  ["income", incomeQuery, {}, "mismatchReason income needs criteria.price"],
  [
    "monthlyPayment",
    "a house in Austin with a mortgage payment of $3,000 a month",
    {},
    "mismatchReason monthlyPayment needs criteria.price",
  ],
  [
    "otherCost",
    "I have $50k for a down payment, what's in reach in Austin?",
    {},
    "mismatchReason otherCost needs criteria.price",
  ],
  ["approximate", "a home in Austin for $600k-ish", {}, "mismatchReason approximate needs criteria.price"],
  [
    "limitRemoved",
    "forget the $600k limit",
    { price: { max: 600000, priority: "must" } },
    "mismatchReason limitRemoved means the price limit is gone",
  ],
])(
  "search_homes rejects mismatchReason %s when the price disagrees with it, and fetches nothing",
  async (reason, query, price, message) => {
    const logged: LogEntry[] = [];
    const rentCast = fakeRentCast();
    const client = await connect({ provider: await liveProvider(rentCast), logged });

    const result = await client.callTool({
      name: "search_homes",
      arguments: { query, criteria: { city: "Austin, TX", status: "forSale", ...price }, mismatchReason: reason },
    });

    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain(message);
    expect(rentCast.requests).toEqual([]);
    expect(logged[0]).toMatchObject({ outcome: "mismatch", mismatch: { field: "price", reason } });
  },
);

test("mismatchReason other needs nothing of the price", async () => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: incomeQuery, criteria: { city: "Austin, TX", status: "forSale" }, mismatchReason: "other" },
  });

  expect(result.isError ?? false).toBe(false);
});

// One chat of one person, as ChatGPT's anonymized ids in the request's metadata name it.
const chat = (user: string, conversation: string) => ({ "openai/subject": user, "openai/session": conversation });
const HOUR = 60 * 60 * 1000;

/** A tool client whose chat memory runs on a clock the test sets. */
async function connectWithClock(logged: LogEntry[] = []) {
  const clock = { now: Date.parse("2026-12-26T09:00:00.000Z") };
  const client = await connect({ logged, memory: createChatMemory(() => clock.now) });
  const search = async (
    meta: Record<string, unknown>,
    query: string,
    criteria: Record<string, unknown>,
    mismatchReason?: string,
  ) => {
    const result = await client.callTool({
      name: "search_homes",
      arguments: { query, criteria: austinWith(criteria), ...(mismatchReason ? { mismatchReason } : {}) },
      _meta: meta,
    });
    const text = (result.content as { text: string }[])[0]?.text ?? "";
    return { result, text, change: (result.structuredContent as { change?: unknown } | undefined)?.change };
  };
  const isNewest = async (meta: Record<string, unknown>, searchedAt: number) => {
    const result = await client.callTool({ name: "is_newest_search", arguments: { searchedAt }, _meta: meta });
    return (result.structuredContent as { newest: boolean | null }).newest;
  };
  return { clock, search, isNewest };
}

test("a refinement in the same chat returns what changed since its last search, in the result and the tool text", async () => {
  const { search } = await connectWithClock();
  const alex = chat("user-7f3a", "chat-91c2");

  const first = await search(alex, "condos for sale in Austin under $600k", {
    status: "forSale",
    price: { max: 600000, priority: "must" },
    propertyTypes: { types: ["condo"], priority: "must" },
    beds: { min: 2, priority: "must" },
  });
  const cheaper = await search(alex, "cheaper, drop the condos, and 2 beds is only a bonus", {
    status: "forSale",
    price: { max: 540000, priority: "must" },
    beds: { min: 2, priority: "nice" },
    baths: { min: 2, priority: "must" },
  });

  expect(first.change).toBeNull();
  expect(cheaper.change).toEqual({
    added: ["2+ ba"],
    removed: ["Condo"],
    changed: [
      { from: "Under $600k", to: "Under $540k" },
      { from: "2+ bd", to: "Preferred: 2+ bd" },
    ],
  });
  expect(cheaper.text).toContain(
    "Changed since the last search: Under $600k → Under $540k; 2+ bd → Preferred: 2+ bd; added 2+ ba; removed Condo.",
  );
});

test("the same Criteria twice in one chat say nothing changed", async () => {
  const { search } = await connectWithClock();
  const alex = chat("user-7f3a", "chat-91c2");

  await search(alex, "homes in Austin", { status: "forSale" });
  const again = await search(alex, "show me those again", { status: "forSale" });

  expect(again.change).toEqual({ added: [], removed: [], changed: [] });
  expect(again.text).toContain("Same criteria as the last search.");
});

test("two people, or two chats of one person, never see each other's memory, and the log says only whether the chat was known", async () => {
  const logged: LogEntry[] = [];
  const { search } = await connectWithClock(logged);
  const criteria = { status: "forSale", price: { max: 600000, priority: "must" } };

  await search(chat("user-7f3a", "chat-91c2"), "homes under $600k in Austin", criteria);
  const otherPerson = await search(chat("user-0b44", "chat-91c2"), "homes under $600k in Austin", criteria);
  const otherChat = await search(chat("user-7f3a", "chat-5d10"), "homes under $600k in Austin", criteria);
  const sameChat = await search(chat("user-7f3a", "chat-91c2"), "homes under $600k in Austin", criteria);

  expect([otherPerson.change, otherChat.change]).toEqual([null, null]);
  expect(sameChat.change).toEqual({ added: [], removed: [], changed: [] });
  expect(logged.map(({ chatKnown }) => chatKnown)).toEqual([false, false, false, true]);
  // The memory holds the Criteria, but nothing of them reaches the log.
  expect(JSON.stringify(logged)).not.toContain("600000");
  expect(JSON.stringify(logged)).not.toContain("Under $600k");
  expect(JSON.stringify(logged)).not.toContain("user-7f3a");
  expect(JSON.stringify(logged)).not.toContain("chat-91c2");
  expect(JSON.stringify(logged)).not.toContain("homes under");
});

test("a chat's memory lasts 24 hours after its last search, then expires", async () => {
  const { clock, search } = await connectWithClock();
  const alex = chat("user-7f3a", "chat-91c2");

  await search(alex, "homes in Austin", { status: "forSale" });
  clock.now += 23 * HOUR;
  const nextMorning = await search(alex, "homes in Austin", { status: "forSale" });
  // 46 hours after the first search but 23 after the last, so the memory is still there.
  clock.now += 23 * HOUR;
  const stillKnown = await search(alex, "homes in Austin", { status: "forSale" });
  // 24 hours after that last search, so the memory is gone.
  clock.now += 24 * HOUR;
  const dayAfter = await search(alex, "homes in Austin", { status: "forSale" });

  expect(nextMorning.change).toEqual({ added: [], removed: [], changed: [] });
  expect(stillKnown.change).toEqual({ added: [], removed: [], changed: [] });
  expect(dayAfter.change).toBeNull();
});

test("a widget checking for the newest search never keeps a chat's memory alive", async () => {
  const { clock, search, isNewest } = await connectWithClock();
  const alex = chat("user-7f3a", "chat-91c2");

  await search(alex, "homes in Austin", { status: "forSale" });
  // The person reopens the chat the next day, and ChatGPT restarts its widgets, which each check.
  clock.now += 23 * HOUR;
  await isNewest(alex, 0);
  clock.now += 2 * HOUR;
  const dayAfter = await search(alex, "homes in Austin", { status: "forSale" });

  // 25 hours after the last search, so the memory is gone, as if no widget had checked.
  expect(dayAfter.change).toBeNull();
});

test("after a server restart, a widget of a chat with ids is told its answer isn't the newest", async () => {
  // A fresh server has no answer of the chat: every answer this process makes is remembered before it is sent, so the
  // widget's answer came from before the restart, and ChatGPT keeps the panel with the widget that last held it.
  const { isNewest } = await connectWithClock();

  expect(await isNewest(chat("user-7f3a", "chat-91c2"), Date.parse("2026-12-26T08:59:00.000Z"))).toBe(false);
});

test("an exact repeat of a rejected search is accepted, so no search in a chat is rejected twice", async () => {
  const logged: LogEntry[] = [];
  const { search } = await connectWithClock(logged);
  const alex = chat("user-7f3a", "chat-91c2");
  const query = "3 bed in Austin under $600k";
  const wrong = { status: "forSale", price: { max: 450000, priority: "must" } };

  const rejected = await search(alex, query, wrong);
  const repeated = await search(alex, query, wrong);
  const otherwiseWrong = await search(alex, query, { ...wrong, beds: { min: 3, max: 3, priority: "must" } });

  expect([rejected, repeated, otherwiseWrong].map(({ result }) => result.isError ?? false)).toEqual([
    true,
    false,
    true,
  ]);
  expect(logged.map(({ outcome }) => outcome)).toEqual(["mismatch", "results", "mismatch"]);
});

test("a call without both ids gets no memory: it is checked fresh every time", async () => {
  const logged: LogEntry[] = [];
  const { search } = await connectWithClock(logged);
  const query = "3 bed in Austin under $600k";
  const wrong = { status: "forSale", price: { max: 450000, priority: "must" } };

  const first = await search({ "openai/subject": "user-7f3a" }, query, wrong);
  const repeated = await search({ "openai/subject": "user-7f3a" }, query, wrong);
  const homes = await search({}, "homes in Austin", { status: "forSale" });
  const again = await search({}, "homes in Austin", { status: "forSale" });

  expect([first, repeated].map(({ result }) => result.isError ?? false)).toEqual([true, true]);
  expect([homes.change, again.change]).toEqual([null, null]);
  expect(logged.map((entry) => "chatKnown" in entry)).toEqual([false, false, false, false]);
});

test.each([
  // All 8 fake sale prices are shown: median $570,500, 10% below is $513,450, down to $510,000. Rents $1,450 and
  // $2,200: median $1,825, 10% below is $1,642.50, down to $1,600.
  ["forSale", { forSale: 510000 }],
  ["forRent", { forRent: 1600 }],
])("a search for %s returns cheaperMax for its Status, and the tool says what it is for", async (status, cheaper) => {
  const client = await connect();

  const result = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes in Austin", criteria: austinWith({ status }) },
  });

  expect((result.structuredContent as { cheaperMax: unknown }).cheaperMax).toEqual(cheaper);
  const { tools } = await client.listTools();
  expect(tools[0]?.description).toContain(
    "'cheaper', resend the last criteria with price.max set to the last result's cheaperMax for its Status",
  );
});

test("a ZIP that was only a bonus becoming a must-have reads as one change, not a change to the city", async () => {
  const { search } = await connectWithClock();
  const alex = chat("user-7f3a", "chat-91c2");

  await search(alex, "homes in Austin, bonus if it's in 78704", {
    status: "forSale",
    zips: { codes: ["78704"], priority: "nice" },
  });
  const must = await search(alex, "it has to be 78704", {
    status: "forSale",
    zips: { codes: ["78704"], priority: "must" },
  });

  expect(must.change).toEqual({ added: [], removed: [], changed: [{ from: "Preferred: 78704", to: "78704" }] });
});

test.each([
  [
    "a reason that disagrees with the price, sent twice",
    [{ reason: "limitRemoved" }, { reason: "limitRemoved" }],
    [true, false],
  ],
  ["the same search sent again with a reason added", [{}, { reason: "limitRemoved" }], [true, false]],
])("%s is rejected only once in a chat", async (_, calls, rejected) => {
  const { search } = await connectWithClock();
  const alex = chat("user-7f3a", "chat-91c2");
  const criteria = { status: "forSale", price: { max: 450000, priority: "must" } };

  const results = [];
  for (const { reason } of calls as { reason?: string }[]) {
    const { result } = await search(alex, "forget the $600k limit", criteria, reason);
    results.push(result.isError ?? false);
  }

  expect(results).toEqual(rejected);
});

test("a refinement to a city that isn't cached still says what changed", async () => {
  const provider = createRentCastProvider({
    cacheDir: await emptyCacheDir(),
    fetch: fakeRentCast().fetch,
    apiKey: "test-key",
    live: false,
  });
  const client = await connect({ provider, memory: createChatMemory() });
  const call = (status: string) =>
    client.callTool({
      name: "search_homes",
      arguments: { query: "homes in San Francisco", criteria: { city: "San Francisco, CA", status } },
      _meta: chat("user-7f3a", "chat-91c2"),
    });

  await call("forSale");
  const result = await call("forRent");

  expect(result.content).toEqual([
    {
      type: "text",
      text: "San Francisco, CA listings aren't available yet, so there are no homes to show. Changed since the last search: For sale → For rent.",
    },
  ]);
});

test("a headline that suggests a change tells ChatGPT to skip its own question", async () => {
  const client = await connect();

  // No 4-bed home for sale under $450k in the fake data; dropping the price finds the 4-bed ones.
  const result = await client.callTool({
    name: "search_homes",
    arguments: {
      query: "4 bed in Austin under $450k",
      criteria: austinWith({
        status: "forSale",
        price: { max: 450000, priority: "must" },
        beds: { min: 4, max: 4, priority: "must" },
      }),
    },
  });

  const { headline } = result.structuredContent as { headline: { fact: string; suggestsChange: boolean } };
  expect(headline.suggestsChange).toBe(true);
  expect(headline.fact).toMatch(/^Dropping "Under \$450k" finds \d+ match/);
  const text = (result.content as { text: string }[])[0]?.text;
  expect(text).toContain(`Headline: ${headline.fact} Reply in at most three sentences`);
  expect(text).toContain(
    "no question of your own: the headline already suggests a change. Say the Homes and chips are in the panel, " +
      "where the person can edit the chips, or they can just tell you what to change.",
  );
  const { tools } = await client.listTools();
  expect(tools[0]?.description).toContain(
    "Reply as each result's text says: at most three sentences; never list, tabulate or re-filter the Homes",
  );
  // The line's colon introduces the cards; in the text, the Criteria start a new sentence.
  expect(text).toMatch(/similar homes? in Austin, TX\. Criteria: /);
});

test.each([
  ["a day-13 Snapshot from the cache", { day: 13 }, 13],
  ["a Snapshot exactly one day old", { day: 1 }, 1],
  ["a Snapshot fetched today", { day: 0 }, null],
  ["prices past their expiry, which the stale notice already dates", { day: 15, live: false }, null],
])("%s gives updatedDaysAgo %j", async (_, settings, days) => {
  const cacheDir = await austinFilledOnDay0();

  const { result } = await searchAustin(cacheDir, { ...settings, rentCast: refreshed() });

  expect((result.structuredContent as { updatedDaysAgo: unknown }).updatedDaysAgo).toBe(days);
});

test.each([
  ["a search with Homes", { query: "homes for sale in Austin", criteria: { city: "Austin, TX", status: "forSale" } }],
  ["a question for the city", { query: "homes for sale", criteria: { status: "forSale" } }],
  [
    "a Query Check mismatch",
    {
      query: "Austin under $600,000",
      criteria: { city: "Austin, TX", status: "forSale", price: { max: 500000, priority: "must" } },
    },
  ],
  ["a city Geoapify doesn't know", { query: "homes in Austn", criteria: { city: "Austn, TX", status: "forSale" } }],
])("%s carries the time search_homes answered, so only a new answer takes the side panel", async (_, args) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T22:16:05.000Z"));
  try {
    const client = await connect();

    const result = await client.callTool({ name: "search_homes", arguments: args });

    expect((result._meta as { searchedAt?: unknown } | undefined)?.searchedAt).toBe(
      Date.parse("2026-12-27T22:16:05.000Z"),
    );
  } finally {
    vi.useRealTimers();
  }
});

test("only a chat's newest answer is told it is the newest, so an earlier search never takes the side panel back", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const client = await connect();
    const alex = chat("user-7f3a", "chat-91c2");
    const answer = async (meta: Record<string, unknown>, at: string, args: Record<string, unknown>) => {
      vi.setSystemTime(new Date(at));
      const result = await client.callTool({ name: "search_homes", arguments: args, _meta: meta });
      return (result._meta as { searchedAt: number }).searchedAt;
    };
    const isNewest = async (meta: Record<string, unknown>, searchedAt: number) => {
      const result = await client.callTool({ name: "is_newest_search", arguments: { searchedAt }, _meta: meta });
      return (result.structuredContent as { newest: boolean | null }).newest;
    };
    const austin = { query: "homes for sale in Austin", criteria: { city: "Austin, TX", status: "forSale" } };
    const askedForCity = { query: "homes for sale", criteria: { status: "forSale" } };

    // Two answers 20 seconds apart, the second only asking which city: either can hold the panel, so both count.
    const first = await answer(alex, "2026-12-27T22:16:05.000Z", austin);
    const second = await answer(alex, "2026-12-27T22:16:25.000Z", askedForCity);
    // Another chat's answer, made later, says nothing about this one.
    await answer(chat("user-7f3a", "chat-5d10"), "2026-12-27T22:16:40.000Z", austin);

    expect(await isNewest(alex, first)).toBe(false);
    expect(await isNewest(alex, second)).toBe(true);
    // Without ChatGPT's ids the chat can't be named, so the answer is unknown.
    expect(await isNewest({}, second)).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

// Ticket #52: the Results Panel's chip edits run through refine_search, a tool only the widget calls.
const refine = (client: Client, args: Record<string, unknown>, meta?: Record<string, unknown>) =>
  client.callTool({ name: "refine_search", arguments: args, ...(meta ? { _meta: meta } : {}) });

test("refine_search is listed for the widget only, takes no typed words, and checks its Criteria as search_homes does", async () => {
  const client = await connect();

  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === "refine_search");
  const invalid = await refine(client, {
    criteria: austinWith({ status: "forSale", beds: { min: 4, max: 2, priority: "must" } }),
  });

  expect((tool?._meta as { ui?: { visibility?: string[] } } | undefined)?.ui?.visibility).toEqual(["app"]);
  expect(Object.keys(tool?.inputSchema.properties ?? {}).sort()).toEqual([
    "criteria",
    "searchedAt",
    "uncheckedRequests",
  ]);
  expect(invalid.isError).toBe(true);
  expect(JSON.stringify(invalid.content)).toContain("criteria.beds.min must be at most criteria.beds.max");
});

test("refine_search answers the panel's Criteria with the same result search_homes gives for them", async () => {
  const client = await connect();
  const criteria = austinWith({ status: "forSale", beds: { min: 3, priority: "must" } });

  const searched = await client.callTool({
    name: "search_homes",
    arguments: { query: "3+ bed homes for sale in Austin", criteria, uncheckedRequests: ["charming"] },
  });
  const refined = await refine(client, { criteria, uncheckedRequests: ["charming"] });

  const { query, ...rest } = searched.structuredContent as Record<string, unknown>;
  expect(refined.isError ?? false).toBe(false);
  expect(refined.structuredContent).toEqual({ query: "", ...rest });
  expect((refined._meta as { homes: unknown[] }).homes).toEqual((searched._meta as { homes: unknown[] }).homes);
});

test("refine_search runs no query check: a sale price under $25,000 search_homes rejects still gets its answer", async () => {
  const client = await connect();
  const criteria = austinWith({ status: "forSale", price: { max: 20000, priority: "must" } });

  const searched = await client.callTool({ name: "search_homes", arguments: { query: "homes in Austin", criteria } });
  const refined = await refine(client, { criteria });

  expect(searched.isError).toBe(true);
  expect(refined.isError ?? false).toBe(false);
  expect((refined.structuredContent as { chips: { label: string }[] }).chips.map(({ label }) => label)).toContain(
    "Under $20k",
  );
});

test("a panel edit becomes the chat's last search, so the next chat refinement's change starts from the panel", async () => {
  const alex = chat("user-7f3a", "chat-91c2");
  const shared = await connect();
  const asked = (query: string, criteria: Record<string, unknown>) =>
    shared.callTool({ name: "search_homes", arguments: { query, criteria: austinWith(criteria) }, _meta: alex });
  const change = (result: { structuredContent?: unknown }) => (result.structuredContent as { change: unknown }).change;

  await asked("3+ bed homes for sale in Austin under $600k", {
    status: "forSale",
    price: { max: 600000, priority: "must" },
    beds: { min: 3, priority: "must" },
  });
  // The person removes the 3+ bd chip in the panel.
  const edited = await refine(
    shared,
    { criteria: austinWith({ status: "forSale", price: { max: 600000, priority: "must" } }) },
    alex,
  );
  const cheaper = await asked("show cheaper ones", { status: "forSale", price: { max: 540000, priority: "must" } });

  expect(change(edited)).toEqual({ added: [], removed: ["3+ bd"], changed: [] });
  expect(change(cheaper)).toEqual({ added: [], removed: [], changed: [{ from: "Under $600k", to: "Under $540k" }] });
});

// Austin's real records, cached through the fake RentCast as a search would cache them, and open_home's lookup over
// that cache; the fake records every request, so a test can show open_home sends none.
async function cachedRealAustin(sale: unknown[] = realAustin.forSale) {
  const cacheDir = await emptyCacheDir();
  const rentCast = fakeRentCast({ sale: { body: sale }, rental: { body: realAustin.forRent } });
  const provider = createRentCastProvider({ cacheDir, apiKey: "test-key", live: true, fetch: rentCast.fetch });
  await provider.snapshot("Austin, TX", "sale");
  await provider.snapshot("Austin, TX", "rental");
  return { provider, rentCast, cacheDir, cached: cachedListings({ cacheDir }) };
}

const openHome = (client: Client, id: string, meta?: Record<string, unknown>) =>
  client.callTool({ name: "open_home", arguments: { id }, ...(meta ? { _meta: meta } : {}) });

test("open_home answers a cached Home's RentCast facts, newest listing event first, without a RentCast request", async () => {
  const { provider, rentCast, cached } = await cachedRealAustin();
  const client = await connect({ provider, cached });
  const before = rentCast.requests.length;

  const result = await openHome(client, "11716-Norwegian-Wood-Dr,-Austin,-TX-78758");

  expect(result.isError ?? false).toBe(false);
  expect(result.structuredContent).toEqual({
    facts: {
      yearBuilt: 1983,
      lotSize: 5619,
      hoaFee: 350,
      // $250,000 over 1,160 sq ft.
      pricePerSquareFoot: 215.52,
      daysOnMarket: 481,
      mlsName: "UnlockMLS",
      mlsNumber: "8822045",
      county: "Travis",
      history: [{ date: "2025-08-31", event: "Sale Listing", price: 250000, removedDate: null }],
    },
    mapUrl: null,
  });
  expect(rentCast.requests.length).toBe(before);
});

test("a Home from a city first searched while the server runs opens in the Quick Look, with its map, straight after", async () => {
  const cacheDir = await emptyCacheDir();
  const rentCast = fakeRentCast({ sale: { body: realAustin.forSale } });
  const provider = createRentCastProvider({ cacheDir, apiKey: "test-key", live: true, fetch: rentCast.fetch });
  // One reader for both, as the server is started with.
  const cached = cachedListings({ cacheDir });
  const maps = createMaps({
    publicUrl: "https://homes.example.dev",
    geoapifyKey: "map-secret-key",
    cacheDir: await emptyCacheDir(),
    homes: cachedHomes(cached),
    log: () => {},
  });
  const client = await connect({ provider, cached, maps });
  const id = "11716-Norwegian-Wood-Dr,-Austin,-TX-78758";

  const before = await openHome(client, id);
  await client.callTool({
    name: "search_homes",
    arguments: { query: "homes", criteria: { city: "Boise, ID", status: "forSale" } },
  });
  const after = await openHome(client, id);

  expect(before.isError).toBe(true);
  expect(after.isError ?? false).toBe(false);
  expect(after.structuredContent).toMatchObject({
    facts: { yearBuilt: 1983, county: "Travis" },
    mapUrl: expect.stringContaining(`https://homes.example.dev/map/${encodeURIComponent(id)}`),
  });
});

test("a damaged Snapshot counts as missing: other Homes still open, and a search of it fetches it again", async () => {
  const { provider, rentCast, cacheDir, cached } = await cachedRealAustin();
  const dir = join(cacheDir, "rentcast");
  for (const name of await readdir(dir)) {
    if ((await readFile(join(dir, name), "utf8")).includes("rental")) await writeFile(join(dir, name), "{ half a file");
  }
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const client = await connect({ provider, cached });
    const before = rentCast.requests.length;

    const opened = await openHome(client, "11716-Norwegian-Wood-Dr,-Austin,-TX-78758");
    const rented = await client.callTool({
      name: "search_homes",
      arguments: { query: "homes for rent", criteria: { city: "Austin, TX", status: "forRent" } },
    });

    expect(opened.isError ?? false).toBe(false);
    expect(rented.isError ?? false).toBe(false);
    expect(rentCast.requests.slice(before).map(({ url }) => url.pathname)).toEqual(["/v1/listings/rental/long-term"]);
    expect(errors).toHaveBeenCalledWith(expect.stringContaining("A saved RentCast answer is damaged"));
  } finally {
    errors.mockRestore();
  }
});

test("open_home answers each fact RentCast lacks as null, which the Quick Look shows as unknown", async () => {
  const { provider, cached } = await cachedRealAustin();
  const client = await connect({ provider, cached });

  const result = await openHome(client, "10204-Epsilon-Way,-Austin,-TX-78730");

  expect((result.structuredContent as { facts: unknown }).facts).toEqual({
    yearBuilt: null,
    lotSize: null,
    hoaFee: null,
    // $2,999,990 over 5,266 sq ft.
    pricePerSquareFoot: 569.69,
    daysOnMarket: 2,
    mlsName: null,
    mlsNumber: null,
    county: "Travis",
    history: [
      { date: "2026-12-24", event: "Sale Listing", price: 2999990, removedDate: null },
      { date: "2026-12-17", event: "Sale Listing", price: 3657617, removedDate: "2026-12-24T00:00:00.000Z" },
    ],
  });
});

test("a fact RentCast garbles is unknown, and never keeps its Home from showing or opening", async () => {
  const [first, ...rest] = realAustin.forSale as Record<string, unknown>[];
  const garbled = { ...first, yearBuilt: "old", hoa: { fee: "ask" }, county: 7, mlsNumber: 42, history: "none" };
  // One good event beside one under a key that isn't a day and one with no event: only the good one is kept.
  const event = { event: "Sale Listing", price: 240000, removedDate: null };
  const [second, ...others] = rest;
  const mixed = { ...second, history: { "2026-12-24": event, soon: event, "2026-01-01": { event: "" } } };
  const { provider, cached } = await cachedRealAustin([garbled, mixed, ...others]);
  const client = await connect({ provider, cached });
  const id = String(first?.id);

  const searched = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes for sale in Austin", criteria: { city: "Austin, TX", status: "forSale" } },
  });
  const opened = await openHome(client, id);

  expect((searched._meta as { homes: { id: string }[] }).homes.map((home) => home.id)).toContain(id);
  expect((opened.structuredContent as { facts: unknown }).facts).toMatchObject({
    yearBuilt: null,
    hoaFee: null,
    county: null,
    mlsNumber: null,
    history: null,
  });
  const mixedOpened = await openHome(client, String(second?.id));
  expect((mixedOpened.structuredContent as { facts: { history: unknown } }).facts.history).toEqual([
    { date: "2026-12-24", event: "Sale Listing", price: 240000, removedDate: null },
  ]);
});

test("open_home answers a Home in no cached Snapshot with an error, and sends no RentCast request", async () => {
  const { provider, rentCast, cached } = await cachedRealAustin();
  const client = await connect({ provider, cached });
  const before = rentCast.requests.length;

  const result = await openHome(client, "1-Nowhere-St,-Austin,-TX-78701");

  expect(result.isError).toBe(true);
  expect((result.content as { text: string }[])[0]?.text).toBe(
    "No cached Home has this id: open only a Home from a search result.",
  );
  expect(rentCast.requests.length).toBe(before);
});

test("open_home logs its outcome and duration, never the Home's id, its address, the chat's ids or the search", async () => {
  const { provider, cached } = await cachedRealAustin();
  const logged: LogEntry[] = [];
  const client = await connect({ provider, cached, logged });
  const meta = chat("user-7f3a", "chat-91c2");

  await openHome(client, "11716-Norwegian-Wood-Dr,-Austin,-TX-78758", meta);
  await openHome(client, "1-Nowhere-St,-Austin,-TX-78701", meta);

  expect(logged).toEqual([
    { event: "open_home", outcome: "details", durationMs: expect.any(Number) },
    { event: "open_home", outcome: "unknownHome", durationMs: expect.any(Number) },
  ]);
  expect(JSON.stringify(logged)).not.toMatch(/Norwegian|Nowhere|11716|user-7f3a|chat-91c2|Austin/);
});

test("with maps on, open_home answers the Quick Look's own map, larger than the card's", async () => {
  const { provider, cached, cacheDir } = await cachedRealAustin();
  const maps = createMaps({
    publicUrl: "https://homes.example.dev",
    geoapifyKey: "map-secret-key",
    cacheDir: await emptyCacheDir(),
    homes: cachedHomes(cachedListings({ cacheDir })),
    log: () => {},
  });
  const client = await connect({ provider, cached, maps });

  const result = await openHome(client, "11716-Norwegian-Wood-Dr,-Austin,-TX-78758");

  const mapUrl = new URL((result.structuredContent as { mapUrl: string }).mapUrl);
  expect(`${mapUrl.origin}${mapUrl.pathname}`).toBe(
    `https://homes.example.dev/map/${encodeURIComponent("11716-Norwegian-Wood-Dr,-Austin,-TX-78758")}`,
  );
  expect(mapUrl.searchParams.get("size")).toBe("quickLook");
  expect(mapUrl.searchParams.get("v")).toMatch(/^[0-9a-f]{12}$/);
});

// Listing photos (ticket #72): SerpApi's Zillow lookup, replayed from the spike's recorded answers. open_home answers
// the facts at once, and zillow_listing the photos, which the widget asks for once a Home has stayed open (spec #68,
// Plan Changes).
async function photosFor(serpApi = fakeSerpApi()) {
  const photos = createSerpApiPhotos({
    source: "serpapi",
    apiKey: "serp-key",
    cacheDir: await emptyCacheDir(),
    fetch: serpApi.fetch,
  });
  return { photos, serpApi };
}
const norwegianWood = "11716-Norwegian-Wood-Dr,-Austin,-TX-78758";
const zillowListing = (client: Client, id: string, meta?: Record<string, unknown>) =>
  client.callTool({ name: "zillow_listing", arguments: { id }, ...(meta ? { _meta: meta } : {}) });

test("with photos on, open_home still answers only RentCast's facts and map, and sends no SerpApi request", async () => {
  const { provider, cached } = await cachedRealAustin();
  const { photos, serpApi } = await photosFor();
  const client = await connect({ provider, cached, photos });

  const result = await openHome(client, norwegianWood);

  expect(Object.keys(result.structuredContent ?? {})).toEqual(["facts", "mapUrl"]);
  expect(serpApi.requests).toEqual([]);
});

test("zillow_listing answers a cached Home's listing photos, looked up once by its full address", async () => {
  const { provider, cached } = await cachedRealAustin();
  const { photos, serpApi } = await photosFor();
  const logged: LogEntry[] = [];
  const client = await connect({ provider, cached, photos, logged });
  const meta = chat("user-7f3a", "chat-91c2");

  const first = await zillowListing(client, norwegianWood, meta);
  const again = await zillowListing(client, norwegianWood, meta);

  const answer = first.structuredContent as { photos: string[] };
  expect(answer.photos).toHaveLength(35);
  expect(answer.photos[0]).toMatch(
    /^https:\/\/photos\.zillowstatic\.com\/fp\/[0-9a-f]+-uncropped_scaled_within_1536_1152\.jpg$/,
  );
  expect(again.structuredContent).toEqual(first.structuredContent);
  expect(serpApi.requests.map((url) => url.searchParams.get("address"))).toEqual([
    "11716 Norwegian Wood Dr, Austin, TX 78758",
  ]);
  expect(logged).toEqual([
    {
      event: "zillow_listing",
      outcome: "photosFetched",
      photos: 35,
      description: true,
      requestsUsed: 1,
      durationMs: expect.any(Number),
    },
    {
      event: "zillow_listing",
      outcome: "photosFromCache",
      photos: 35,
      description: true,
      requestsUsed: 1,
      durationMs: expect.any(Number),
    },
  ]);
  expect(JSON.stringify(logged)).not.toMatch(/Norwegian|11716|zillowstatic|user-7f3a|chat-91c2|Austin/);
});

test("zillow_listing answers the Home's description from Zillow, from the same one lookup", async () => {
  const { provider, cached } = await cachedRealAustin();
  const { photos, serpApi } = await photosFor();
  const client = await connect({ provider, cached, photos });

  const result = await zillowListing(client, norwegianWood);

  // Only the photos and the description: RentCast covers the rest (spec #68, Plan Changes).
  const answer = result.structuredContent as { photos: string[]; description: string };
  expect(Object.keys(answer)).toEqual(["photos", "description"]);
  expect(answer.description).toMatch(/^Charming townhome, effortless living\. {2}Nestled in the desirable Gracywoods/);
  expect(serpApi.requests).toHaveLength(1);
});

// An answer with a property and none of its photos, as SerpApi shapes one, with the lists the spike saw left empty.
const noImages = { property_results: { images: [] } };

test.each([
  [
    "Zillow doesn't know the address",
    { status: 200, body: { error: "Zillow hasn't returned any results for this query." } },
    "notFound",
  ],
  ["the request fails", { status: 500, body: {} }, "failed"],
  ["the answer has no photos", { status: 200, body: noImages }, "none"],
])("when %s, zillow_listing answers no photos, not an error, and logs why", async (_, served, why) => {
  const { provider, cached } = await cachedRealAustin();
  const { photos } = await photosFor(fakeSerpApi(served));
  const logged: LogEntry[] = [];
  const client = await connect({ provider, cached, photos, logged });

  const result = await zillowListing(client, norwegianWood);

  expect(result.isError ?? false).toBe(false);
  expect(result.structuredContent).toEqual({ photos: [], description: null });
  expect(logged).toEqual([
    {
      event: "zillow_listing",
      outcome: "noPhotos",
      noPhotos: why,
      photos: 0,
      description: false,
      requestsUsed: 1,
      durationMs: expect.any(Number),
    },
  ]);
});

test("with photos off, zillow_listing answers no photos and logs that they are off", async () => {
  const { provider, cached } = await cachedRealAustin();
  const logged: LogEntry[] = [];
  const client = await connect({ provider, cached, photos: null, logged });

  const result = await zillowListing(client, norwegianWood);

  expect(result.structuredContent).toEqual({ photos: [], description: null });
  expect(logged).toEqual([
    {
      event: "zillow_listing",
      outcome: "off",
      photos: 0,
      description: false,
      requestsUsed: null,
      durationMs: expect.any(Number),
    },
  ]);
});

test("zillow_listing answers a Home in no cached Snapshot with an error, and spends no SerpApi request", async () => {
  const { provider, cached } = await cachedRealAustin();
  const { photos, serpApi } = await photosFor();
  const logged: LogEntry[] = [];
  const client = await connect({ provider, cached, photos, logged });

  const result = await zillowListing(client, "1-Nowhere-St,-Austin,-TX-78701");

  expect(result.isError).toBe(true);
  expect((result.content as { text: string }[])[0]?.text).toBe(
    "No cached Home has this id: open only a Home from a search result.",
  );
  expect(serpApi.requests).toEqual([]);
  expect(logged).toEqual([
    expect.objectContaining({ event: "zillow_listing", outcome: "unknownHome", requestsUsed: 0 }),
  ]);
});

test("zillow_listing is the widget's own, and says it reaches the outside world only when listing photos are on", async () => {
  const { photos } = await photosFor();
  const tool = async (client: Client) => (await client.listTools()).tools.find(({ name }) => name === "zillow_listing");

  const on = await tool(await connect({ photos }));
  const off = await tool(await connect({ photos: null }));

  expect(on?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: true });
  expect(off?.annotations?.openWorldHint).toBe(false);
  expect((on?._meta as { ui?: { visibility?: string[] } } | undefined)?.ui?.visibility).toEqual(["app"]);
});

const gymWithin = (maxMiles: number, priority = "must") => ({ kind: "gym", maxMiles, priority });
const searchNear = (client: Client, nearby: unknown[], rest: { query?: string; uncheckedRequests?: string[] } = {}) =>
  client.callTool({
    name: "search_homes",
    arguments: {
      query: rest.query ?? "homes in Austin near a gym",
      criteria: { city: "Austin, TX", status: "forSale", nearby },
      uncheckedRequests: rest.uncheckedRequests ?? [],
    },
  });
const textOf = (result: { content?: unknown }) => (result.content as { text: string }[])[0]?.text ?? "";

test("search_homes filters by the road miles to an Everyday Place, with its chip, reasons and data credits", async () => {
  const client = await connect({ places: fakePlaces({ gym: 0.8 }) });

  const near = await searchNear(client, [gymWithin(1)]);
  expect(near.structuredContent).toMatchObject({
    matches: 8,
    title: "Homes for sale in Austin, TX",
    note:
      "From all 8 of Austin's listings. Road distances: openrouteservice.org by HeiGIT. Places and roads: © OpenStreetMap" +
      " contributors.",
  });
  const { chips, homes } = near.structuredContent as { chips: unknown[]; homes: { matchReasons: string[] }[] };
  expect(chips).toContainEqual({ label: "Gym within 1 mi", priority: "must" });
  expect(homes[0]?.matchReasons).toEqual(["✓ Gym 0.8 mi"]);

  const tooFar = await searchNear(client, [gymWithin(0.5)]);
  expect(tooFar.structuredContent).toMatchObject({ matches: 0 });
});

test("a search that asks for no Everyday Place carries no credits for them", async () => {
  const client = await connect({ places: fakePlaces({ gym: 0.8 }) });

  const result = await searchNear(client, []);

  expect((result.structuredContent as { note: string }).note).toBe("From all 8 of Austin's listings.");
});

test.each([
  ["loading", "Can't check: gym within 1 mi, still loading"],
  ["unavailable", "Can't check: gym within 1 mi, not available right now"],
] as const)(
  "an Everyday Place that is %s is a Can't check chip, and the rest of the search still matches",
  async (why, chip) => {
    const client = await connect({ places: fakePlaces({ gym: why, school: 0.4 }) });

    const result = await searchNear(client, [gymWithin(1), { kind: "school", maxMiles: 1, priority: "must" }]);

    const content = result.structuredContent as {
      chips: unknown[];
      criteria: unknown;
      homes: { matchReasons: string[] }[];
    };
    expect(result.structuredContent).toMatchObject({ matches: 8 });
    expect(content.chips).toEqual([
      { label: "Austin, TX", priority: "must" },
      { label: "For sale", priority: "must" },
      { label: chip, priority: "unchecked" },
      { label: "School within 1 mi", priority: "must" },
    ]);
    expect(content.homes[0]?.matchReasons).toEqual(["✓ School 0.4 mi"]);
    // It stays in the search, so the next one tries again.
    expect(content.criteria).toMatchObject({
      nearby: [
        { kind: "gym", maxMiles: 1 },
        { kind: "school", maxMiles: 1 },
      ],
    });
    expect(textOf(result)).toContain(`Couldn't check this time: ${chip.replace("Can't check: ", "")}.`);
  },
);

test("a search nothing could be worked out for carries no credits", async () => {
  const client = await connect({ places: fakePlaces({ gym: "loading" }) });

  const result = await searchNear(client, [gymWithin(1)]);

  expect((result.structuredContent as { note: string }).note).toBe("From all 8 of Austin's listings.");
});

test("two Everyday Places of one kind in a search are rejected", async () => {
  const client = await connect({ places: fakePlaces({ gym: 0.8 }) });

  const result = await searchNear(client, [gymWithin(1), gymWithin(2, "nice")]);

  expect(result.isError).toBe(true);
  expect(textOf(result)).toContain("criteria.nearby takes one entry per kind");
});

test("changing one Everyday Place reads as a change to that one alone", async () => {
  const client = await connect({ places: fakePlaces({ gym: 0.8, school: 0.4 }) });
  const school = { kind: "school", maxMiles: 1, priority: "must" };
  const search = (nearby: unknown[]) =>
    client.callTool({
      name: "search_homes",
      arguments: { query: "homes in Austin", criteria: { city: "Austin, TX", status: "forSale", nearby } },
      _meta: { "openai/subject": "alex", "openai/session": "chat-1" },
    });

  await search([gymWithin(1), school]);
  const changed = await search([gymWithin(2, "nice"), school, { kind: "laundry", maxMiles: 0.5, priority: "must" }]);
  expect((changed.structuredContent as { change: unknown }).change).toEqual({
    added: ["Laundry within 0.5 mi"],
    removed: [],
    changed: [{ from: "Gym within 1 mi", to: "Preferred: Gym within 2 mi" }],
  });
  const dropped = await search([school]);
  expect((dropped.structuredContent as { change: unknown }).change).toEqual({
    added: [],
    removed: ["Preferred: Gym within 2 mi", "Laundry within 0.5 mi"],
    changed: [],
  });
});

test("a live Snapshot refresh has its new Homes measured in the background, though the search asked for no place", async () => {
  const places = fakePlaces({});
  const client = await connect({ places });

  await searchNear(client, []);
  await searchNear(client, []);

  // The second search is served from the cache, so nothing is prepared again.
  expect(places.prepared).toEqual([{ city: "Austin, TX", homes: 8 }]);
});

test("search_homes tells ChatGPT how to read words about Everyday Places", async () => {
  const { tools } = await (await connect()).listTools();
  const description = tools[0]?.description ?? "";

  expect(description).toContain("'near' is maxMiles 1 and 'walking distance' is maxMiles 0.5");
  expect(description).toContain("'kid-friendly'");
  expect(description).toContain("Parks and any other kind of place are uncheckedRequests");
});

const office = { name: "office", address: "1100 Congress Ave", maxMinutes: 25, priority: "must" };
const campus = { name: "UT Austin", address: "UT Austin", maxMinutes: 20, priority: "must" };
const searchFrom = (client: Client, commutes: unknown[], nearby: unknown[] = []) =>
  client.callTool({
    name: "search_homes",
    arguments: {
      query: "homes for sale in Austin, 25 min to my office at 1100 Congress Ave and 20 min to UT Austin",
      criteria: { city: "Austin, TX", status: "forSale", commutes, nearby },
    },
    _meta: { "openai/subject": "alex", "openai/session": "chat-1" },
  });

test("search_homes filters by the drive to each Commute Location, with a chip and a reason for each, and credits", async () => {
  const client = await connect({ commutes: fakeCommutes({ office: 22, "ut austin": 20 }) });

  const result = await searchFrom(client, [office, campus]);

  expect(result.structuredContent).toMatchObject({
    matches: 8,
    title: "Homes for sale in Austin, TX",
    chips: [
      { label: "Austin, TX", priority: "must" },
      { label: "For sale", priority: "must" },
      { label: "≤ 25 min to office", priority: "must" },
      { label: "≤ 20 min to UT Austin", priority: "must" },
    ],
    note:
      "From all 8 of Austin's listings. Travel times: openrouteservice.org by HeiGIT. Places and roads: © OpenStreetMap" +
      " contributors.",
  });
  const { homes } = result.structuredContent as { homes: { matchReasons: string[] }[] };
  expect(homes[0]?.matchReasons).toEqual(["✓ 22 min to office", "✓ 20 min to UT Austin"]);
  // Only the widget needs the matched address, for its editor.
  expect(result._meta).toMatchObject({ addresses: { office: "Matched 1100 Congress Ave" } });
  expect(JSON.stringify([result.structuredContent, result.content])).not.toContain("Matched 1100 Congress Ave");
});

test("one Must-have drive too long for every Home leaves no Match", async () => {
  const client = await connect({ commutes: fakeCommutes({ office: 22, "ut austin": 31 }) });

  const result = await searchFrom(client, [office, campus]);

  expect(result.structuredContent).toMatchObject({ matches: 0 });
});

test("a search near a gym and an office credits both kinds of data once", async () => {
  const client = await connect({ places: fakePlaces({ gym: 0.8 }), commutes: fakeCommutes({ office: 22 }) });

  const result = await searchFrom(client, [office], [gymWithin(1)]);

  expect((result.structuredContent as { note: string }).note).toBe(
    "From all 8 of Austin's listings. Road distances and travel times: openrouteservice.org by HeiGIT. Places and " +
      "roads: © OpenStreetMap contributors.",
  );
});

test("a change to one Commute Location reads as a change to that one alone, its address included", async () => {
  const client = await connect({ commutes: fakeCommutes({ office: 22, "ut austin": 20 }) });
  const changeTo = async (commutes: unknown[]) =>
    ((await searchFrom(client, commutes)).structuredContent as { change: unknown }).change;

  await changeTo([office, campus]);

  expect(await changeTo([{ ...office, name: "Office", maxMinutes: 35 }, campus])).toEqual({
    added: [],
    removed: [],
    changed: [{ from: "≤ 25 min to office", to: "≤ 35 min to Office" }],
  });
  expect(await changeTo([{ ...office, name: "Office", maxMinutes: 35, address: "500 W 2nd St" }, campus])).toEqual({
    added: [],
    removed: [],
    changed: [{ from: "≤ 35 min to Office (1100 Congress Ave)", to: "≤ 35 min to Office (500 W 2nd St)" }],
  });
  expect(await changeTo([campus])).toEqual({ added: [], removed: ["≤ 35 min to Office"], changed: [] });
});

test.each([
  ["addressNotFound", "Can't check: office, address not found", "full street address"],
  ["unavailable", "Can't check: ≤ 25 min to office, not available right now", "the next search tries again"],
] as const)(
  "a Commute Location that is %s is a Can't check chip, stays in the search, and the rest still matches",
  async (why, chip, advice) => {
    const client = await connect({ commutes: fakeCommutes({ office: why, "ut austin": 20 }) });

    const result = await searchFrom(client, [office, campus]);

    expect(result.structuredContent).toMatchObject({ matches: 8, criteria: { commutes: [office, campus] } });
    const { chips } = result.structuredContent as { chips: unknown[] };
    expect(chips).toContainEqual({ label: chip, priority: "unchecked" });
    expect(chips).toContainEqual({ label: "≤ 20 min to UT Austin", priority: "must" });
    expect(textOf(result)).toContain(chip.replace("Can't check: ", ""));
    expect(textOf(result).match(/full street address|the next search tries again/g)).toEqual([advice]);
  },
);

test("a Commute Location given no time takes 30 minutes, and shows it", async () => {
  const client = await connect({ commutes: fakeCommutes({ office: 22 }) });
  const { maxMinutes: _, ...untimed } = office;

  const result = await searchFrom(client, [untimed]);

  const { chips } = result.structuredContent as { chips: unknown[] };
  expect(chips).toContainEqual({ label: "≤ 30 min to office", priority: "must" });
});

test.each([
  ["two with one name, ignoring case", [office, { ...campus, name: " Office " }], "different name"],
  ["more than 5", [1, 2, 3, 4, 5, 6].map((n) => ({ ...office, name: `place ${n}` })), "at most 5"],
])("a search with %s Commute Locations is rejected", async (_, commutes, message) => {
  const result = await searchFrom(await connect(), commutes);

  expect(result.isError).toBe(true);
  expect(textOf(result)).toContain(message);
});

test("no log holds a Commute Location's name, address or limit", async () => {
  const logged: LogEntry[] = [];
  const client = await connect({ logged, commutes: fakeCommutes({ zebraworks: 22 }) });

  await searchFrom(client, [{ name: "Zebraworks", address: "77 Quokka Plaza", maxMinutes: 47, priority: "must" }]);

  expect(logged).toHaveLength(1);
  expect(JSON.stringify(logged)).not.toMatch(/zebraworks|quokka|47 min|maxMinutes/i);
});

test("search_homes tells ChatGPT how to fill Commute Locations", async () => {
  const { tools } = await (await connect()).listTools();
  const description = tools[0]?.description ?? "";

  expect(description).toContain("only with an address or landmark the person gave");
  expect(description).toContain("then ask for the address");
  expect(description).toContain("30 minutes");
  expect(description).toContain("Walking, cycling, transit");
});

// The Results Map (spec #89): a second tool ChatGPT calls after search_homes, whose Homes code alone picks.
const alexChat = chat("user-7f3a", "chat-91c2");
const showMap = (client: Client, meta: Record<string, unknown> = alexChat) =>
  client.callTool({ name: "show_results_map", arguments: {}, _meta: meta });
const mapIn = (result: { _meta?: unknown }) => result._meta as { searchedAt?: number; map: ResultsMap | null };
const textIn = (result: { content?: unknown }) => (result.content as { text: string }[])[0]?.text ?? "";
// A must-have ZIP is never missed by a Similar Home either, so nothing is found.
const nowhere = austinWith({ status: "forSale", zips: { codes: ["99999"], priority: "must" } });

test("show_results_map pins the grid's first 10 Homes, in its order, and the model gets only a short text", async () => {
  const client = await connect({ provider: await liveProvider(fakeRentCast({ sale: { body: sixtyForSale } })) });
  const searched = await client.callTool({ ...austin, _meta: alexChat });
  const { homes, searchedAt } = searched._meta as { homes: { id: string }[]; searchedAt: number };

  const result = await showMap(client);

  expect(mapIn(result).searchedAt).toBe(searchedAt);
  const { map } = mapIn(result);
  // Of every Match the search found, since the panel can load them all.
  expect(map).toMatchObject({ first: 1, total: 60, view: { zoom: expect.any(Number) } });
  expect(map?.homes.map(({ id }) => id)).toEqual(homes.slice(0, 10).map(({ id }) => id));
  expect(map?.homes[0]).toEqual({
    id: "100-Copy-St,-Austin,-TX-78723",
    price: { dollars: 300000, per: "total" },
    similar: false,
    location: { lat: expect.any(Number), lng: expect.any(Number) },
  });
  // Nothing the model gets names a Home, so it can't re-list them or draw a map of its own.
  const seen = JSON.stringify([result.content, result.structuredContent]);
  expect(seen).not.toMatch(/Copy-St|300000|78723|"lat"/);
  expect(textIn(result)).toContain("The map is on screen above your reply");
  expect(textIn(result)).toContain("draw no map of your own");
});

test("search_homes gives the panel the map of each page Show more can load, and the model none of them", async () => {
  const client = await connect({ provider: await liveProvider(fakeRentCast({ sale: { body: sixtyForSale } })) });

  const result = await client.callTool({ ...austin, _meta: alexChat });

  const { homes, mapPages } = result._meta as { homes: { id: string }[]; mapPages: ResultsMap[] };
  expect(mapPages.map(({ first, total }) => [first, total])).toEqual([
    [1, 60],
    [11, 60],
    [21, 60],
    [31, 60],
    [41, 60],
  ]);
  expect(mapPages.flatMap((page) => page.homes.map(({ id }) => id))).toEqual(homes.map(({ id }) => id));
  expect(JSON.stringify(result.structuredContent)).not.toContain("mapPages");
});

test("show_results_map follows the chat's newest answer, and only that chat's", async () => {
  const client = await connect();
  await client.callTool({ ...austin, _meta: alexChat });
  const newest = await client.callTool({
    name: "search_homes",
    arguments: { query: "homes to rent in Austin", criteria: austinWith({ status: "forRent" }) },
    _meta: alexChat,
  });

  const shown = mapIn(await showMap(client)).map;
  const otherChat = await showMap(client, chat("user-7f3a", "chat-5d10"));

  expect(shown?.homes.map(({ id }) => id)).toEqual(
    (newest._meta as { homes: { id: string }[] }).homes.map((h) => h.id),
  );
  expect(mapIn(otherChat).map).toBeNull();
});

test.each([
  ["the chat never searched", null, alexChat],
  ["ChatGPT sends no chat ids", austin, {}],
  ["the newest search found no Homes", { ...austin, arguments: { query: "homes", criteria: nowhere } }, alexChat],
  [
    "the newest answer only asked for a city",
    { ...austin, arguments: { query: "homes", criteria: { status: "forSale" } } },
    alexChat,
  ],
  [
    "the newest search named a city Geoapify doesn't know",
    { ...austin, arguments: { query: "homes", criteria: { city: "Austn, TX", status: "forSale" } } },
    alexChat,
  ],
])(
  "when %s, show_results_map has nothing to map, which is no error, so ChatGPT doesn't retry",
  async (_, last, meta) => {
    const client = await connect();
    await client.callTool({ ...austin, _meta: meta });
    if (last) await client.callTool({ ...last, _meta: meta });
    const asked = last ? client : await connect();

    const result = await showMap(asked, meta);

    expect(result.isError ?? false).toBe(false);
    expect(mapIn(result).map).toBeNull();
    expect(textIn(result)).toContain("There are no Homes to map");
  },
);

test("ChatGPT is told to call the map tool after a search with Homes, and never after one without", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === "show_results_map");

  const found = await client.callTool({ ...austin, _meta: alexChat });
  const none = await client.callTool({
    ...austin,
    arguments: { query: "homes", criteria: nowhere },
    _meta: alexChat,
  });
  const unnamed = await client.callTool(austin);

  expect(textIn(found)).toContain("Now call show_results_map, before you reply.");
  expect(textIn(none)).not.toContain("show_results_map");
  // Without the chat's ids the map tool can't find the search.
  expect(textIn(unnamed)).not.toContain("show_results_map");
  expect(tools[0]?.description).toContain("When a result has Homes, call show_results_map next, before you reply");
  expect(tool?.description).toContain("Never call it when a search found no Homes");
  expect(tool?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
  expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual([]);
});

test("the map tool shows a widget of its own, at an address that changes with its build", async () => {
  const readWidgetHtml = async (widget: string) => `<!doctype html><div id=root data-widget=${widget}></div>`;
  const client = await connect({ readWidgetHtml });
  const uriOf = async (name: string) => {
    const tool = (await client.listTools()).tools.find((one) => one.name === name);
    return String((tool?._meta as { ui?: { resourceUri?: string } } | undefined)?.ui?.resourceUri);
  };

  const [cards, map] = [await uriOf("search_homes"), await uriOf("show_results_map")];
  const { contents } = await client.readResource({ uri: map });

  expect(map).not.toBe(cards);
  expect(map).toMatch(/^ui:\/\/widget\/results-map-[0-9a-f]{12}\.html$/);
  expect(contents[0]).toMatchObject({ text: "<!doctype html><div id=root data-widget=results-map></div>" });
});

test("each map call logs how it ended, and never the search, its Homes or the chat's ids", async () => {
  const logged: LogEntry[] = [];
  const client = await connect({ logged });
  await showMap(client);
  await client.callTool({ ...austin, _meta: alexChat });
  logged.splice(1);

  await showMap(client);

  expect(logged).toEqual([
    { event: "show_results_map", outcome: "nothing", durationMs: expect.any(Number) },
    { event: "show_results_map", outcome: "map", durationMs: expect.any(Number) },
  ]);
});

// Refinements in the panel, and reloads (spec #89, FOLLOWUPS row 33): the memory ties both to the search they refined.
const threeBeds = { ...austinWith({ status: "forSale" }), beds: { min: 3, max: 3, priority: "must" } };
const searchedAtOf = (result: { _meta?: unknown }) => (result._meta as { searchedAt: number }).searchedAt;
const idsIn = (homes: { id: string }[] | undefined) => homes?.map(({ id }) => id);
const newestFor = async (client: Client, searchedAt: number) =>
  (await client.callTool({ name: "is_newest_search", arguments: { searchedAt }, _meta: alexChat }))
    .structuredContent as { newest: boolean; map?: ResultsMap | null; refinement?: Record<string, unknown> | null };

test("a Refinement in the panel moves the chat's map to its Homes, and a reload gets the refined search back", async () => {
  const client = await connect();
  const searchedAt = searchedAtOf(await client.callTool({ ...austin, _meta: alexChat }));
  const original = await newestFor(client, searchedAt);

  const refined = await refine(client, { criteria: threeBeds, uncheckedRequests: ["charming"], searchedAt }, alexChat);
  const reloaded = await newestFor(client, searchedAt);

  expect(original).toMatchObject({ newest: true, refinement: null, map: { total: 8 } });
  const homes = idsIn((refined._meta as { homes: { id: string }[] }).homes.slice(0, 10));
  expect(homes).not.toEqual(idsIn(original.map?.homes));
  expect(idsIn(reloaded.map?.homes)).toEqual(homes);
  expect(reloaded.refinement).toEqual({ criteria: threeBeds, uncheckedRequests: ["charming"] });
  // ChatGPT may call the map tool only after the person refined.
  expect(mapIn(await showMap(client))).toMatchObject({ searchedAt, map: reloaded.map });
  // Running it again, as a restarted panel does, gives the same Homes.
  const { criteria, uncheckedRequests } = reloaded.refinement as Record<string, unknown>;
  const again = await refine(client, { criteria, uncheckedRequests, searchedAt }, alexChat);
  expect(idsIn((again._meta as { homes: { id: string }[] }).homes.slice(0, 10))).toEqual(homes);
});

test("a Refinement that leaves no Homes leaves nothing to map, and a later one that finds some brings the map back", async () => {
  const client = await connect();
  const searchedAt = searchedAtOf(await client.callTool({ ...austin, _meta: alexChat }));

  await refine(client, { criteria: nowhere, searchedAt }, alexChat);
  const none = await newestFor(client, searchedAt);
  await refine(client, { criteria: threeBeds, searchedAt }, alexChat);
  const some = await newestFor(client, searchedAt);

  expect(none).toMatchObject({ newest: true, map: null });
  expect(some.map?.homes.length).toBeGreaterThan(0);
});

test("a Refinement to another typed city runs like a search of it, and one to an unknown city leaves nothing to map", async () => {
  const lookups = fakeCityLookups();
  const client = await connect({ cities: cityLookup(lookups) });
  const searchedAt = searchedAtOf(await client.callTool({ ...austin, _meta: alexChat }));
  const elsewhere = { city: "round rock, tx", status: "forSale" };
  const misspelt = { city: "Austn, TX", status: "forSale" };

  const moved = await refine(client, { criteria: elsewhere, searchedAt }, alexChat);
  const unknown = await refine(client, { criteria: misspelt, searchedAt }, alexChat);
  const reloaded = await newestFor(client, searchedAt);

  expect(moved.structuredContent).toMatchObject({ city: "Round Rock, TX" });
  expect(unknown.structuredContent).toMatchObject({ summary: "No US city called Austn, TX. Check the spelling." });
  expect(reloaded).toMatchObject({ map: null, refinement: { criteria: misspelt } });
});

test("a newer search replaces the last one's Refinement, and refining the older one no longer touches the map", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const client = await connect();
    vi.setSystemTime(new Date("2026-12-27T22:16:05.000Z"));
    const older = searchedAtOf(await client.callTool({ ...austin, _meta: alexChat }));
    await refine(client, { criteria: threeBeds, searchedAt: older }, alexChat);
    vi.setSystemTime(new Date("2026-12-27T22:17:05.000Z"));
    const newer = searchedAtOf(await client.callTool({ ...austin, _meta: alexChat }));
    const before = await newestFor(client, newer);

    await refine(client, { criteria: nowhere, searchedAt: older }, alexChat);
    // A widget from before this feature doesn't say which search it refines.
    await refine(client, { criteria: nowhere }, alexChat);

    expect(before.refinement).toBeNull();
    expect(await newestFor(client, newer)).toEqual(before);
    // An earlier search is told only that it isn't the newest, so it keeps its own Homes.
    expect(await newestFor(client, older)).toEqual({ newest: false });
  } finally {
    vi.useRealTimers();
  }
});

test("after a server restart no Refinement is remembered, so the panel and the map both fall back to the original", async () => {
  const before = await connect();
  const searchedAt = searchedAtOf(await before.callTool({ ...austin, _meta: alexChat }));
  await refine(before, { criteria: threeBeds, searchedAt }, alexChat);

  const after = await connect();

  expect(await newestFor(after, searchedAt)).toEqual({ newest: false });
});
