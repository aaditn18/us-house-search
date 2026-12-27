import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { featuresOff, readSettings } from "./settings.ts";

const allOn = {
  RENTCAST_API_KEY: "key",
  RENTCAST_LIVE: "on",
  GEOAPIFY_API_KEY: "map-key",
  PUBLIC_URL: "https://homes.example.dev",
  PHOTO_SOURCE: "serpapi",
  SERPAPI_API_KEY: "serp-key",
  OPENROUTESERVICE_API_KEY: "ors-key",
};

test("with nothing set, live fetching and maps are off and the defaults hold", () => {
  expect(readSettings({})).toEqual({
    port: 8000,
    rentCast: { apiKey: undefined, live: false, cacheDir: join(process.cwd(), ".cache", "api") },
    maps: { geoapifyKey: undefined, publicUrl: undefined },
    photos: { source: "none", apiKey: undefined },
    places: { geoapifyKey: undefined, openRouteServiceKey: undefined },
  });
});

test("empty values, as a copied .env.example leaves them, count as unset", () => {
  const settings = readSettings({
    PORT: "",
    RENTCAST_API_KEY: "",
    RENTCAST_LIVE: "",
    CACHE_DIR: "",
    GEOAPIFY_API_KEY: "",
    PUBLIC_URL: "",
    PHOTO_SOURCE: "",
    SERPAPI_API_KEY: "",
    OPENROUTESERVICE_API_KEY: "",
  });

  expect(settings).toEqual(readSettings({}));
});

test("live fetching is on only when RENTCAST_LIVE is on", () => {
  const on = readSettings({ RENTCAST_LIVE: "on", RENTCAST_API_KEY: "key", CACHE_DIR: "/tmp/cache", PORT: "9000" });
  const off = readSettings({ RENTCAST_LIVE: "off", RENTCAST_API_KEY: "key" });

  expect(on).toMatchObject({ port: 9000, rentCast: { apiKey: "key", live: true, cacheDir: "/tmp/cache" } });
  expect(off.rentCast.live).toBe(false);
});

test("PUBLIC_URL is kept as its origin, so a pasted /mcp path or trailing slash doesn't end up in map URLs", () => {
  expect(readSettings({ PUBLIC_URL: "https://homes.example.dev/mcp/" }).maps.publicUrl).toBe(
    "https://homes.example.dev",
  );
});

test("listing photos come from SerpApi only when PHOTO_SOURCE is serpapi", () => {
  expect(readSettings({ PHOTO_SOURCE: "serpapi", SERPAPI_API_KEY: "serp-key" }).photos).toEqual({
    source: "serpapi",
    apiKey: "serp-key",
  });
  expect(readSettings({ PHOTO_SOURCE: "none", SERPAPI_API_KEY: "serp-key" }).photos.source).toBe("none");
});

const photosOff = "Listing photos are off: PHOTO_SOURCE is none, so the Quick Look shows the map.";
const placesOff = (missing: string) =>
  `Commute times and new Everyday Places are off: ${missing} not set, so only distances already saved are checked.`;
const rentCastOff = "Live RentCast data is off: RENTCAST_API_KEY is not set, so only cached Snapshots are served.";
test.each([
  [
    {},
    [
      rentCastOff,
      "Maps are off: GEOAPIFY_API_KEY and PUBLIC_URL are not set, so cards show the address instead of a map.",
      photosOff,
      placesOff("GEOAPIFY_API_KEY and OPENROUTESERVICE_API_KEY are"),
    ],
  ],
  [{ ...allOn, PHOTO_SOURCE: "none" }, [photosOff]],
  [
    { ...allOn, SERPAPI_API_KEY: "" },
    ["Listing photos are off: SERPAPI_API_KEY is not set, so the Quick Look shows the map."],
  ],
  [{ ...allOn, RENTCAST_API_KEY: "" }, [rentCastOff]],
  [
    { ...allOn, RENTCAST_LIVE: "off" },
    ["Live RentCast data is off: RENTCAST_LIVE is off, so only cached Snapshots are served."],
  ],
  [
    { ...allOn, GEOAPIFY_API_KEY: "" },
    [
      "Maps are off: GEOAPIFY_API_KEY is not set, so cards show the address instead of a map.",
      placesOff("GEOAPIFY_API_KEY is"),
    ],
  ],
  [{ ...allOn, OPENROUTESERVICE_API_KEY: "" }, [placesOff("OPENROUTESERVICE_API_KEY is")]],
  [{ ...allOn, PUBLIC_URL: "" }, ["Maps are off: PUBLIC_URL is not set, so cards show the address instead of a map."]],
  [allOn, []],
])("startup names each feature that is off, and why, with %o", (env, off) => {
  expect(featuresOff(readSettings(env))).toEqual(off);
});

test("PHOTO_SOURCE must be serpapi or none", () => {
  const exit = vi.spyOn(process, "exit").mockImplementation(() => {
    throw new Error("exited");
  });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});

  expect(() => readSettings({ PHOTO_SOURCE: "zillow" })).toThrow("exited");
  expect(error.mock.calls.flat().join(" ")).toContain("PHOTO_SOURCE");
  exit.mockRestore();
  error.mockRestore();
});

test("PUBLIC_URL must be HTTPS, because ChatGPT won't load map images from anywhere else", () => {
  const exit = vi.spyOn(process, "exit").mockImplementation(() => {
    throw new Error("exited");
  });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});

  expect(() => readSettings({ PUBLIC_URL: "http://localhost:8000" })).toThrow("exited");
  expect(error.mock.calls.flat().join(" ")).toContain("PUBLIC_URL");
  exit.mockRestore();
  error.mockRestore();
});
