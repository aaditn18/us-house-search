// Prototype for spike #69 (logic question: what does SerpApi's Zillow lookup return for our six test Homes?).
// Throwaway: it lives only on prototype/open-one-home. The owner runs it with `npm run -s spike:serpapi`, so the six
// requests and the key stay in their hands. A Home already in the cache sends no request; the first failure stops it.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cacheFile, readJson, writeWhole } from "../cache/api-cache.ts";
import { readSettings } from "./settings.ts";

const HOMES = [
  ["de-verne", "2006 De Verne St, Austin, TX 78704"],
  ["windslow", "6301 Windslow Ct, Austin, TX 78723"],
  ["west-ave-unit-2304", "222 West Ave, Unit 2304, Austin, TX 78701"],
  ["norwegian-wood", "11716 Norwegian Wood Dr, Austin, TX 78758"],
  ["4909-duval", "4909 Duval St, Austin, TX 78751"],
  ["3000-duval-apt-303", "3000 Duval St, Apt 303, Austin, TX 78705"],
] as const;

const key = process.env.SERPAPI_API_KEY;
if (!key) {
  console.error("SERPAPI_API_KEY is not set in .env, so no request was sent.");
  process.exit(1);
}
// The most requests this run may send, such as `npm run -s spike:serpapi -- 1`; all six when left out.
let requestsLeft = Number(process.argv[2] ?? HOMES.length);
const dir = join(readSettings().rentCast.cacheDir, "serpapi");
const fixtures = new URL("../../tests/fixtures/serpapi/", import.meta.url);
await mkdir(fixtures, { recursive: true });

for (const [slug, address] of HOMES) {
  const params = new URLSearchParams({ engine: "zillow_property", address });
  const request = { method: "GET", url: `https://serpapi.com/search.json?${params}` };
  const file = cacheFile(dir, request);
  let saved = (await readJson(file)) as { body: unknown } | null;
  if (saved) {
    console.log(`${slug}: from the cache, no request sent`);
  } else if (requestsLeft < 1) {
    console.log(`${slug}: not cached, and this run's requests are used up`);
    continue;
  } else {
    requestsLeft -= 1;
    const withKey = new URL(request.url);
    withKey.searchParams.set("api_key", key);
    const response = await fetch(withKey).catch(() => null);
    // Only the status is printed: an error's own message can quote the URL, and with it the key.
    if (!response?.ok) {
      console.error(`${slug}: SerpApi answered ${response?.status ?? "nothing"}. Stopping; no request is retried.`);
      process.exit(1);
    }
    saved = { body: await response.json() };
    await writeWhole(file, { request, fetchedAt: new Date().toISOString(), body: saved.body });
    console.log(`${slug}: fetched and cached`);
  }
  // The committed fixture leaves out search_metadata: its links name our account's search archive.
  const { search_metadata: _account, ...answer } = saved.body as Record<string, unknown>;
  await writeFile(new URL(`${slug}.json`, fixtures), `${JSON.stringify(answer, null, 2)}\n`);
}
console.log("Done: the answers are in the API cache and in tests/fixtures/serpapi/.");
