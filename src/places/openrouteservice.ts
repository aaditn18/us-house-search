import { join } from "node:path";
import { z } from "zod";
import { cacheFile, readJson, unreachable, writeWhole } from "../cache/api-cache.ts";
import type { Point } from "./geoapify-places.ts";

/** The most pairs (starting points times places) one matrix request takes on the free plan. */
export const PAIRS_MOST = 3_500;
// 500 Homes to 7 places took 0.5 s in the spike.
const TIMEOUT_MS = 30_000;

const request = { method: "POST", url: "https://api.heigit.org/openrouteservice/v2/matrix/driving-car" };

// One row per starting point; null for a pair no road joins.
const matrixAnswer = z.object({ distances: z.array(z.array(z.number().nonnegative().nullable())) });

// The answer's distances, or null unless there is one for every pair asked.
function milesIn(body: unknown, rows: number, columns: number): (number | null)[][] | null {
  const answer = matrixAnswer.safeParse(body);
  if (!answer.success) return null;
  const { distances } = answer.data;
  return distances.length === rows && distances.every((row) => row.length === columns) ? distances : null;
}

export type OpenRouteServiceSettings = {
  key: string;
  /** The API cache root; each answer is saved in its `openrouteservice` folder. */
  cacheDir: string;
  fetch: typeof globalThis.fetch;
  now: () => Date;
};

/**
 * The miles by road from each point to each place, one row per point, or why there are none; `sent` says whether it
 * took a request. A saved answer to the same question is used again. Otherwise it is one request, never retried,
 * holding bare coordinates only, as OpenRouteService's terms ask (ADR 0007).
 */
export async function roadMiles(
  from: Point[],
  to: Point[],
  { key, cacheDir, fetch, now }: OpenRouteServiceSettings,
): Promise<{ miles: (number | null)[][]; sent: boolean } | { error: string }> {
  const requestBody = JSON.stringify({
    locations: [...from, ...to].map(({ lng, lat }) => [lng, lat]),
    sources: from.map((_, index) => String(index)),
    destinations: to.map((_, index) => String(from.length + index)),
    metrics: ["distance"],
    units: "mi",
  });
  const file = cacheFile(join(cacheDir, "openrouteservice"), request, requestBody);
  // A saved answer that can't be read counts as none, so it is asked for again and replaced.
  const saved = z.object({ body: z.unknown() }).safeParse(await readJson(file).catch(() => null));
  const savedMiles = saved.success ? milesIn(saved.data.body, from.length, to.length) : null;
  if (savedMiles) return { miles: savedMiles, sent: false };

  const response = await fetch(request.url, {
    method: request.method,
    headers: { Authorization: key, "Content-Type": "application/json" },
    body: requestBody,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(unreachable);
  if ("unreachable" in response) return { error: `OpenRouteService couldn't be reached (${response.unreachable}).` };
  if (!response.ok) return { error: `OpenRouteService answered ${response.status}.` };
  const body: unknown = await response.json().catch(() => null);
  const miles = milesIn(body, from.length, to.length);
  if (!miles) return { error: "OpenRouteService's answer wasn't a distance for every pair." };
  await writeWhole(file, { request, requestBody, fetchedAt: now().toISOString(), body });
  return { miles, sent: true };
}
