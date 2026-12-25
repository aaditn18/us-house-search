import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { type CoveredCity, coveredCities } from "./covered-cities.ts";

/** Which RentCast listings endpoint a Snapshot comes from. */
export type ListingKind = "sale" | "rental";

/** Where a served Snapshot came from: the cache while fresh, a live request, or the cache past its expiry. */
export type Source = "cache" | "live" | "stale";

/**
 * The cached Listings from one provider search of one city (GLOSSARY.md: Snapshot), with its age in whole days.
 * A stale Snapshot carries why it couldn't be refreshed, when a request was tried and failed or was refused.
 */
export type Snapshot = { listings: unknown; complete: boolean; source: Source; ageDays: number; error?: string };

/** Why there is no Snapshot: none is cached and live fetching is off, or a request failed or was refused. */
export type NoSnapshot = { missing: "notCached" | "unavailable"; error?: string };

/** The Listings provider port: a city's Snapshot of one kind, and the requests used in the cap's window. */
export type ListingsProvider = {
  snapshot(city: CoveredCity, kind: ListingKind): Promise<Snapshot | NoSnapshot>;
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
const DAY_MS = 24 * 60 * 60 * 1000;
// A Snapshot is refreshed once it is this old (spec #11).
const EXPIRES_AFTER_DAYS = 14;
// RentCast bills past 50 requests a month and has no hard cap, so the app stops itself at 45 in any 31 days: that
// covers every billing month, whatever day it starts, and leaves room for a few manual requests.
export const CAP = { requests: 45, days: 31 };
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

// When each RentCast request was sent, newest last, so the cap counts the app's own requests.
const ledgerEntries = z.array(z.iso.datetime());

/** RentCast behind the Listings provider port: cache first, refreshed after 14 days, capped (ADR 0002). */
export function createRentCastProvider({
  cacheDir,
  apiKey,
  live,
  fetch = globalThis.fetch,
  now = () => new Date(),
}: RentCastSettings): ListingsProvider {
  const ledger = requestLedger(join(cacheDir, "ledger", "rentcast.json"), now);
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
    if (!(await ledger.take())) {
      return { error: `The app's cap of ${CAP.requests} RentCast requests in ${CAP.days} days is reached.` };
    }
    // shortcut: no in-flight dedupe, so two concurrent first searches of a city each fetch; keep a Map of pending
    // requests if live fetching ever serves more than one person at a time.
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

  return {
    async snapshot(city, kind) {
      const params = new URLSearchParams({
        ...coveredCities[city],
        status: "Active",
        limit: String(LIMIT),
        includeTotalCount: "true",
      });
      const request = { method: "GET", url: `https://api.rentcast.io/v1/${endpoints[kind]}?${params}` };
      const file = join(cacheDir, "rentcast", `${sha256(request.method, request.url, "")}.json`);

      const cached = await readSaved(file);
      if (cached && ageInDays(cached) < EXPIRES_AFTER_DAYS) return toSnapshot(cached, "cache", ageInDays(cached));
      if (!live || !apiKey) return cached ? toSnapshot(cached, "stale", ageInDays(cached)) : { missing: "notCached" };

      const fetched = await send(request, apiKey);
      if ("error" in fetched) {
        const error = `${city} ${kind}: ${fetched.error}`;
        // The old Snapshot stays untouched, and is served with its age.
        return cached
          ? { ...toSnapshot(cached, "stale", ageInDays(cached)), error }
          : { missing: "unavailable", error };
      }
      await writeWhole(file, fetched);
      return toSnapshot(fetched, "live", 0);
    },
    requestsUsed: () => ledger.used(),
  };
}

/**
 * The app's own count of RentCast requests, kept on disk so a restart doesn't reset it. Calls run one at a time, so
 * a city's sale and rental Snapshots, fetched together, can't both take the last request left.
 */
// shortcut: one process only, since two (the fill script beside a live server) could each write back their own list
// and drop a request; add a lock file if both ever run live together.
function requestLedger(file: string, now: () => Date) {
  let queue: Promise<unknown> = Promise.resolve();
  const inWindow = async () => {
    const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "[]";
      throw error;
    });
    const since = now().getTime() - CAP.days * DAY_MS;
    return ledgerEntries.parse(JSON.parse(text)).filter((sent) => Date.parse(sent) > since);
  };
  const serially = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  };
  return {
    used: () => serially(async () => (await inWindow()).length),
    /** Records one request about to be sent, or answers false at the cap. Counted before sending, since a sent request is billed. */
    take: () =>
      serially(async () => {
        const sent = await inWindow();
        if (sent.length >= CAP.requests) return false;
        await writeWhole(file, [...sent, now().toISOString()]);
        return true;
      }),
  };
}

// Written whole to a temp file of its own, then renamed, so neither an interrupted write nor two writes at once can
// leave a half file that breaks the city or the count.
async function writeWhole(file: string, value: unknown): Promise<void> {
  const temp = `${file}.${randomUUID()}.tmp`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(temp, JSON.stringify(value));
  await rename(temp, file);
}

function sha256(method: string, url: string, body: string): string {
  return createHash("sha256")
    .update(JSON.stringify([method, url, body]))
    .digest("hex");
}

async function readSaved(file: string): Promise<SavedResponse | null> {
  const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  return text === null ? null : savedResponse.parse(JSON.parse(text));
}

function toSnapshot(saved: SavedResponse, source: Source, ageDays: number): Snapshot {
  return { listings: saved.body, complete: saved.total <= LIMIT, source, ageDays };
}
