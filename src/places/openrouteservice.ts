import { join } from "node:path";
import { z } from "zod";
import { cacheFile, readJson, unreachable, writeWhole } from "../cache/api-cache.ts";
import type { Point } from "./geoapify-places.ts";

/** The most pairs (starting points times places) one matrix request takes on the free plan. */
export const PAIRS_MOST = 3_500;
// 500 Homes to 7 places took 0.5 s in the spike.
const TIMEOUT_MS = 30_000;

const request = { method: "POST", url: "https://api.heigit.org/openrouteservice/v2/matrix/driving-car" };

/** One row per starting point, one value per place; null for a pair no road joins. */
type Matrix = (number | null)[][];

type Metric = { asks: { metrics: ["distance"]; units: "mi" } | { metrics: ["duration"] }; answers: string };
const distance: Metric = { asks: { metrics: ["distance"], units: "mi" }, answers: "distances" };
const duration: Metric = { asks: { metrics: ["duration"] }, answers: "durations" };

// Bare coordinates and nothing else, as OpenRouteService's terms ask (ADR 0007).
const bodyFor = (from: Point[], to: Point[], { asks }: Metric) =>
  JSON.stringify({
    locations: [...from, ...to].map(({ lng, lat }) => [lng, lat]),
    sources: from.map((_, index) => String(index)),
    destinations: to.map((_, index) => String(from.length + index)),
    ...asks,
  });

// The answer's values, or null unless there is one for every pair asked.
function matrixIn(body: unknown, from: Point[], to: Point[], { answers }: Metric): Matrix | null {
  const answer = z
    .object({ [answers]: z.array(z.array(z.number().nonnegative().nullable()).length(to.length)).length(from.length) })
    .safeParse(body);
  return answer.success ? (answer.data[answers] ?? null) : null;
}

type Sending = { key: string; fetch: typeof globalThis.fetch; signal: AbortSignal };

// One request, never retried: its body, or why there is none.
async function send(
  requestBody: string,
  { key, fetch, signal }: Sending,
): Promise<{ body: unknown } | { error: string }> {
  const response = await fetch(request.url, {
    method: request.method,
    headers: { Authorization: key, "Content-Type": "application/json" },
    body: requestBody,
    signal,
  }).catch(unreachable);
  if ("unreachable" in response) return { error: `OpenRouteService couldn't be reached (${response.unreachable}).` };
  if (!response.ok) return { error: `OpenRouteService answered ${response.status}.` };
  return { body: await response.json().catch(() => null) };
}

export type OpenRouteServiceSettings = {
  key: string;
  /** The API cache root; each answer is saved in its `openrouteservice` folder. */
  cacheDir: string;
  fetch: typeof globalThis.fetch;
  now: () => Date;
};

/**
 * The miles by road from each point to each place, or why there are none; `sent` says whether it took a request. A
 * saved answer to the same question is used again.
 */
export async function roadMiles(
  from: Point[],
  to: Point[],
  { key, cacheDir, fetch, now }: OpenRouteServiceSettings,
): Promise<{ miles: Matrix; sent: boolean } | { error: string }> {
  const requestBody = bodyFor(from, to, distance);
  const file = cacheFile(join(cacheDir, "openrouteservice"), request, requestBody);
  // A saved answer that can't be read counts as none, so it is asked for again and replaced.
  const saved = z.object({ body: z.unknown() }).safeParse(await readJson(file).catch(() => null));
  const savedMiles = saved.success ? matrixIn(saved.data.body, from, to, distance) : null;
  if (savedMiles) return { miles: savedMiles, sent: false };

  const answer = await send(requestBody, { key, fetch, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if ("error" in answer) return answer;
  const miles = matrixIn(answer.body, from, to, distance);
  if (!miles) return { error: "OpenRouteService's answer wasn't a distance for every pair." };
  await writeWhole(file, { request, requestBody, fetchedAt: now().toISOString(), body: answer.body });
  return { miles, sent: true };
}

/**
 * The seconds' drive from each point to each place, or why there are none. Never saved to a file, since a place here is
 * somewhere in a person's life (ADR 0007).
 */
export async function driveSeconds(
  from: Point[],
  to: Point[],
  sending: Sending,
): Promise<{ seconds: Matrix } | { error: string }> {
  const answer = await send(bodyFor(from, to, duration), sending);
  if ("error" in answer) return answer;
  const seconds = matrixIn(answer.body, from, to, duration);
  return seconds ? { seconds } : { error: "OpenRouteService's answer wasn't a drive for every pair." };
}
