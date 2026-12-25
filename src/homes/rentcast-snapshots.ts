import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { type CoveredCity, coveredCities } from "./covered-cities.ts";

/** Which RentCast listings endpoint a Snapshot comes from. */
export type ListingKind = "sale" | "rental";

/** The cached Listings from one provider search of one city (GLOSSARY.md: Snapshot). */
export type Snapshot = { listings: unknown; complete: boolean };

/** The Listings provider port: a city's Snapshot of one kind, or null when none is cached and none may be fetched. */
export type ListingsProvider = { snapshot(city: CoveredCity, kind: ListingKind): Promise<Snapshot | null> };

export type RentCastSettings = {
  /** The API cache root; RentCast responses go in its `rentcast` folder. */
  cacheDir: string;
  apiKey: string | undefined;
  /** Whether a missing Snapshot may be fetched from RentCast, which costs one request of the month's 50. */
  live: boolean;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
};

// RentCast's most per request; a city with more Listings than this is cached as a Sample (ADR 0002).
const LIMIT = 500;
const endpoints: Record<ListingKind, string> = { sale: "listings/sale", rental: "listings/rental/long-term" };

// One saved response, in the repo's API cache format (CLAUDE.md, External APIs).
const savedResponse = z.object({
  request: z.object({ method: z.string(), url: z.string() }),
  fetchedAt: z.string(),
  total: z.number().int().nonnegative(),
  body: z.unknown(),
});
type SavedResponse = z.infer<typeof savedResponse>;

// What a usable RentCast answer holds: a list of records and, since includeTotalCount=true, the match count.
const rentCastAnswer = z.object({
  total: z.string().regex(/^\d+$/).transform(Number),
  body: z.array(z.unknown()),
});

/** RentCast behind the Listings provider port, cache first (ADR 0002). */
export function createRentCastProvider({
  cacheDir,
  apiKey,
  live,
  fetch = globalThis.fetch,
  now = () => new Date(),
}: RentCastSettings): ListingsProvider {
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
      if (cached) return toSnapshot(cached);
      if (!live || !apiKey) return null;

      // shortcut: no in-flight dedupe, so two concurrent first searches of a city each fetch; keep a Map of pending
      // requests if live fetching ever serves more than one person at a time.

      const response = await fetch(request.url, { headers: { "X-Api-Key": apiKey, Accept: "application/json" } });
      if (!response.ok) throw new Error(`RentCast answered ${response.status} for ${city}'s ${kind} listings.`);
      const answer = rentCastAnswer.safeParse({
        total: response.headers.get("X-Total-Count") ?? undefined,
        body: await response.json().catch(() => undefined),
      });
      if (!answer.success) {
        throw new Error(
          `RentCast's answer for ${city}'s ${kind} listings lacks a list or its total, so it wasn't saved.`,
        );
      }
      const saved: SavedResponse = { request, fetchedAt: now().toISOString(), ...answer.data };
      // Written whole then renamed, so an interrupted write never leaves a half file that breaks the city.
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.tmp`, JSON.stringify(saved));
      await rename(`${file}.tmp`, file);
      return toSnapshot(saved);
    },
  };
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

function toSnapshot(saved: SavedResponse): Snapshot {
  return { listings: saved.body, complete: saved.total <= LIMIT };
}
