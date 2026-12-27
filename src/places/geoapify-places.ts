import { join } from "node:path";
import { z } from "zod";
import { cacheFile, DAY_MS, readJson, writeWhole } from "../cache/api-cache.ts";
import type { CoveredCity } from "../homes/covered-cities.ts";
import type { PlaceKind } from "../homes/home.ts";

/** A longitude and latitude. */
export type Point = { lng: number; lat: number };

/** One place on a city's list; its name is null when OpenStreetMap has none. */
export type Place = Point & { name: string | null };

/** Every place of one kind across a city, and when it was fetched, which tells an old list's miles from a new one's. */
export type PlaceList = { places: Place[]; fetchedAt: string };

/** One list request and how it ended. A list is the same for everyone, so its log ties to no person. */
export type PlaceListLog = {
  event: "place_list";
  outcome: "fetched" | "failed";
  kind: PlaceKind;
  places: number;
  error?: string;
  durationMs: number;
};

export type PlaceListSettings = {
  geoapifyKey: string | undefined;
  /** The API cache root; lists go in `geoapify/places`, apart from the maps, whose cleanup deletes files it doesn't know. */
  cacheDir: string;
  log: (entry: PlaceListLog) => void;
  fetch: typeof globalThis.fetch;
  now: () => Date;
};

// Each city's area as west, south, east, north, reaching a little past the city, so a Home at its edge finds the places
// across the line. Austin's holds every Home cached on 2026-12-27.
const cityAreas: Record<CoveredCity, string> = {
  "Austin, TX": "-98.066,30.073,-97.567,30.459",
  "San Francisco, CA": "-122.55,37.68,-122.33,37.85",
};

// Geoapify's category names, from its Places docs.
const categories: Record<PlaceKind, string> = {
  gym: "sport.fitness.gym,sport.fitness.fitness_centre",
  grocery: "commercial.supermarket",
  school: "education.school",
  laundry: "service.cleaning.laundry",
};

// Geoapify's most per request, and more pages than a city's list should need, so an odd answer can't page forever.
const PAGE = 500;
const PAGES_MOST = 10;
const EXPIRES_AFTER_DAYS = 90;
// Austin's gyms took 5.4 s in the spike.
const TIMEOUT_MS = 30_000;

const savedPage = z.object({
  request: z.object({ method: z.string(), url: z.string() }),
  fetchedAt: z.iso.datetime(),
  body: z.object({ features: z.array(z.unknown()) }),
});
type SavedPage = z.infer<typeof savedPage>;

const feature = z
  .object({ properties: z.object({ lon: z.number(), lat: z.number(), name: z.string().min(1).nullish().catch(null) }) })
  .transform(({ properties: { lon, lat, name } }): Place => ({ lng: lon, lat, name: name ?? null }));

/** Each city's lists of places, from the cache, and from Geoapify once one is 90 days old or was never fetched. */
export function createPlaceLists({ geoapifyKey, cacheDir, log, fetch, now }: PlaceListSettings) {
  const dir = join(cacheDir, "geoapify", "places");
  const isFresh = (fetchedAt: string) => now().getTime() - Date.parse(fetchedAt) < EXPIRES_AFTER_DAYS * DAY_MS;

  async function send(request: SavedPage["request"], key: string): Promise<SavedPage | { error: string }> {
    const withKey = new URL(request.url);
    withKey.searchParams.set("apiKey", key);
    // Only a cause's code or an error's name is kept: its own message can quote the URL, and with it the key.
    const response = await fetch(withKey, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch((reason: unknown) => {
      const failure = reason as { cause?: { code?: unknown }; name?: unknown } | null;
      return { unreachable: String(failure?.cause?.code ?? failure?.name ?? "no code") };
    });
    if ("unreachable" in response) return { error: `Geoapify couldn't be reached (${response.unreachable}).` };
    if (!response.ok) return { error: `Geoapify answered ${response.status}.` };
    const body: unknown = await response.json().catch(() => null);
    const page = savedPage.safeParse({ request, fetchedAt: now().toISOString(), body });
    return page.success ? page.data : { error: "Geoapify's answer wasn't a list of places." };
  }

  // One page: the saved one while fresh, else a new one, else the old one. Never retried.
  async function pageOf(city: CoveredCity, kind: PlaceKind, offset: number): Promise<SavedPage | null> {
    const params = new URLSearchParams({
      categories: categories[kind],
      filter: `rect:${cityAreas[city]}`,
      limit: String(PAGE),
      ...(offset > 0 ? { offset: String(offset) } : {}),
    });
    // The request without its key, which is what gets hashed and saved.
    const request = { method: "GET", url: `https://api.geoapify.com/v2/places?${params}` };
    const file = cacheFile(dir, request);
    // A damaged saved page counts as none, so it is fetched again and replaced.
    const read = savedPage.safeParse(await readJson(file).catch(() => null));
    const saved = read.success ? read.data : null;
    if ((saved && isFresh(saved.fetchedAt)) || !geoapifyKey) return saved;
    const started = performance.now();
    const fetched = await send(request, geoapifyKey);
    const error = "error" in fetched ? fetched.error : undefined;
    log({
      event: "place_list",
      outcome: error ? "failed" : "fetched",
      kind,
      places: "error" in fetched ? 0 : fetched.body.features.length,
      ...(error ? { error } : {}),
      durationMs: Math.round(performance.now() - started),
    });
    if ("error" in fetched) return saved;
    await writeWhole(file, fetched);
    return fetched;
  }

  return {
    isFresh,
    /** The city's list of one kind; an old one when a refresh fails, and null when there is none at all. */
    async list(city: CoveredCity, kind: PlaceKind): Promise<PlaceList | null> {
      const pages: SavedPage[] = [];
      for (let next = 0; next < PAGES_MOST; next++) {
        const page = await pageOf(city, kind, next * PAGE);
        // Part of a list would call a farther place the closest, so a missing page means no list yet.
        if (!page) return null;
        pages.push(page);
        if (page.body.features.length < PAGE) break;
      }
      const places = pages.flatMap(({ body }) =>
        body.features.flatMap((value) => {
          const parsed = feature.safeParse(value);
          return parsed.success ? [parsed.data] : [];
        }),
      );
      // The oldest page's time, so the list is due again as soon as any page is.
      const [oldest = ""] = pages.map(({ fetchedAt }) => fetchedAt).sort();
      return { places, fetchedAt: oldest };
    },
  };
}
