import { z } from "zod";
import { DAY_MS, unreachable } from "../cache/api-cache.ts";
import type { CoveredCity } from "../homes/covered-cities.ts";
import { type Commute, commuteId, commuteKey, type NotChecked } from "../homes/criteria.ts";
import type { Home, Minutes } from "../homes/home.ts";
import type { Point } from "./geoapify-places.ts";
import { driveSeconds } from "./openrouteservice.ts";

/**
 * Homes with the drive to each Commute Location added, the Criteria no Home could be checked against, with why, and
 * the full address each found one matched, by the name commuteKey gives it.
 */
export type TimedHomes = { homes: Home[]; cantCheck: NotChecked; addresses: Record<string, string> };

/** The drive from each Home to the Commute Locations (GLOSSARY.md) a person named. */
export type CommuteTimes = {
  /** Never rejects and never takes much over 5 seconds: what can't be worked out by then can't be checked this time. */
  drives(city: CoveredCity, homes: Home[], commutes: Commute[]): Promise<TimedHomes>;
};

/** One address lookup and how it ended. Never the address, its name or where it is. */
export type AddressLookupLog = {
  event: "address_lookup";
  outcome: "found" | "notFound" | "failed";
  error?: string;
  durationMs: number;
};

/** One travel-times request: from how many spots with Homes to how many places. Never a coordinate or a limit. */
export type TravelTimesLog = {
  event: "travel_times";
  outcome: "timed" | "failed";
  homes: number;
  places: number;
  error?: string;
  durationMs: number;
};

export type CommuteTimesSettings = {
  geoapifyKey: string | undefined;
  openRouteServiceKey: string | undefined;
  log: (entry: AddressLookupLog | TravelTimesLog) => void;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  /** How long one search waits for its addresses and travel times together. */
  giveUpMs?: number;
};

/** How sure Geoapify must be of an address, from 0 to 1, for it to count; its docs recommend no value. */
const CONFIDENT = 0.8;
/** How far from the city's center an address may be. */
const MILES_MOST = 100;

// Each city's center, which an address is searched near and measured from.
const cityCenters: Record<CoveredCity, Point> = {
  "Austin, TX": { lng: -97.7431, lat: 30.2672 },
  "San Francisco, CA": { lng: -122.4194, lat: 37.7749 },
};

// Of Geoapify's result types, only a building or an amenity is one spot: a street address or a named landmark.
const foundAddress = z.object({
  lon: z.number(),
  lat: z.number(),
  formatted: z.string().min(1),
  result_type: z.enum(["building", "amenity"]),
  rank: z.object({ confidence: z.number().min(CONFIDENT) }),
});
const lookupAnswer = z.object({ results: z.array(z.unknown()) });

type Spot = Point & { address: string };
type Kept<T> = T & { at: number };

const spotKey = ({ lng, lat }: Point) => `${lng},${lat}`;

/**
 * Commute times from Geoapify's address search and OpenRouteService's drives. Addresses, their coordinates and the
 * drives to them stay in memory for 24 hours and never reach a file or a log (ADR 0007).
 */
// shortcut: one process's memory, swept on each search like Chat Memory; move both to a shared store with the same
// expiry when the app runs on more than one server.
export function createCommuteTimes({
  geoapifyKey,
  openRouteServiceKey,
  log,
  fetch = globalThis.fetch,
  now = () => new Date(),
  giveUpMs = 5_000,
}: CommuteTimesSettings): CommuteTimes {
  // By city and address: the spot found, or null when nothing sure enough is near the city.
  const spots = new Map<string, Kept<{ spot: Spot | null }>>();
  // By the place's coordinates: the minutes from each spot with a Home, null when no road leads there.
  const drivesTo = new Map<string, Kept<{ minutes: Map<string, Minutes | null> }>>();
  const forgetOld = (time: number) => {
    for (const memory of [spots, drivesTo]) {
      for (const [key, { at }] of memory) if (time - at >= DAY_MS) memory.delete(key);
    }
  };

  // The spot an address names, from memory or with one request; undefined when the request failed.
  async function locate(city: CoveredCity, address: string, signal: AbortSignal): Promise<Spot | null | undefined> {
    const key = JSON.stringify([city, address.toLowerCase()]);
    const known = spots.get(key);
    if (known) return known.spot;
    if (!geoapifyKey || !openRouteServiceKey) return undefined;
    const started = performance.now();
    const found = await lookUp(city, address, geoapifyKey, signal);
    const failed = "error" in found;
    log({
      event: "address_lookup",
      outcome: failed ? "failed" : found.spot ? "found" : "notFound",
      ...(failed ? { error: found.error } : {}),
      durationMs: Math.round(performance.now() - started),
    });
    if (failed) return undefined;
    spots.set(key, { spot: found.spot, at: now().getTime() });
    return found.spot;
  }

  async function lookUp(
    city: CoveredCity,
    address: string,
    key: string,
    signal: AbortSignal,
  ): Promise<{ spot: Spot | null } | { error: string }> {
    const center = cityCenters[city];
    const params = new URLSearchParams({
      text: address,
      filter: "countrycode:us",
      bias: `proximity:${center.lng},${center.lat}`,
      limit: "1",
      format: "json",
      apiKey: key,
    });
    const response = await fetch(`https://api.geoapify.com/v1/geocode/search?${params}`, { signal }).catch(unreachable);
    if ("unreachable" in response) return { error: `Geoapify couldn't be reached (${response.unreachable}).` };
    if (!response.ok) return { error: `Geoapify answered ${response.status}.` };
    const answer = lookupAnswer.safeParse(await response.json().catch(() => null));
    if (!answer.success) return { error: "Geoapify's answer wasn't a list of addresses." };
    const first = foundAddress.safeParse(answer.data.results[0]);
    if (!first.success) return { spot: null };
    const { lon, lat, formatted } = first.data;
    const spot = { lng: lon, lat, address: formatted };
    return { spot: milesBetween(center, spot) <= MILES_MOST ? spot : null };
  }

  // Asks for the drives not known yet, all in one request; whatever fails stays unknown for the next search.
  // shortcut: one request holds 3,500 pairs, so 5 places take up to 700 Homes; a Snapshot has at most 500 per Status.
  // Split it as everyday-places.ts does once a city's Listings are paged.
  async function time(from: Point[], places: Spot[], signal: AbortSignal): Promise<void> {
    const waiting = places.filter((place) => from.some((point) => !minutesTo(place)?.has(spotKey(point))));
    const missing = from.filter((point) => waiting.some((place) => !minutesTo(place)?.has(spotKey(point))));
    if (missing.length === 0 || !openRouteServiceKey) return;
    const started = performance.now();
    const answer = await driveSeconds(missing, waiting, { key: openRouteServiceKey, fetch, signal });
    const failed = "error" in answer;
    log({
      event: "travel_times",
      outcome: failed ? "failed" : "timed",
      homes: missing.length,
      places: waiting.length,
      ...(failed ? { error: answer.error } : {}),
      durationMs: Math.round(performance.now() - started),
    });
    if (failed) return;
    for (const [column, place] of waiting.entries()) {
      const kept = drivesTo.get(spotKey(place)) ?? { minutes: new Map(), at: now().getTime() };
      drivesTo.set(spotKey(place), kept);
      for (const [row, point] of missing.entries()) {
        const seconds = answer.seconds[row]?.[column] ?? null;
        // Whole minutes, as the card shows them, so a drive never reads as within a limit it was judged over.
        kept.minutes.set(spotKey(point), seconds === null ? null : (Math.max(1, Math.round(seconds / 60)) as Minutes));
      }
    }
  }
  const minutesTo = (place: Point) => drivesTo.get(spotKey(place))?.minutes;

  return {
    async drives(city, homes, commutes) {
      forgetOld(now().getTime());
      const signal = AbortSignal.timeout(giveUpMs);
      // One lookup per address, however many Commute Locations share it.
      const lookups = new Map<string, Promise<Spot | null | undefined>>();
      const located = await Promise.all(
        commutes.map(async ({ name, address }) => {
          const key = address.toLowerCase();
          const lookup = lookups.get(key) ?? locate(city, address, signal);
          lookups.set(key, lookup);
          return { name, spot: await lookup };
        }),
      );
      const from = [...new Map(homes.map(({ location }) => [spotKey(location), location])).values()];
      const places = new Map(located.flatMap(({ spot }) => (spot ? [[spotKey(spot), spot] as const] : [])));
      await time(from, [...places.values()], signal);

      const cantCheck: NotChecked = {};
      const addresses: Record<string, string> = {};
      const timed: { key: string; minutes: Map<string, Minutes | null> }[] = [];
      for (const { name, spot } of located) {
        const key = commuteKey(name);
        if (spot) addresses[key] = spot.address;
        const minutes = spot ? minutesTo(spot) : undefined;
        if (spot === null) cantCheck[commuteId(name)] = "addressNotFound";
        else if (minutes && from.every((point) => minutes.has(spotKey(point)))) timed.push({ key, minutes });
        else cantCheck[commuteId(name)] = "unavailable";
      }
      const drivesFrom = ({ location }: Home) =>
        Object.fromEntries(timed.map(({ key, minutes }) => [key, minutes.get(spotKey(location)) ?? null]));
      return { homes: homes.map((home) => ({ ...home, commutes: drivesFrom(home) })), cantCheck, addresses };
    },
  };
}

// The straight-line miles between two points, by the haversine formula.
function milesBetween(a: Point, b: Point): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const half = (from: number, to: number) => Math.sin(radians(to - from) / 2) ** 2;
  const share = half(a.lat, b.lat) + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * half(a.lng, b.lng);
  return 2 * 3_958.8 * Math.asin(Math.sqrt(share));
}
