import { join } from "node:path";
import { z } from "zod";
import {
  cachedNames,
  cacheFile,
  DAY_MS,
  type RequestCap,
  readJson,
  requestLedger,
  writeWhole,
} from "../cache/api-cache.ts";
import { type City, cityOf, partsOf } from "./cities.ts";

/** Which RentCast listings endpoint a Snapshot comes from. */
export type ListingKind = "sale" | "rental";

/** Where a served Snapshot came from: the cache while fresh, a live request, or the cache past its expiry. */
export type Source = "cache" | "live" | "stale";

/**
 * The cached Listings from one provider search of one city (GLOSSARY.md: Snapshot), with its age in whole days.
 * A stale Snapshot carries why it couldn't be refreshed, when a request was tried and failed or was refused.
 */
export type Snapshot = {
  listings: unknown;
  /** How many Listings RentCast says the search matches, from its X-Total-Count header. */
  total: number;
  complete: boolean;
  source: Source;
  ageDays: number;
  error?: string;
};

/** Why there is no Snapshot: none is cached and live fetching is off, or a request failed or was refused. */
export type NoSnapshot = { missing: "notCached" | "unavailable"; error?: string };

/** The Listings provider port: a city's Snapshot of one kind, and the requests the counter has counted in its window. */
export type ListingsProvider = {
  snapshot(city: City, kind: ListingKind): Promise<Snapshot | NoSnapshot>;
  requestsUsed(): Promise<number>;
};

export type RentCastSettings = {
  /** The API cache root; RentCast responses go in its `rentcast` folder. */
  cacheDir: string;
  apiKey: string | undefined;
  /** Whether a missing or expired Snapshot may be fetched from RentCast, which costs one request of the month's 50. */
  live: boolean;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
};

// RentCast's most per request; a city with more Listings than this is cached as a Sample (ADR 0002).
const LIMIT = 500;
// A Snapshot is refreshed once it is this old (spec #11).
const EXPIRES_AFTER_DAYS = 14;
// No cap, by the owner's choice (spec #98): RentCast bills past 50 requests a month, and people are never turned away.
// The app still counts its requests in any 31 days, which covers every billing month, so the spending shows in its log.
export const COUNTED: RequestCap = { requests: Number.POSITIVE_INFINITY, days: 31 };
const endpoints: Record<ListingKind, string> = { sale: "listings/sale", rental: "listings/rental/long-term" };

// One saved response, in the repo's API cache format (CLAUDE.md, External APIs).
const savedResponse = z.object({
  request: z.object({ method: z.string(), url: z.string() }),
  fetchedAt: z.iso.datetime(),
  total: z.number().int().nonnegative(),
  body: z.unknown(),
});
type SavedResponse = z.infer<typeof savedResponse>;

// What a usable RentCast answer holds: a list of records and, since includeTotalCount=true, the match count.
const rentCastAnswer = z.object({
  total: z.string().regex(/^\d+$/).transform(Number),
  body: z.array(z.unknown()),
});

/** RentCast behind the Listings provider port: cache first, refreshed after 14 days, capped (ADR 0002). */
export function createRentCastProvider({
  cacheDir,
  apiKey,
  live,
  fetch = globalThis.fetch,
  now = () => new Date(),
}: RentCastSettings): ListingsProvider {
  const ledger = requestLedger(join(cacheDir, "ledger", "rentcast.json"), COUNTED, now);
  const ageInDays = (saved: SavedResponse) => Math.floor((now().getTime() - Date.parse(saved.fetchedAt)) / DAY_MS);

  // The first failed request, after which none is sent until a restart: an outage or a bad key would otherwise make
  // every later search of an expired city send it again, and spend the month's requests on calls that can't succeed.
  let failed: string | null = null;

  // One request for a whole city and kind, or why there is none. Never retried: a failure is reported, not repeated.
  async function send(request: SavedResponse["request"], key: string): Promise<SavedResponse | { error: string }> {
    const fetched = await attempt(request, key);
    if ("error" in fetched && fetched.failed) failed = fetched.error;
    return fetched;
  }

  async function attempt(
    request: SavedResponse["request"],
    key: string,
  ): Promise<SavedResponse | { error: string; failed?: true }> {
    if (failed)
      return { error: `RentCast failed earlier (${failed}), so no request is sent until the server restarts.` };
    // Counted before sending, since a sent request is billed. There is no cap, so it is always taken.
    await ledger.take();
    const headers = { "X-Api-Key": key, Accept: "application/json" };
    // A rejection may be any value, such as an abort reason, so it is wrapped rather than trusted to be an Error.
    const response = await fetch(request.url, { headers }).catch((reason: unknown) => ({ unreachable: reason }));
    if ("unreachable" in response) {
      const why = response.unreachable instanceof Error ? response.unreachable.message : String(response.unreachable);
      return { error: `RentCast couldn't be reached: ${why}`, failed: true };
    }
    if (!response.ok) return { error: `RentCast answered ${response.status}.`, failed: true };
    const answer = rentCastAnswer.safeParse({
      total: response.headers.get("X-Total-Count") ?? undefined,
      body: await response.json().catch(() => undefined),
    });
    if (!answer.success) {
      return { error: "RentCast's answer lacks a list or its total, so it wasn't saved.", failed: true };
    }
    return { request, fetchedAt: now().toISOString(), ...answer.data };
  }

  // Two first searches of one city and kind at once share one request, and its answer is saved once.
  const pending = new Map<string, Promise<SavedResponse | { error: string }>>();
  const sendOnce = (request: SavedResponse["request"], key: string, file: string) => {
    const saved = async () => {
      const fetched = await send(request, key);
      if (!("error" in fetched)) await writeWhole(file, fetched);
      return fetched;
    };
    const sending = pending.get(file) ?? saved().finally(() => pending.delete(file));
    pending.set(file, sending);
    return sending;
  };

  return {
    async snapshot(city, kind) {
      const params = new URLSearchParams({
        ...partsOf(city),
        status: "Active",
        limit: String(LIMIT),
        includeTotalCount: "true",
      });
      const request = { method: "GET", url: `https://api.rentcast.io/v1/${endpoints[kind]}?${params}` };
      const file = cacheFile(join(cacheDir, "rentcast"), request);

      const cached = await readSaved(file);
      if (cached && ageInDays(cached) < EXPIRES_AFTER_DAYS) return toSnapshot(cached, "cache", ageInDays(cached));
      if (!live || !apiKey) return cached ? toSnapshot(cached, "stale", ageInDays(cached)) : { missing: "notCached" };

      const fetched = await sendOnce(request, apiKey, file);
      if ("error" in fetched) {
        const error = `${city} ${kind}: ${fetched.error}`;
        // The old Snapshot stays untouched, and is served with its age.
        return cached
          ? { ...toSnapshot(cached, "stale", ageInDays(cached)), error }
          : { missing: "unavailable", error };
      }
      return toSnapshot(fetched, "live", 0);
    },
    requestsUsed: () => ledger.used(),
  };
}

/** The cities with a saved RentCast answer in the cache, each read from the request saved with it. */
export async function cachedCities(cacheDir: string): Promise<City[]> {
  const dir = join(cacheDir, "rentcast");
  const cities = await Promise.all(
    (await cachedNames(dir)).map(async (name) => {
      // A damaged file names no city, and readSaved says so; a search of that city fetches it again.
      const saved = await readSaved(join(dir, name));
      const params = saved && URL.canParse(saved.request.url) ? new URL(saved.request.url).searchParams : null;
      return params ? cityOf(`${params.get("city") ?? ""}, ${params.get("state") ?? ""}`) : null;
    }),
  );
  return [...new Set(cities.filter((city) => city !== null))];
}

// A saved answer, or null when there is none or it is damaged, so a damaged one is fetched again rather than failing
// every search and Home lookup that reads it.
async function readSaved(file: string): Promise<SavedResponse | null> {
  const json = await readJson(file).catch(() => undefined);
  if (json === null) return null;
  const saved = savedResponse.safeParse(json);
  if (saved.success) return saved.data;
  console.error(`A saved RentCast answer is damaged, so it counts as missing: ${file}`);
  return null;
}

function toSnapshot(saved: SavedResponse, source: Source, ageDays: number): Snapshot {
  return { listings: saved.body, total: saved.total, complete: saved.total <= LIMIT, source, ageDays };
}
