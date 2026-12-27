import { z } from "zod";
import { DAY_MS, unreachable } from "../cache/api-cache.ts";
import { type Commute, commuteId, commuteKey, type NotChecked } from "../homes/criteria.ts";
import type { Home, Minutes } from "../homes/home.ts";
import type { CityArea } from "./city-lookup.ts";
import { type Point, spotOf } from "./geoapify-places.ts";
import { driveSeconds, PAIRS_MOST } from "./openrouteservice.ts";

/**
 * Homes with the drive to each Commute Location added, the Criteria no Home could be checked against, with why, and
 * the full address each found one matched, by the name commuteKey gives it.
 */
export type TimedHomes = { homes: Home[]; cantCheck: NotChecked; addresses: Record<string, string> };

/** The drive from each Home to the Commute Locations (GLOSSARY.md) a person named. */
export type CommuteTimes = {
  /** Never rejects and never takes much over 5 seconds: what can't be worked out by then can't be checked this time. */
  drives(area: CityArea, homes: Home[], commutes: Commute[]): Promise<TimedHomes>;
};

/** One address lookup and how it ended. Never the address, its name or where it is. */
export type AddressLookupLog = {
  event: "address_lookup";
  outcome: "found" | "notFound" | "failed";
  error?: string;
  durationMs: number;
};

/** One travel-times request: from how many spots with Homes to how many Commute Locations. Never a coordinate or a limit. */
export type TravelTimesLog = {
  event: "travel_times";
  outcome: "timed" | "failed";
  homes: number;
  commuteLocations: number;
  error?: string;
  durationMs: number;
};

export type CommuteTimesSettings = {
  geoapifyKey: string | undefined;
  openRouteServiceKey: string | undefined;
  log: (entry: AddressLookupLog | TravelTimesLog) => void;
  fetch?: typeof globalThis.fetch;
  /** How long one search waits for its addresses and travel times together. */
  giveUpMs?: number;
};

/** How sure Geoapify must be of an address, from 0 to 1, for it to count; its docs recommend no value. */
const CONFIDENT = 0.8;
/** How far from the city's center an address may be: 100 miles. */
const METERS_MOST = 160_934;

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

/**
 * Commute times from Geoapify's address search and OpenRouteService's drives. Addresses, their coordinates and the
 * drives to them stay in memory for 24 hours and never reach a file or a log (ADR 0007).
 */
// shortcut: one process's memory, like Chat Memory's; move both to a shared store with the same expiry when the app runs
// on more than one server.
export function createCommuteTimes({
  geoapifyKey,
  openRouteServiceKey,
  log,
  fetch = globalThis.fetch,
  giveUpMs = 5_000,
}: CommuteTimesSettings): CommuteTimes {
  // By city and address: the spot found, or null when nothing sure enough is near the city.
  const spots = new Map<string, Spot | null>();
  // By the Commute Location's coordinates: the minutes from each spot with a Home, null when no road leads there.
  const drivesTo = new Map<string, Map<string, Minutes | null>>();
  // On a timer, so a person's address goes after a day even when nobody searches with one again.
  const keepForADay = <T>(memory: Map<string, T>, key: string, value: T) => {
    memory.set(key, value);
    setTimeout(() => memory.delete(key), DAY_MS).unref();
  };

  // The spot an address names, from memory or with one request; undefined when the request failed.
  async function locate(area: CityArea, address: string, signal: AbortSignal): Promise<Spot | null | undefined> {
    const key = JSON.stringify([area.city, address.toLowerCase()]);
    const known = spots.get(key);
    if (known !== undefined) return known;
    if (!geoapifyKey || !openRouteServiceKey) return undefined;
    const started = performance.now();
    const found = await lookUp(area.center, address, geoapifyKey, signal);
    const failed = "error" in found;
    log({
      event: "address_lookup",
      outcome: failed ? "failed" : found.spot ? "found" : "notFound",
      ...(failed ? { error: found.error } : {}),
      durationMs: Math.round(performance.now() - started),
    });
    if (failed) return undefined;
    keepForADay(spots, key, found.spot);
    return found.spot;
  }

  // Searched near the city's centre, which an address is measured from.
  async function lookUp(
    center: Point,
    address: string,
    key: string,
    signal: AbortSignal,
  ): Promise<{ spot: Spot | null } | { error: string }> {
    const params = new URLSearchParams({
      text: address,
      filter: `circle:${center.lng},${center.lat},${METERS_MOST}`,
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
    return { spot: { lng: lon, lat, address: formatted } };
  }

  // Asks for the drives not known yet, in as few requests as OpenRouteService takes (a whole city's Homes need several),
  // sent together; whatever fails stays unknown for the next search.
  async function time(from: Point[], commuteLocations: Spot[], signal: AbortSignal): Promise<void> {
    const waiting = commuteLocations.filter((spot) => from.some((point) => !minutesTo(spot)?.has(spotOf(point))));
    const missing = from.filter((point) => waiting.some((spot) => !minutesTo(spot)?.has(spotOf(point))));
    if (missing.length === 0 || !openRouteServiceKey) return;
    const size = Math.max(1, Math.floor(PAIRS_MOST / waiting.length));
    const batches = Array.from({ length: Math.ceil(missing.length / size) }, (_, index) =>
      missing.slice(index * size, (index + 1) * size),
    );
    await Promise.all(batches.map((batch) => timeBatch(batch, waiting, openRouteServiceKey, signal)));
  }

  async function timeBatch(missing: Point[], waiting: Spot[], key: string, signal: AbortSignal): Promise<void> {
    const started = performance.now();
    const answer = await driveSeconds(missing, waiting, { key, fetch, signal });
    const failed = "error" in answer;
    log({
      event: "travel_times",
      outcome: failed ? "failed" : "timed",
      homes: missing.length,
      commuteLocations: waiting.length,
      ...(failed ? { error: answer.error } : {}),
      durationMs: Math.round(performance.now() - started),
    });
    if (failed) return;
    for (const [column, spot] of waiting.entries()) {
      const minutes = minutesTo(spot) ?? new Map<string, Minutes | null>();
      if (!minutesTo(spot)) keepForADay(drivesTo, spotOf(spot), minutes);
      for (const [row, point] of missing.entries()) {
        const seconds = answer.seconds[row]?.[column] ?? null;
        // Whole minutes, as the card shows them, so a drive never reads as within a limit it was judged over.
        minutes.set(spotOf(point), seconds === null ? null : (Math.max(1, Math.round(seconds / 60)) as Minutes));
      }
    }
  }
  const minutesTo = (spot: Point) => drivesTo.get(spotOf(spot));

  return {
    async drives(area, homes, commutes) {
      const signal = AbortSignal.timeout(giveUpMs);
      // Half the wait, so one slow address leaves time to work out the drives to the others.
      const lookupSignal = AbortSignal.timeout(giveUpMs / 2);
      // One lookup per address, however many Commute Locations share it.
      const lookups = new Map<string, Promise<Spot | null | undefined>>();
      const located = await Promise.all(
        commutes.map(async ({ name, address }) => {
          const key = address.toLowerCase();
          const lookup = lookups.get(key) ?? locate(area, address, lookupSignal);
          lookups.set(key, lookup);
          return { name, spot: await lookup };
        }),
      );
      const from = [...new Map(homes.map(({ location }) => [spotOf(location), location])).values()];
      const found = new Map(located.flatMap(({ spot }) => (spot ? [[spotOf(spot), spot] as const] : [])));
      await time(from, [...found.values()], signal);

      const cantCheck: NotChecked = {};
      const addresses: Record<string, string> = {};
      const timed: { key: string; minutes: Map<string, Minutes | null> }[] = [];
      for (const { name, spot } of located) {
        const key = commuteKey(name);
        if (spot) addresses[key] = spot.address;
        const minutes = spot ? minutesTo(spot) : undefined;
        if (spot === null) cantCheck[commuteId(name)] = "addressNotFound";
        else if (minutes && from.every((point) => minutes.has(spotOf(point)))) timed.push({ key, minutes });
        else cantCheck[commuteId(name)] = "unavailable";
      }
      const drivesFrom = ({ location }: Home) =>
        Object.fromEntries(timed.map(({ key, minutes }) => [key, minutes.get(spotOf(location)) ?? null]));
      return { homes: homes.map((home) => ({ ...home, commutes: drivesFrom(home) })), cantCheck, addresses };
    },
  };
}
