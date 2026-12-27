import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { expect, test, vi } from "vitest";
import { emptyCacheDir } from "../../tests/rentcast-fixtures.ts";
import { fakeSerpApi, recorded, testHomes } from "../../tests/serpapi-fixtures.ts";
import { cacheFile, writeWhole } from "../cache/api-cache.ts";
import type { Home } from "../homes/home.ts";
import { createSerpApiPhotos } from "./serpapi-photos.ts";

const DAY = 24 * 60 * 60 * 1000;
const day0 = new Date("2026-12-27T12:00:00.000Z");
const onDay = (days: number) => () => new Date(day0.getTime() + days * DAY);
const apiKey = "serp-secret-key";

async function photosWith({
  serpApi = fakeSerpApi(),
  cacheDir,
  day = 0,
}: {
  serpApi?: ReturnType<typeof fakeSerpApi>;
  cacheDir?: string;
  day?: number;
} = {}) {
  const dir = cacheDir ?? (await emptyCacheDir());
  const photos = createSerpApiPhotos({
    source: "serpapi",
    apiKey,
    cacheDir: dir,
    fetch: serpApi.fetch,
    now: onDay(day),
  });
  if (!photos) throw new Error("Photos should be on with a key and the serpapi source.");
  return { photos, serpApi, cacheDir: dir };
}

// An address no recorded answer has, numbered, so each one costs its own request.
const street = (n: number): Home["address"] => ({ line: `${n} Test St`, city: "Austin", state: "TX", zip: "78701" });

test("a lookup by full address answers the listing photos and the Zillow facts, from one zillow_property request", async () => {
  const { photos, serpApi } = await photosWith();

  const found = await photos.lookUp(testHomes.windslow);

  expect(serpApi.requests).toHaveLength(1);
  const [sent] = serpApi.requests;
  expect(`${sent?.origin}${sent?.pathname}`).toBe("https://serpapi.com/search.json");
  expect(Object.fromEntries(sent?.searchParams ?? [])).toEqual({
    engine: "zillow_property",
    address: "6301 Windslow Ct, Austin, TX 78723",
    api_key: apiKey,
  });
  if (!("photos" in found)) throw new Error(`Expected photos, got ${JSON.stringify(found)}`);
  expect(found.source).toBe("live");
  expect(found.photos).toHaveLength(5);
  expect(found.photos[0]).toBe(
    "https://photos.zillowstatic.com/fp/30ddc56aded683c66930977c218ee811-uncropped_scaled_within_1536_1152.jpg",
  );
  expect(found.photos[4]).toBe(
    "https://photos.zillowstatic.com/fp/56d4dcffd4919d2db0b128f4895c6852-uncropped_scaled_within_1536_1152.jpg",
  );
  expect(found.facts.description).toMatch(/^WINDSOR PARK \| CUL-DE-SAC LOCATION/);
  expect(found.facts.monthlyHoaFee).toBeNull();
  expect(found.facts.schools).toEqual([
    { name: "Harris Elementary School", rating: 4, distanceMiles: 2.3 },
    { name: "Webb Middle School", rating: 2, distanceMiles: 2.1 },
    { name: "Northeast Early College High School", rating: 3, distanceMiles: 1 },
  ]);
  expect(found.facts.taxHistory).toHaveLength(23);
  expect(found.facts.taxHistory.slice(0, 2)).toEqual([
    { year: 2026, taxPaid: 4781.96, value: 319414 },
    { year: 2025, taxPaid: 7519.26, value: 367423 },
  ]);
  expect(found.facts.priceHistory).toEqual([
    { date: "2013-05-29", event: "Sold", price: null, source: "Public Record" },
    { date: "2013-04-25", event: "Pending sale", price: 196800, source: "RE/MAX METRO REALTY" },
    { date: "2013-04-23", event: "Listed for sale", price: 196800, source: "RE/MAX METRO REALTY" },
    { date: "2012-12-01", event: "Listing removed", price: 180000, source: "Owner" },
    { date: "2012-09-23", event: "Listed for sale", price: 185000, source: "Owner" },
  ]);
});

test("a condo's answer has its monthly HOA fee, and a rental with no tax history has an empty one", async () => {
  const { photos } = await photosWith();

  const condo = await photos.lookUp(testHomes.westAve);
  const rental = await photos.lookUp(testHomes.duvalApt);

  expect(condo).toMatchObject({ facts: { monthlyHoaFee: 679 } });
  expect((condo as { photos: string[] }).photos).toHaveLength(14);
  expect(rental).toMatchObject({ facts: { taxHistory: [] } });
  expect((rental as { photos: string[] }).photos).toHaveLength(24);
});

test("a photo address on any host but Zillow's image servers is dropped, so the widget loads none from elsewhere", async () => {
  const { body } = recorded.windslow as { body: Record<string, unknown> };
  const results = body.property_results as Record<string, unknown>;
  const altered = {
    ...body,
    property_results: { ...results, images: ["https://evil.example/a.jpg", "http://photos.zillowstatic.com/b.jpg"] },
  };
  const { photos } = await photosWith({ serpApi: fakeSerpApi({ status: 200, body: altered }) });

  expect(await photos.lookUp(testHomes.windslow)).toMatchObject({ photos: [] });
});

test("an answer is saved in the repo's API cache without the key, and a second lookup within 14 days sends nothing", async () => {
  const { photos, serpApi, cacheDir } = await photosWith();
  await photos.lookUp(testHomes.windslow);

  const again = await photos.lookUp(testHomes.windslow);
  const { photos: restarted } = await photosWith({ cacheDir, serpApi, day: 13 });
  const afterRestart = await restarted.lookUp(testHomes.windslow);

  expect(serpApi.requests).toHaveLength(1);
  expect(again).toMatchObject({ source: "cache" });
  expect(afterRestart).toMatchObject({ source: "cache" });
  expect((afterRestart as { photos: string[] }).photos).toHaveLength(5);
  const saved = await readdir(join(cacheDir, "serpapi"));
  expect(saved).toHaveLength(1);
  const text = await readFile(join(cacheDir, "serpapi", saved[0] ?? ""), "utf8");
  expect(text).not.toContain(apiKey);
  expect(JSON.parse(text)).toMatchObject({
    request: recorded.windslow?.request,
    fetchedAt: day0.toISOString(),
  });
});

test("an answer 14 days old is fetched again", async () => {
  const { serpApi, cacheDir } = await photosWith();
  const { photos } = await photosWith({ cacheDir, serpApi });
  await photos.lookUp(testHomes.windslow);

  const { photos: later } = await photosWith({ cacheDir, serpApi, day: 14 });
  const refreshed = await later.lookUp(testHomes.windslow);

  expect(serpApi.requests).toHaveLength(2);
  expect(refreshed).toMatchObject({ source: "live" });
});

test("the spike's six saved answers are served from the cache with no request", async () => {
  const cacheDir = await emptyCacheDir();
  for (const answer of Object.values(recorded)) {
    await writeWhole(cacheFile(join(cacheDir, "serpapi"), answer.request), answer);
  }
  const { photos, serpApi } = await photosWith({ cacheDir });

  const found = await Promise.all(Object.values(testHomes).map((address) => photos.lookUp(address)));

  expect(serpApi.requests).toEqual([]);
  // Each Home's photo count as the spike found it, on Zillow's page too.
  expect(found.map((answer) => ("photos" in answer ? answer.photos.length : answer))).toEqual([70, 5, 14, 35, 4, 24]);
});

test("the 201st request in 31 days is not sent, the count survives a restart, and the oldest age out", async () => {
  const { photos, serpApi, cacheDir } = await photosWith();
  for (let n = 1; n <= 200; n++) await photos.lookUp(street(n));
  expect(serpApi.requests).toHaveLength(200);

  const { photos: restarted, serpApi: afterRestart } = await photosWith({ cacheDir, day: 30 });
  const capped = await restarted.lookUp(testHomes.windslow);
  const usedOnDay30 = await restarted.requestsUsed();
  const { photos: later, serpApi: agedOut } = await photosWith({ cacheDir, day: 32 });
  const sentAgain = await later.lookUp(testHomes.windslow);

  expect(usedOnDay30).toBe(200);
  expect(capped).toEqual({ noPhotos: "capped" });
  expect(afterRestart.requests).toEqual([]);
  expect(sentAgain).toMatchObject({ source: "live" });
  expect(agedOut.requests).toHaveLength(1);
}, 20_000);

test.each([
  ["an error status", { status: 401, body: { error: "Invalid API key." } }],
  ["an answer with no property", { status: 200, body: { search_parameters: {} } }],
  ["a network error", { unreachable: new TypeError("fetch failed") }],
  ["a rejection that isn't an Error", { unreachable: "aborted" }],
  ["a timeout", { unreachable: new DOMException("The operation timed out.", "TimeoutError") }],
  // Only SerpApi's no-results wording means not found: any other error, such as an account's, is a failure.
  ["an error that isn't no results", { status: 200, body: { error: "Your account has run out of searches." } }],
])("after %s the lookup is no photos, and no more requests are sent until a restart", async (_, serve) => {
  const { photos, serpApi, cacheDir } = await photosWith({ serpApi: fakeSerpApi(serve) });

  const failed = await photos.lookUp(testHomes.windslow);
  const next = await photos.lookUp(testHomes.westAve);
  const { photos: restarted, serpApi: afterRestart } = await photosWith({ cacheDir });
  const recovered = await restarted.lookUp(testHomes.westAve);

  expect(failed).toEqual({ noPhotos: "failed" });
  expect(next).toEqual({ noPhotos: "failed" });
  expect(serpApi.requests).toHaveLength(1);
  expect(recovered).toMatchObject({ source: "live" });
  expect(afterRestart.requests).toHaveLength(1);
  expect(await readdir(join(cacheDir, "serpapi")).catch(() => [])).toHaveLength(1);
});

test("an address Zillow doesn't know is not found, is kept for 14 days, and stops no other lookup", async () => {
  const { photos, serpApi } = await photosWith();

  const unknown = await photos.lookUp(street(1));
  const again = await photos.lookUp(street(1));
  const other = await photos.lookUp(testHomes.windslow);

  expect([unknown, again]).toEqual([{ noPhotos: "notFound" }, { noPhotos: "notFound" }]);
  expect(other).toMatchObject({ source: "live" });
  expect(serpApi.requests).toHaveLength(2);
});

test("when a refresh fails, the old answer is served from the cache", async () => {
  const { photos, cacheDir } = await photosWith();
  await photos.lookUp(testHomes.windslow);

  const { photos: later } = await photosWith({ cacheDir, day: 20, serpApi: fakeSerpApi({ status: 503, body: {} }) });

  expect(await later.lookUp(testHomes.windslow)).toMatchObject({ source: "cache" });
});

test.each([
  ["the source is none", { source: "none" as const, apiKey }],
  ["the key is missing", { source: "serpapi" as const, apiKey: undefined }],
])("photos are off when %s, so no request can be sent", async (_, settings) => {
  const serpApi = fakeSerpApi();

  const photos = createSerpApiPhotos({ ...settings, cacheDir: await emptyCacheDir(), fetch: serpApi.fetch });

  expect(photos).toBeNull();
  expect(serpApi.requests).toEqual([]);
});

test("a timeout is reported as one, so it can be told apart from an outage", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const timedOut = { unreachable: new DOMException("The operation timed out.", "TimeoutError") };
  const { photos } = await photosWith({ serpApi: fakeSerpApi(timedOut) });

  await photos.lookUp(testHomes.windslow);

  expect(errors.mock.calls.flat().join(" ")).toContain("TimeoutError");
  errors.mockRestore();
});

test("a damaged saved answer counts as none, so it is fetched again and replaced", async () => {
  const cacheDir = await emptyCacheDir();
  const request = recorded.windslow?.request ?? { method: "GET", url: "" };
  const file = cacheFile(join(cacheDir, "serpapi"), request);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, "{");
  const { photos, serpApi } = await photosWith({ cacheDir });

  const found = await photos.lookUp(testHomes.windslow);

  expect(found).toMatchObject({ source: "live" });
  expect(serpApi.requests).toHaveLength(1);
  expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({ request });
});
