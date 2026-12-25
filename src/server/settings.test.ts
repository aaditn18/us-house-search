import { join } from "node:path";
import { expect, test } from "vitest";
import { featuresOff, readSettings } from "./settings.ts";

test("with nothing set, live fetching is off and the defaults hold", () => {
  expect(readSettings({})).toEqual({
    port: 8000,
    rentCast: { apiKey: undefined, live: false, cacheDir: join(process.cwd(), ".cache", "api") },
  });
});

test("empty values, as a copied .env.example leaves them, count as unset", () => {
  const settings = readSettings({ PORT: "", RENTCAST_API_KEY: "", RENTCAST_LIVE: "", CACHE_DIR: "" });

  expect(settings).toEqual(readSettings({}));
});

test("live fetching is on only when RENTCAST_LIVE is on", () => {
  const on = readSettings({ RENTCAST_LIVE: "on", RENTCAST_API_KEY: "key", CACHE_DIR: "/tmp/cache", PORT: "9000" });
  const off = readSettings({ RENTCAST_LIVE: "off", RENTCAST_API_KEY: "key" });

  expect(on).toEqual({ port: 9000, rentCast: { apiKey: "key", live: true, cacheDir: "/tmp/cache" } });
  expect(off.rentCast.live).toBe(false);
});

test.each([
  [{}, ["Live RentCast data is off: RENTCAST_API_KEY is not set, so only cached Snapshots are served."]],
  [
    { RENTCAST_LIVE: "on" },
    ["Live RentCast data is off: RENTCAST_API_KEY is not set, so only cached Snapshots are served."],
  ],
  [
    { RENTCAST_API_KEY: "key" },
    ["Live RentCast data is off: RENTCAST_LIVE is off, so only cached Snapshots are served."],
  ],
  [{ RENTCAST_API_KEY: "key", RENTCAST_LIVE: "on" }, []],
])("startup names each feature that is off, and why, with %o", (env, off) => {
  expect(featuresOff(readSettings(env))).toEqual(off);
});
