import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CityArea, createCityLookup } from "../src/places/city-lookup.ts";

const recorded = async (name: string) =>
  JSON.parse(await readFile(new URL(`./fixtures/geoapify/${name}.json`, import.meta.url), "utf8"));

/** Geoapify's real answer for the city "Austin, TX", recorded on 2026-12-28. */
export const austinLookup: { results: Record<string, unknown>[] } = await recorded("city-austin-tx");
/** Geoapify's real answer for the misspelled "Austn, TX", recorded the same day: no results at all. */
export const misspeltLookup: unknown = await recorded("city-austn-tx");

// Words as Geoapify spells a city's name: each one capitalized.
const spelled = (words: string) => words.toLowerCase().replaceAll(/\b\w/g, (letter) => letter.toUpperCase());

/**
 * A fake of Geoapify's geocoding search for cities. "Austn, TX" gets the recorded empty answer; any other city gets the
 * recorded Austin answer under the asked city's name, capitalized as Geoapify spells names, and its state. `down` makes
 * it answer 503, and `results` answers these results instead, or `raw` this text. Records every request it receives.
 */
export function fakeCityLookups() {
  const requests: URL[] = [];
  const down = { geoapify: false };
  const instead: { results?: Record<string, unknown>[]; raw?: string } = {};
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetch = async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push(url);
    if (down.geoapify) return json({ statusCode: 503, message: "Service Unavailable" }, 503);
    if (instead.raw !== undefined) return new Response(instead.raw, { status: 200 });
    if (instead.results) return json({ results: instead.results });
    const text = url.searchParams.get("text") ?? "";
    if (text.toLowerCase() === "austn, tx") return json(misspeltLookup);
    const [name = "", state = ""] = text.split(",").map((part) => part.trim());
    const [austin] = austinLookup.results;
    return json({
      results: [{ ...austin, city: spelled(name), name: spelled(name), state_code: state.toUpperCase() }],
    });
  };
  return { fetch, requests, down, instead };
}

/** Austin's area as the city lookup finds it in the recorded answer: what commutes and Everyday Places search within. */
export const austinArea: CityArea = await (async () => {
  const lookup = createCityLookup({
    geoapifyKey: "test-key",
    cacheDir: await mkdtemp(join(tmpdir(), "cities-")),
    fetch: fakeCityLookups().fetch,
    log: () => {},
  });
  const found = await lookup.find("Austin, TX");
  if ("notFound" in found || !found.area) throw new Error("The recorded Austin lookup no longer finds Austin.");
  return found.area;
})();
