import { join } from "node:path";
import { z } from "zod";
import { cacheFile, writeWhole } from "../cache/api-cache.ts";
import type { Point } from "./geoapify-places.ts";

/** The most pairs (starting points times places) one matrix request takes on the free plan. */
export const PAIRS_MOST = 3_500;
// 500 Homes to 7 places took 0.5 s in the spike.
const TIMEOUT_MS = 30_000;

const request = { method: "POST", url: "https://api.heigit.org/openrouteservice/v2/matrix/driving-car" };

// One row per starting point; null for a pair no road joins.
const matrixAnswer = z.object({ distances: z.array(z.array(z.number().nonnegative().nullable())) });

export type OpenRouteServiceSettings = {
  key: string;
  /** The API cache root; each answer is saved in its `openrouteservice` folder. */
  cacheDir: string;
  fetch: typeof globalThis.fetch;
  now: () => Date;
};

/**
 * The miles by road from each point to each place, one row per point, or why there are none. One request, never
 * retried, holding bare coordinates only, as OpenRouteService's terms ask (ADR 0007).
 */
export async function roadMiles(
  from: Point[],
  to: Point[],
  { key, cacheDir, fetch, now }: OpenRouteServiceSettings,
): Promise<{ miles: (number | null)[][] } | { error: string }> {
  const requestBody = JSON.stringify({
    locations: [...from, ...to].map(({ lng, lat }) => [lng, lat]),
    sources: from.map((_, index) => String(index)),
    destinations: to.map((_, index) => String(from.length + index)),
    metrics: ["distance"],
    units: "mi",
  });
  const response = await fetch(request.url, {
    method: request.method,
    headers: { Authorization: key, "Content-Type": "application/json" },
    body: requestBody,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((reason: unknown) => {
    const failure = reason as { cause?: { code?: unknown }; name?: unknown } | null;
    return { unreachable: String(failure?.cause?.code ?? failure?.name ?? "no code") };
  });
  if ("unreachable" in response) return { error: `OpenRouteService couldn't be reached (${response.unreachable}).` };
  if (!response.ok) return { error: `OpenRouteService answered ${response.status}.` };
  const body: unknown = await response.json().catch(() => null);
  const answer = matrixAnswer.safeParse(body);
  const miles = answer.success ? answer.data.distances : [];
  if (miles.length !== from.length || miles.some((row) => row.length !== to.length)) {
    return { error: "OpenRouteService's answer wasn't a distance for every pair." };
  }
  await writeWhole(cacheFile(join(cacheDir, "openrouteservice"), request, requestBody), {
    request,
    requestBody,
    fetchedAt: now().toISOString(),
    body,
  });
  return { miles };
}
