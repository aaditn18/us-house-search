import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { cachedHomes, cachedListings } from "../homes/cached-homes.ts";
import { cachedCities, createRentCastProvider } from "../homes/rentcast-snapshots.ts";
import { createMaps } from "../maps/geoapify-maps.ts";
import { createSerpApiPhotos } from "../photos/serpapi-photos.ts";
import { createCityLookup } from "../places/city-lookup.ts";
import { createCommuteTimes } from "../places/commutes.ts";
import { createEverydayPlaces } from "../places/everyday-places.ts";
import { createChatMemory } from "./chat-memory.ts";
import type { WidgetName } from "./create-server.ts";
import { createHttpServer } from "./http.ts";
import { featuresOff, readSettings } from "./settings.ts";

const settings = readSettings();
const { port, rentCast, maps, photos, places } = settings;
const widgetBundle = new URL("../../dist/widget.js", import.meta.url);

// Read on every request, so a rebuild by `npm run dev`'s watcher is served without a restart.
// shortcut: esbuild rewrites the bundle in place, so a request during a write can read part of it; upgrade (build to a
// temporary file, then rename) if this ever serves anyone but the developer.
// Both widgets are one bundle, which reads from #root which of them it is.
const readWidgetHtml = async (widget: WidgetName) => {
  const widgetJs = await readFile(widgetBundle, "utf8");
  // A literal "</script" inside the inlined bundle would end the script tag early.
  return `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root" data-widget="${widget}"></div><script type="module">${widgetJs.replaceAll("</script", "<\\/script")}</script></body></html>`;
};
// Fail at startup with a clear message when there is no bundle at all, rather than on the first request.
await readWidgetHtml("home-cards").catch((error: NodeJS.ErrnoException) => {
  if (error.code !== "ENOENT") throw error;
  console.error(
    `No widget bundle at ${fileURLToPath(widgetBundle)}. Run \`npm run build:widget\` (or \`npm run dev\`) first.`,
  );
  process.exit(1);
});

// One JSON line per call, so the log can be parsed later without a logging library.
const log = (entry: object) => console.log(JSON.stringify(entry));
// One parsed copy of every cached Home, which the maps, the Quick Look and startup all read.
const listings = cachedListings(rentCast);
const mapImages = createMaps({ ...maps, cacheDir: rentCast.cacheDir, homes: cachedHomes(listings), log });
// A refill by fill-snapshots while the server was down may have dropped Homes: their saved maps go now.
await mapImages?.prune().catch((error: unknown) => console.error("Map cleanup failed:", error));

const everydayPlaces = createEverydayPlaces({ ...places, cacheDir: rentCast.cacheDir, log });
const cities = createCityLookup({ geoapifyKey: places.geoapifyKey, cacheDir: rentCast.cacheDir, log });

createHttpServer({
  provider: createRentCastProvider(rentCast),
  maps: mapImages,
  memory: createChatMemory(),
  cached: listings,
  places: everydayPlaces,
  commutes: createCommuteTimes({ ...places, log }),
  cities,
  photos: createSerpApiPhotos({ ...photos, cacheDir: rentCast.cacheDir }),
  readWidgetHtml,
  log,
}).listen(port, () => {
  console.log(`US House Search MCP server on http://localhost:${port}/mcp`);
  for (const off of featuresOff(settings)) console.log(JSON.stringify({ event: "startup", off }));
});

// Each cached Home's closest Everyday Places are worked out while the server already answers, in every city the cache
// holds. A city never searched has no cached Homes, so its lists cost nothing until its first Snapshot.
const homes = await cachedHomes(listings)().catch((error: unknown) => {
  console.error("Everyday Places couldn't be prepared:", error);
  return [];
});
for (const city of await cachedCities(rentCast.cacheDir).catch(() => [])) {
  const inCity = homes.filter(({ address }) => `${address.city}, ${address.state}` === city);
  const found = inCity.length > 0 ? await cities.find(city) : null;
  if (found && "area" in found && found.area) void everydayPlaces.prepare(found.area, inCity);
}
