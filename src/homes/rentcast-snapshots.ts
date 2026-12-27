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

/**
 * The Listings provider port: a city's Snapshot of one kind, and the requests the counter has counted in its window.
 * With `cachedOnly`, a Snapshot is only read from the cache, however old, and never fetched.
 */
export type ListingsProvider = {
  snapshot(city: City, kind: ListingKind, options?: { cachedOnly?: boolean }): Promise<Snapshot | NoSnapshot>;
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

// RentCast's most per request: a city with more Listings is fetched as several pages of this many (ADR 0008).
const LIMIT = 500;
// Pages after the first are sent this many at a time, so a large city is quick without a burst of dozens at once.
const PAGES_AT_ONCE = 4;
// How long one page may take before it counts as failed, so a stalled connection never holds a city's searches.
const TIMEOUT_MS = 30_000;
// A Snapshot is refreshed once it is this old (spec #11).
const EXPIRES_AFTER_DAYS = 14;
// No cap, by the owner's choice (spec #98): RentCast bills past the plan's requests, and people are never turned away.
// The app still counts its requests in any 31 days, which covers every billing month, so the spending shows in its log.
export const COUNTED: RequestCap = { requests: Number.POSITIVE_INFINITY, days: 31 };
const endpoints: Record<ListingKind, string> = { sale: "listings/sale", rental: "listings/rental/long-term" };

// One saved Snapshot, in the repo's API cache format (CLAUDE.md, External APIs), under its first page's request: every
// page's Listings in one list, and whether every page arrived. A Snapshot saved before paging has no `complete`, and is
// complete only when its one page held the whole city.
const savedResponse = z.object({
  request: z.object({ method: z.string(), url: z.string() }),
  fetchedAt: z.iso.datetime(),
  total: z.number().int().nonnegative(),
  body: z.unknown(),
  complete: z.boolean().optional(),
});
type SavedResponse = z.infer<typeof savedResponse>;
type Request = SavedResponse["request"];
// A fetched Snapshot, which may be only some of its pages, or why there is none.
type Fetched = (SavedResponse & { error?: string }) | { error: string };

const isComplete = (saved: SavedResponse) => saved.complete ?? saved.total <= LIMIT;
const listingCount = (saved: SavedResponse) => (Array.isArray(saved.body) ? saved.body.length : 0);

// What a usable first page holds: a list of records and, since includeTotalCount=true, the city's match count.
const firstPage = z.object({
  total: z.string().regex(/^\d+$/).transform(Number),
  body: z.array(z.unknown()),
});
const laterPage = z.object({ body: z.array(z.unknown()) });

/** RentCast behind the Listings provider port: cache first, refreshed after 14 days, every page of a city (ADR 0008). */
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
  // every later search of an expired city send it again, and spend requests on calls that can't succeed.
  let failed: string | null = null;

  // One page, or why there is none. Never retried: a failure is reported, not repeated.
  async function send<T extends object>(
    request: Request,
    key: string,
    shape: z.ZodType<T>,
  ): Promise<T | { error: string }> {
    const fetched = await attempt(request, key, shape);
    if ("failed" in fetched) {
      failed = fetched.error;
      return { error: fetched.error };
    }
    return fetched;
  }

  async function attempt<T extends object>(
    request: Request,
    key: string,
    shape: z.ZodType<T>,
  ): Promise<T | { error: string } | { error: string; failed: true }> {
    const earlier = () => ({
      error: `RentCast failed earlier (${failed}), so no request is sent until the server restarts.`,
    });
    if (failed) return earlier();
    // Counted before sending, since a sent request is billed. There is no cap, so it is always taken. Another page may
    // fail while the count is written, so the check runs again after it.
    await ledger.take();
    if (failed) return earlier();
    const headers = { "X-Api-Key": key, Accept: "application/json" };
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    // A rejection may be any value, such as an abort reason, so it is wrapped rather than trusted to be an Error.
    const response = await fetch(request.url, { headers, signal }).catch((reason: unknown) => ({
      unreachable: reason,
    }));
    if ("unreachable" in response) {
      const why = response.unreachable instanceof Error ? response.unreachable.message : String(response.unreachable);
      return { error: `RentCast couldn't be reached: ${why}`, failed: true };
    }
    if (!response.ok) return { error: `RentCast answered ${response.status}.`, failed: true };
    const answer = shape.safeParse({
      total: response.headers.get("X-Total-Count") ?? undefined,
      body: await response.json().catch(() => undefined),
    });
    if (!answer.success)
      return { error: "RentCast's answer lacks a list or its total, so it wasn't saved.", failed: true };
    return answer.data;
  }

  // Every page of a city and kind: the first, whose count says how many follow, then the rest a few at a time. A page
  // that fails stops the rest, and the pages that arrived are kept as a Sample, so the requests spent aren't lost.
  async function fetchCity(first: Request, key: string): Promise<Fetched> {
    const fetchedAt = now().toISOString();
    const page = await send(first, key, firstPage);
    if ("error" in page) return page;
    const offsets = Array.from({ length: Math.ceil(page.total / LIMIT) - 1 }, (_, index) => (index + 1) * LIMIT);
    const later = await inTurns(offsets, PAGES_AT_ONCE, (offset) => {
      const url = new URL(first.url);
      url.searchParams.delete("includeTotalCount");
      url.searchParams.set("offset", String(offset));
      return send({ method: "GET", url: url.toString() }, key, laterPage);
    });
    const lost = later.find((answer): answer is { error: string } => "error" in answer);
    const body = [page.body, ...later.map((answer) => ("body" in answer ? answer.body : []))].flat();
    const snapshot = { request: first, fetchedAt, total: page.total, body, complete: lost === undefined };
    // The page that failed, rather than one sent beside it that found the failure already recorded.
    return lost ? { ...snapshot, error: failed ?? lost.error } : snapshot;
  }

  // Two first searches of one city and kind at once share one fetch of its pages, and its answer is saved once. A fetch
  // that lost pages never replaces a saved Snapshot holding as many Listings or more: that one is served instead.
  // shortcut: a Snapshot missing pages is fetched again whole, including the pages it has; fetch only the missing
  // pages if refetches of large cities show up in the request count.
  const pending = new Map<string, Promise<Fetched>>();
  const fetchOnce = (first: Request, key: string, file: string, kept: SavedResponse | null) => {
    const fetchAndSave = async (): Promise<Fetched> => {
      const fetched = await fetchCity(first, key);
      if (!("body" in fetched)) return fetched;
      const { error, ...snapshot } = fetched;
      if (error !== undefined && kept && listingCount(kept) >= listingCount(snapshot)) return { error };
      await writeWhole(file, snapshot);
      return fetched;
    };
    const fetching = pending.get(file) ?? fetchAndSave().finally(() => pending.delete(file));
    pending.set(file, fetching);
    return fetching;
  };

  return {
    async snapshot(city, kind, { cachedOnly = false } = {}) {
      const params = new URLSearchParams({
        ...partsOf(city),
        status: "Active",
        limit: String(LIMIT),
        includeTotalCount: "true",
      });
      // The first page's request, which the Snapshot is saved under.
      const request = { method: "GET", url: `https://api.rentcast.io/v1/${endpoints[kind]}?${params}` };
      const file = cacheFile(join(cacheDir, "rentcast"), request);

      const cached = await readSaved(file);
      const fresh = cached !== null && ageInDays(cached) < EXPIRES_AFTER_DAYS;
      const canFetch = live && apiKey !== undefined && !cachedOnly;
      // A fresh Snapshot missing pages, such as one saved before paging, is fetched again whole while live data is on.
      if (cached && fresh && (isComplete(cached) || !canFetch)) return toSnapshot(cached, "cache", ageInDays(cached));
      if (!canFetch) return cached ? toSnapshot(cached, "stale", ageInDays(cached)) : { missing: "notCached" };

      const fetched = await fetchOnce(request, apiKey, file, cached);
      const why = (reason: string) => `${city} ${kind}: ${reason}`;
      if ("body" in fetched) {
        const snapshot = toSnapshot(fetched, "live", 0);
        return fetched.error === undefined ? snapshot : { ...snapshot, error: why(fetched.error) };
      }
      const error = why(fetched.error);
      // The old Snapshot stays untouched, and is served with its age.
      return cached
        ? { ...toSnapshot(cached, fresh ? "cache" : "stale", ageInDays(cached)), error }
        : { missing: "unavailable", error };
    },
    requestsUsed: () => ledger.used(),
  };
}

// Runs the work over the items, at most this many at once, and answers in the items' order.
async function inTurns<T, R>(items: T[], atOnce: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
  return results;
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
  return { listings: saved.body, total: saved.total, complete: isComplete(saved), source, ageDays };
}
