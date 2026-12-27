import { readFile } from "node:fs/promises";

type Feature = { properties: { name?: string; lon: number; lat: number; categories: string[] } };

const recorded = async (path: string) =>
  JSON.parse(await readFile(new URL(`./fixtures/${path}.json`, import.meta.url), "utf8"));

/** Six real Austin gyms from the list recorded on 2026-12-27, one with no name, trimmed to the fields used. */
export const austinGyms: { type: string; features: Feature[] } = await recorded("geoapify/austin-gyms");

/** Three real places of each other kind, from the lists recorded the same day, by the categories that ask for them. */
export const austinLists: Record<string, Feature[]> = {
  "commercial.supermarket": (await recorded("geoapify/austin-groceries")).features,
  "education.school": (await recorded("geoapify/austin-schools")).features,
  "service.cleaning.laundry": (await recorded("geoapify/austin-laundries")).features,
};

/** OpenRouteService's real answer, recorded the same day, cut to one Home and three places: 1.49, 1.72 and 1.65 mi. */
export const austinRoadMiles: unknown = await recorded("openrouteservice/austin-road-miles");

/** Where one request's pair starts and ends, as [longitude, latitude]. */
type Pair = { from: [number, number]; to: [number, number] };

/**
 * A fake of the two providers behind Everyday Places. Geoapify's places endpoint serves the recorded gyms for the gym
 * categories and no places for any other kind; OpenRouteService's matrix answers `miles` for each pair, null when no
 * road joins it. `down` makes a provider answer 503. Records every request it receives.
 */
export function fakePlaceProviders({
  miles = () => 1,
  lists = {},
}: {
  miles?: (pair: Pair) => number | null;
  lists?: Record<string, Feature[]>;
} = {}) {
  const listRequests: URL[] = [];
  const matrixRequests: { headers: Headers; body: Record<string, unknown> & { locations: [number, number][] } }[] = [];
  const down = { geoapify: false, openRouteService: false };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === "api.geoapify.com") {
      listRequests.push(url);
      if (down.geoapify) return json({ statusCode: 503, message: "Service Unavailable" }, 503);
      const wanted = url.searchParams.get("categories") ?? "";
      const all = lists[wanted] ?? (wanted.startsWith("sport.fitness") ? austinGyms.features : []);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const features = all.slice(offset, offset + Number(url.searchParams.get("limit")));
      return json({ type: "FeatureCollection", features });
    }
    const body = JSON.parse(String(init?.body));
    matrixRequests.push({ headers: new Headers(init?.headers), body });
    if (down.openRouteService) return json({ error: "Service Unavailable" }, 503);
    const at = (index: string) => body.locations[Number(index)];
    return json({
      distances: body.sources.map((from: string) =>
        body.destinations.map((to: string) => miles({ from: at(from), to: at(to) })),
      ),
    });
  };
  return { fetch, listRequests, matrixRequests, down };
}
