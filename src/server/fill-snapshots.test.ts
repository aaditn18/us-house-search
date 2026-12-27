import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { fakeCityLookups } from "../../tests/city-fixtures.ts";
import { emptyCacheDir, fakeRentCast } from "../../tests/rentcast-fixtures.ts";
import { createRentCastProvider } from "../homes/rentcast-snapshots.ts";
import { createCityLookup } from "../places/city-lookup.ts";

type Run = { code: number; stdout: string; stderr: string };

// The command as `npm run fill-snapshots` runs it. Its network is off, so it can never reach a provider: what it
// needs must already be in the cache.
async function fill(city: string, settings: Record<string, string> = {}): Promise<Run> {
  const env = { PATH: process.env.PATH ?? "", CACHE_DIR: await emptyCacheDir(), ...settings };
  const script = fileURLToPath(new URL("./fill-snapshots.ts", import.meta.url));
  const offline = fileURLToPath(new URL("../../tests/offline.mjs", import.meta.url));
  return promisify(execFile)(process.execPath, ["--import", offline, script, city], { env }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (error: Run) => ({ code: error.code, stdout: error.stdout, stderr: error.stderr }),
  );
}

test.each(["Austin", "Texas", "Springfield, XX"])(
  "fill-snapshots refuses %s, which isn't a city and its state",
  async (city) => {
    const { code, stderr } = await fill(city);

    expect(code).toBe(1);
    expect(stderr).toContain('Name one US city and its two-letter state, as "City, ST".');
  },
);

test("fill-snapshots takes any city with its state, and asks for the RentCast key before any request", async () => {
  const { code, stderr } = await fill("Boise, ID");

  expect(code).toBe(1);
  expect(stderr).toContain("Set RENTCAST_API_KEY");
});

test("fill-snapshots looks the city up, reads its fresh Snapshots, and prints the request counter", async () => {
  const cacheDir = await emptyCacheDir();
  // A search of the city a moment ago: its lookup and both Snapshots saved, and 2 RentCast requests counted.
  await createCityLookup({ geoapifyKey: "test-key", cacheDir, fetch: fakeCityLookups().fetch, log: () => {} }).find(
    "Boise, ID",
  );
  const provider = createRentCastProvider({ cacheDir, apiKey: "test-key", live: true, fetch: fakeRentCast().fetch });
  await provider.snapshot("Boise, ID", "sale");
  await provider.snapshot("Boise, ID", "rental");

  const { code, stdout } = await fill("boise, id", {
    CACHE_DIR: cacheDir,
    RENTCAST_API_KEY: "test-key",
    GEOAPIFY_API_KEY: "test-key",
  });

  expect(code).toBe(0);
  expect(stdout.trim().split("\n")).toEqual([
    "Boise, ID sale: 8 Listings (cache).",
    "Boise, ID rental: 2 Listings (cache).",
    "RentCast requests in the last 31 days: 2.",
  ]);
});
