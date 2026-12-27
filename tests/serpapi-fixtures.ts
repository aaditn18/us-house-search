import { readdir, readFile } from "node:fs/promises";

/** One answer the spike (#69) saved: SerpApi's request without its key, when it was fetched, and the answer. */
type Recorded = { request: { method: string; url: string }; fetchedAt: string; body: Record<string, unknown> };

const dir = new URL("./fixtures/serpapi/", import.meta.url);

/** The spike's six recorded zillow_property answers, by fixture name, such as "windslow". */
export const recorded: Record<string, Recorded> = Object.fromEntries(
  await Promise.all(
    (await readdir(dir)).map(async (name) => [
      name.replace(/\.json$/, ""),
      JSON.parse(await readFile(new URL(name, dir), "utf8")) as Recorded,
    ]),
  ),
);

// SerpApi's documented answer to a search with no results: a 200 whose JSON holds this `error` and no results.
const noResults = { error: "Zillow hasn't returned any results for this query." };

type Served = { status: number; body: unknown } | { unreachable: unknown };

/**
 * A fake of SerpApi's search endpoint for the zillow_property engine: it answers each address the spike recorded with
 * its recorded answer, and any other with SerpApi's no-results answer, unless `serve` gives one answer for every
 * request. Records every request it receives.
 */
export function fakeSerpApi(serve?: Served) {
  const requests: URL[] = [];
  const byAddress = new Map(
    Object.values(recorded).map(({ request, body }) => [new URL(request.url).searchParams.get("address"), body]),
  );
  const fetch = async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push(url);
    if (serve && "unreachable" in serve) throw serve.unreachable;
    const answer = serve ?? { status: 200, body: byAddress.get(url.searchParams.get("address")) ?? noResults };
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { fetch, requests };
}

/** The address of each test Home as SerpApi was asked for it, which is its Home's address. */
export const testHomes = {
  deVerne: { line: "2006 De Verne St", city: "Austin", state: "TX", zip: "78704" },
  windslow: { line: "6301 Windslow Ct", city: "Austin", state: "TX", zip: "78723" },
  westAve: { line: "222 West Ave, Unit 2304", city: "Austin", state: "TX", zip: "78701" },
  norwegianWood: { line: "11716 Norwegian Wood Dr", city: "Austin", state: "TX", zip: "78758" },
  duval: { line: "4909 Duval St", city: "Austin", state: "TX", zip: "78751" },
  duvalApt: { line: "3000 Duval St, Apt 303", city: "Austin", state: "TX", zip: "78705" },
};
