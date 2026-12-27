import { join } from "node:path";
import { z } from "zod";
import { cacheFile, DAY_MS, readJson, unreachable, writeWhole } from "../cache/api-cache.ts";
import { type City, cityOf, partsOf } from "../homes/cities.ts";
import type { Point } from "./geoapify-places.ts";

/** A city's area as west, south, east and north, reaching a little past the city. */
export type Bounds = { west: number; south: number; east: number; north: number };

/** Where a city is: its centre, which addresses are searched near, and its bounds, which places are listed within. */
export type CityArea = { city: City; center: Point; bounds: Bounds };

/**
 * A city as found: its official spelling, and its area when it was looked up; null when it couldn't be (no key, or the
 * lookup failed), so the search goes on under the name as typed. Or no US city by that name at all.
 */
export type Located = { city: City; area: CityArea | null } | { notFound: City };

/** Finds a US city, once per city, so its spelling, centre and bounds come from one place. */
export type CityLookup = { find(city: City): Promise<Located> };

/** One city lookup and how it ended. Never the city, so no log line hints at a person's search. */
export type CityLookupLog = {
  event: "city_lookup";
  outcome: "found" | "notFound" | "failed";
  error?: string;
  durationMs: number;
};

export type CityLookupSettings = {
  geoapifyKey: string | undefined;
  /** The API cache root; lookups go in `geoapify/cities`, apart from the maps, whose cleanup deletes files it doesn't know. */
  cacheDir: string;
  log: (entry: CityLookupLog) => void;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
};

// As long as the lists of places, which the bounds are drawn for.
const EXPIRES_AFTER_DAYS = 90;
// About 7 miles: a Home at the city's edge still finds the places across the line, as Austin's hand-drawn area did.
const PAD_DEGREES = 0.1;
const TIMEOUT_MS = 10_000;

const savedAnswer = z.object({
  request: z.object({ method: z.string(), url: z.string() }),
  fetchedAt: z.iso.datetime(),
  body: z.object({ results: z.array(z.unknown()) }),
});
type SavedAnswer = z.infer<typeof savedAnswer>;

// The one result a city lookup keeps: a city, in the state asked for.
const cityResult = z.object({
  result_type: z.literal("city"),
  city: z.string().min(1),
  state_code: z.string(),
  lon: z.number(),
  lat: z.number(),
  bbox: z.object({ lon1: z.number(), lat1: z.number(), lon2: z.number(), lat2: z.number() }),
});

/** Geoapify's geocoding search for cities, cached for 90 days. A lookup is never retried: a failure is reported. */
export function createCityLookup({
  geoapifyKey,
  cacheDir,
  log,
  fetch = globalThis.fetch,
  now = () => new Date(),
}: CityLookupSettings): CityLookup {
  const dir = join(cacheDir, "geoapify", "cities");
  // Two searches of one new city at once share one lookup.
  const pending = new Map<City, Promise<Located>>();

  async function send(request: SavedAnswer["request"], key: string): Promise<SavedAnswer | { error: string }> {
    const withKey = new URL(request.url);
    withKey.searchParams.set("apiKey", key);
    const response = await fetch(withKey, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(unreachable);
    if ("unreachable" in response) return { error: `Geoapify couldn't be reached (${response.unreachable}).` };
    if (!response.ok) return { error: `Geoapify answered ${response.status}.` };
    const body: unknown = await response.json().catch(() => null);
    const answer = savedAnswer.safeParse({ request, fetchedAt: now().toISOString(), body });
    return answer.success ? answer.data : { error: "Geoapify's answer wasn't a list of places." };
  }

  async function lookUp(city: City, key: string): Promise<Located> {
    const params = new URLSearchParams({
      text: city,
      type: "city",
      filter: "countrycode:us",
      limit: "1",
      format: "json",
    });
    // The request without its key, which is what gets hashed and saved.
    const request = { method: "GET", url: `https://api.geoapify.com/v1/geocode/search?${params}` };
    const file = cacheFile(dir, request);
    const read = savedAnswer.safeParse(await readJson(file).catch(() => null));
    const fresh = read.success && now().getTime() - Date.parse(read.data.fetchedAt) < EXPIRES_AFTER_DAYS * DAY_MS;
    if (read.success && fresh) return located(city, read.data);
    const started = performance.now();
    const fetched = await send(request, key);
    const durationMs = Math.round(performance.now() - started);
    if ("error" in fetched) {
      log({ event: "city_lookup", outcome: "failed", error: fetched.error, durationMs });
      return { city, area: null };
    }
    await writeWhole(file, fetched);
    const found = located(city, fetched);
    log({ event: "city_lookup", outcome: "notFound" in found ? "notFound" : "found", durationMs });
    return found;
  }

  return {
    find(city) {
      if (!geoapifyKey) return Promise.resolve({ city, area: null });
      const lookup = pending.get(city) ?? lookUp(city, geoapifyKey).finally(() => pending.delete(city));
      pending.set(city, lookup);
      return lookup;
    },
  };
}

// The city the answer found, under Geoapify's spelling, or none when its first result is no city in that state.
function located(asked: City, { body }: SavedAnswer): Located {
  const result = cityResult.safeParse(body.results[0]);
  const city = result.success ? cityOf(`${result.data.city}, ${result.data.state_code}`) : null;
  if (!result.success || !city || partsOf(city).state !== partsOf(asked).state) return { notFound: asked };
  const { lon, lat, bbox } = result.data;
  const bounds = {
    west: Math.min(bbox.lon1, bbox.lon2) - PAD_DEGREES,
    south: Math.min(bbox.lat1, bbox.lat2) - PAD_DEGREES,
    east: Math.max(bbox.lon1, bbox.lon2) + PAD_DEGREES,
    north: Math.max(bbox.lat1, bbox.lat2) + PAD_DEGREES,
  };
  return { city, area: { city, center: { lng: lon, lat }, bounds } };
}
