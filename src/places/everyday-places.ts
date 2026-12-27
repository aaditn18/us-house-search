import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { readJson, writeWhole } from "../cache/api-cache.ts";
import type { City } from "../homes/cities.ts";
import type { NotChecked } from "../homes/criteria.ts";
import { type Home, type Miles, type PlaceKind, placeKinds } from "../homes/home.ts";
import type { CityArea } from "./city-lookup.ts";
import {
  createPlaceLists,
  type Place,
  type PlaceList,
  type PlaceListLog,
  type Point,
  spotOf,
} from "./geoapify-places.ts";
import { PAIRS_MOST, roadMiles } from "./openrouteservice.ts";

/** Homes with their closest Everyday Places added, and the Criteria no Home could be checked against, with why. */
export type PlacedHomes = { homes: Home[]; cantCheck: NotChecked };

/** How far each Home is, by road, from the closest Everyday Place (GLOSSARY.md) of each kind. */
export type EverydayPlaces = {
  /**
   * The Homes with what is known about these kinds, answered at once: it never waits for a request, but starts working
   * out in the background whatever is missing.
   */
  closest(area: CityArea, homes: Home[], kinds: PlaceKind[]): Promise<PlacedHomes>;
  /** Loads the city's lists of places and measures each Home not measured yet. Never rejects: failures are logged. */
  prepare(area: CityArea, homes: Home[]): Promise<void>;
};

/** One road-miles request: how many spots it measured to how many places. Never a coordinate. */
export type RoadMilesLog = {
  event: "road_miles";
  outcome: "measured" | "failed";
  spots: number;
  places: number;
  error?: string;
  durationMs: number;
};

export type EverydayPlacesSettings = {
  geoapifyKey: string | undefined;
  openRouteServiceKey: string | undefined;
  /** The API cache root. */
  cacheDir: string;
  log: (entry: PlaceListLog | RoadMilesLog) => void;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  /** The wait between two road-miles requests; the free plan allows 40 a minute. */
  pauseMs?: number;
};

// How many places of a kind, the closest in a straight line, are measured by road for each Home.
const CANDIDATES = 3;

// A kind is checked once this share of the Homes is measured. Below it, a must-have would hide the many Homes not
// measured yet as if they had been checked; above it, the few a refreshed Snapshot adds are "unknown" until measured.
const MEASURED_ENOUGH = 0.9;

// One spot's closest place of one kind, with no miles when no road leads to any, and the time of the list it was
// measured against, so a refreshed list is measured again.
const measurement = z.object({
  miles: z.number().nonnegative().nullable(),
  name: z.string().nullable(),
  list: z.string(),
});
// By spot rather than by Home, since the flats of one building share one.
const measuredSpots = z.record(z.string(), z.partialRecord(z.enum(placeKinds), measurement));
type MeasuredSpots = z.infer<typeof measuredSpots>;

/** Everyday Places from Geoapify's lists and OpenRouteService's road miles, both kept on disk. */
export function createEverydayPlaces({
  geoapifyKey,
  openRouteServiceKey,
  cacheDir,
  log,
  fetch = globalThis.fetch,
  now = () => new Date(),
  pauseMs = 1_500,
}: EverydayPlacesSettings): EverydayPlaces {
  const lists = createPlaceLists({ geoapifyKey, cacheDir, log, fetch, now });
  const canMeasure = Boolean(geoapifyKey && openRouteServiceKey);
  const fileOf = (city: City) =>
    join(cacheDir, "openrouteservice", "everyday-places", `${city.replaceAll(/\W+/g, "-").toLowerCase()}.json`);

  // Each city's saved measurements, read once. A damaged file counts as none, so its Homes are measured again.
  // shortcut: the spots of Homes long gone stay in the file, about 300 bytes each; drop them when a city's file passes
  // a few MB.
  const saved = new Map<City, Promise<MeasuredSpots>>();
  const known = (city: City) => {
    const reading =
      saved.get(city) ??
      readJson(fileOf(city))
        .then((value) => measuredSpots.parse(value ?? {}))
        .catch((error: unknown): MeasuredSpots => {
          console.error("The saved road miles couldn't be read, so they are measured again:", error);
          return {};
        });
    saved.set(city, reading);
    return reading;
  };

  // The kinds whose last background work failed, and the work running now, one at a time per city.
  const failed = new Map<City, Set<PlaceKind>>();
  const running = new Map<City, Promise<void>>();

  async function work(area: CityArea, homes: Home[]): Promise<void> {
    const { city } = area;
    const failures = new Set<PlaceKind>();
    const found = await Promise.all(placeKinds.map(async (kind) => ({ kind, list: await lists.list(area, kind) })));
    const loaded = found.flatMap(({ kind, list }) => {
      if (!list) failures.add(kind);
      return list ? [{ kind, list }] : [];
    });
    // What searches read changes only once the whole pass is done.
    const measured = { ...(await known(city)) };
    const spots = new Map(homes.map(({ location }) => [spotOf(location), location]));
    const unmeasured = [...spots].flatMap(([key, point]) => {
      const missing = loaded.filter(({ kind, list }) => measured[key]?.[kind]?.list !== list.fetchedAt);
      return missing.length > 0 ? [toMeasure(key, point, missing)] : [];
    });
    const batches = batchesOf(unmeasured);
    let failedInARow = 0;
    for (const [index, batch] of batches.entries()) {
      if (index > 0) await sleep(pauseMs);
      if (!(await measure(batch, measured))) {
        // A failed request is never repeated by itself: its Homes wait for the next search. One failure may be about
        // that request alone, so the next one is still sent; after two in a row, the rest wait too.
        failedInARow++;
        const waiting = failedInARow < 2 ? batch : batches.slice(index).flat();
        for (const { kinds } of waiting) for (const { kind } of kinds) failures.add(kind);
        if (failedInARow < 2) continue;
        break;
      }
      failedInARow = 0;
      // Saved after each request, so a restart or a later failure loses none already sent.
      await writeWhole(fileOf(city), measured);
    }
    saved.set(city, Promise.resolve(measured));
    failed.set(city, failures);
  }

  // Measures one batch with one request and adds the closest places to measured; false when the request failed.
  async function measure(batch: Spot[], measured: MeasuredSpots): Promise<boolean> {
    const places = placesOf(batch);
    let miles: (number | null)[][] = [];
    // With no place of any kind on the lists there is nothing to ask, and every Home's closest is unknown.
    if (places.length > 0) {
      const started = performance.now();
      const points = batch.map(({ point }) => point);
      const answer = await roadMiles(points, places, { key: openRouteServiceKey as string, cacheDir, fetch, now });
      const call = {
        event: "road_miles" as const,
        spots: batch.length,
        places: places.length,
        durationMs: Math.round(performance.now() - started),
      };
      if ("error" in answer) {
        log({ ...call, outcome: "failed", error: answer.error });
        return false;
      }
      if (answer.sent) log({ ...call, outcome: "measured" });
      miles = answer.miles;
    }
    const column = new Map(places.map((place, index) => [place, index]));
    for (const [row, { key, kinds }] of batch.entries()) {
      const closest = kinds.map(({ kind, list, candidates }) => {
        const reached = candidates.flatMap((place) => {
          const far = miles[row]?.[column.get(place) ?? -1];
          // To a hundredth of a mile, as finely as a card ever shows it.
          return typeof far === "number" ? [{ miles: Math.round(far * 100) / 100, name: place.name }] : [];
        });
        const best = reached.sort((a, b) => a.miles - b.miles)[0] ?? { miles: null, name: null };
        return [kind, { ...best, list: list.fetchedAt }];
      });
      measured[key] = { ...measured[key], ...Object.fromEntries(closest) };
    }
    return true;
  }

  const prepare = (area: CityArea, homes: Home[]): Promise<void> => {
    const { city } = area;
    if (!canMeasure) return Promise.resolve();
    const done = (running.get(city) ?? Promise.resolve())
      .then(() => work(area, homes))
      .catch((error: unknown) => {
        console.error("Working out Everyday Places failed:", error);
        failed.set(city, new Set(placeKinds));
      })
      .finally(() => {
        if (running.get(city) === done) running.delete(city);
      });
    running.set(city, done);
    return done;
  };

  return {
    prepare,
    async closest(area, homes, kinds) {
      const { city } = area;
      const measured = await known(city);
      const at = (home: Home, kind: PlaceKind) => measured[spotOf(home.location)]?.[kind];
      const cantCheck: NotChecked = {};
      const checked = kinds.filter((kind) => {
        const measuredHomes = homes.filter((home) => at(home, kind)).length;
        if (measuredHomes > 0 && measuredHomes >= homes.length * MEASURED_ENOUGH) return true;
        cantCheck[`nearby:${kind}`] = !canMeasure || failed.get(city)?.has(kind) ? "unavailable" : "loading";
        return false;
      });
      // Anything missing, or measured against a list now 90 days old, is worked out for a later search.
      const isDue = (home: Home, kind: PlaceKind) => {
        const found = at(home, kind);
        return !found || !lists.isFresh(found.list);
      };
      if (!running.has(city) && kinds.some((kind) => homes.some((home) => isDue(home, kind)))) {
        void prepare(area, homes);
      }
      const nearbyOf = (home: Home): NonNullable<Home["nearby"]> =>
        Object.fromEntries(
          checked.map((kind) => {
            const { miles = null, name = null } = at(home, kind) ?? {};
            return [kind, miles === null ? null : { miles: miles as Miles, name }];
          }),
        );
      return { homes: homes.map((home) => ({ ...home, nearby: nearbyOf(home) })), cantCheck };
    },
  };
}

/** A spot to measure, with the few places of each missing kind closest to it in a straight line. */
type Spot = { key: string; point: Point; kinds: { kind: PlaceKind; list: PlaceList; candidates: Place[] }[] };

function toMeasure(key: string, point: Point, missing: { kind: PlaceKind; list: PlaceList }[]): Spot {
  // A degree of longitude shrinks with latitude; across one city, a flat map with that squeeze ranks well enough.
  const squeeze = Math.cos((point.lat * Math.PI) / 180);
  const away = (place: Point) => Math.hypot((place.lng - point.lng) * squeeze, place.lat - point.lat);
  const kinds = missing.map(({ kind, list }) => ({
    kind,
    list,
    candidates: list.places.toSorted((a, b) => away(a) - away(b)).slice(0, CANDIDATES),
  }));
  return { key, point, kinds };
}

const placesOf = (spots: Spot[]) => [
  ...new Set(spots.flatMap(({ kinds }) => kinds.flatMap(({ candidates }) => candidates))),
];

// Halves the spots across their wider side until each group fits one request: spots near each other share most of
// their places, so a compact group needs the fewest pairs.
function batchesOf(spots: Spot[]): Spot[][] {
  if (spots.length === 0) return [];
  if (spots.length === 1 || spots.length * placesOf(spots).length <= PAIRS_MOST) return [spots];
  const extent = (side: "lng" | "lat") => {
    const values = spots.map(({ point }) => point[side]);
    return Math.max(...values) - Math.min(...values);
  };
  const side = extent("lng") > extent("lat") ? "lng" : "lat";
  const sorted = spots.toSorted((a, b) => a.point[side] - b.point[side]);
  const middle = Math.ceil(sorted.length / 2);
  return [...batchesOf(sorted.slice(0, middle)), ...batchesOf(sorted.slice(middle))];
}
