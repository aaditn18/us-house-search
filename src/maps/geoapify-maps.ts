import { createHmac, timingSafeEqual } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { z } from "zod";
import { cacheFile, DAY_MS, readJson, unreachable, writeWhole } from "../cache/api-cache.ts";
import type { Home } from "../homes/home.ts";
import { MAP_SIZE, type MapView } from "./results-map.ts";

/** The path the Results Map's street pictures are served at. */
export const PICTURE_ROUTE = "/results-map";

// How long a Results Map's picture is kept. It belongs to one search's Homes, so no single Home's removal ends it.
const PICTURE_DAYS = 14;
// A new street picture took up to 5 s in the spike.
const TIMEOUT_MS = 30_000;

/**
 * How one map request ended: served from the saved image, fetched from Geoapify, failed, or unknown: for no cached
 * Home, or a Results Map picture our server never offered. It never says which Home or area it was for.
 */
export type MapLog = {
  event: "map" | "results_map_picture";
  outcome: "hit" | "miss" | "failed" | "unknown";
  error?: string;
  durationMs: number;
};

/** Which picture a map is drawn for: a Home Card's tile, or the Quick Look's larger picture (spike #69). */
export type MapSize = "card" | "quickLook";

/**
 * Map images for the Home Cards and the Results Map, fetched from Geoapify through our server so the key never reaches
 * a widget.
 */
export type Maps = {
  /** The origin map images are served from, the only one the widget's CSP allows. */
  origin: string;
  /** Where the widget loads a Home's map from; it changes whenever the Home's map image would. */
  urlFor(home: Home, size?: MapSize): string;
  /** Answers the map route for one Home id, the version its URL names (urlFor), if any, and its size, if not a card's. */
  serve(homeId: string, version?: string | null, size?: string | null): Promise<Response>;
  /** Where the widget loads the Results Map's street picture of an area from: an address only our server can issue. */
  pictureUrlFor(view: MapView): string;
  /** Answers PICTURE_ROUTE, only for an address pictureUrlFor issued, so nobody else can spend our map quota. */
  servePicture(address: URLSearchParams): Promise<Response>;
  /** Loads an area's picture before the widget asks for it. It never rejects: how it ended is logged. */
  loadAhead(view: MapView): Promise<void>;
  /** Deletes each saved map whose Home is no longer in a cached Snapshot, and each picture past its days. */
  prune(): Promise<void>;
};

export type MapSettings = {
  publicUrl: string | undefined;
  geoapifyKey: string | undefined;
  cacheDir: string;
  /** Every Home in the cached Snapshots: only these get a map, so nobody else can spend our map quota. */
  homes: () => Promise<Home[]>;
  log: (entry: MapLog) => void;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
};

// One saved map, in the repo's API cache format, with the image as base64 so it stays one JSON file.
const savedMap = z.object({
  request: z.object({ method: z.string(), url: z.string() }),
  fetchedAt: z.iso.datetime(),
  contentType: z.string(),
  body: z.base64(),
});
type SavedMap = z.infer<typeof savedMap>;
type Loaded = { outcome: "hit" | "miss"; map: SavedMap } | { outcome: "failed"; error: string };

// Each picture's size in CSS pixels, drawn at scale 2 for sharp screens. A card's is the most its tile shows (220 x 112
// in the carousel, about 300 x 220 in the panel at its widest): a third of 600 x 300's pixels, so each new widget
// downloads less (ticket #65). The Quick Look's fills its picture at the panel's widest single column, since the card's
// map stretched there looked blurry (spike #69).
const dimensions: Record<MapSize, { width: number; height: number }> = {
  card: { width: 300, height: 220 },
  quickLook: { width: 720, height: 400 },
};
const sizes = Object.keys(dimensions) as MapSize[];

/** The maps feature, or null when either setting is missing, which leaves every card with its address tile. */
export function createMaps({
  publicUrl,
  geoapifyKey,
  cacheDir,
  homes,
  log,
  fetch = globalThis.fetch,
  now = () => new Date(),
}: MapSettings): Maps | null {
  if (!publicUrl || !geoapifyKey) return null;
  const dir = join(cacheDir, "geoapify");
  // A folder of its own, which the Home Cards' cleanup never looks in.
  const pictureDir = join(dir, "results-maps");

  // The request without its key, which is what gets hashed, saved and logged; the key is added only when sending.
  const staticMap = ({ width, height }: { width: number; height: number }, { lat, lng, zoom }: MapView) => {
    const params = new URLSearchParams({
      style: "osm-bright",
      width: String(width),
      height: String(height),
      scaleFactor: "2",
      center: `lonlat:${lng},${lat}`,
      zoom: String(zoom),
      format: "jpeg",
    });
    return { method: "GET", url: `https://maps.geoapify.com/v1/staticmap?${params}` };
  };
  const mapRequest = ({ location }: Home, size: MapSize) => staticMap(dimensions[size], { ...location, zoom: 15 });

  // A map's version: the start of the hash its saved file is named by, so the URL and the saved map change together.
  const versionOf = (home: Home, size: MapSize) =>
    basename(cacheFile(dir, mapRequest(home, size)), ".json").slice(0, 12);

  // After any failed Geoapify request no more are sent until a restart, as with RentCast: a bad key or an outage
  // would otherwise cost one doomed request per card.
  let failed: string | null = null;

  async function fetchMap(request: SavedMap["request"]): Promise<SavedMap | { error: string }> {
    if (failed) return { error: `No map requests since an earlier one failed: ${failed}` };
    const withKey = new URL(request.url);
    withKey.searchParams.set("apiKey", geoapifyKey as string);
    // Everyone asking for this map waits on this one request, so it may not hang.
    const response = await fetch(withKey, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(unreachable);
    const contentType = "unreachable" in response ? null : response.headers.get("Content-Type");
    const error =
      "unreachable" in response
        ? `Geoapify couldn't be reached (${String(response.unreachable)}).`
        : !response.ok
          ? `Geoapify answered ${response.status}.`
          : !contentType?.startsWith("image/")
            ? "Geoapify's answer wasn't an image."
            : null;
    if (error || "unreachable" in response || !contentType) {
      failed = error ?? "unknown";
      return { error: failed };
    }
    const body = Buffer.from(await response.arrayBuffer()).toString("base64");
    return { request, fetchedAt: now().toISOString(), contentType, body };
  }

  async function readOrFetch(file: string, request: SavedMap["request"]): Promise<Loaded> {
    try {
      // A damaged saved map counts as none, so it is fetched again and replaced.
      const saved = savedMap.safeParse(await readJson(file).catch(() => null));
      if (saved.success) return { outcome: "hit", map: saved.data };
      const fetched = await fetchMap(request);
      if ("error" in fetched) return { outcome: "failed", error: fetched.error };
      await writeWhole(file, fetched);
      return { outcome: "miss", map: fetched };
    } catch (error) {
      return { outcome: "failed", error: `The map couldn't be read or saved: ${String(error)}` };
    }
  }

  // Requests for one map at once share a single fetch, by the file it is saved in.
  const loading = new Map<string, Promise<Loaded>>();
  async function load(folder: string, request: SavedMap["request"]): Promise<Loaded> {
    const file = cacheFile(folder, request);
    const running = loading.get(file);
    if (running) {
      const loaded = await running;
      // Only the request that fetched it is a miss, so the log's misses count the Geoapify requests that worked.
      return loaded.outcome === "miss" ? { ...loaded, outcome: "hit" } : loaded;
    }
    const started = readOrFetch(file, request).finally(() => loading.delete(file));
    loading.set(file, started);
    return started;
  }

  const logEnd = (event: MapLog["event"], started: number, outcome: MapLog["outcome"], error?: string) =>
    log({ event, outcome, ...(error ? { error } : {}), durationMs: Math.round(performance.now() - started) });

  // Keyed by the Geoapify key, which can't be read back from it, so an address outlives a server restart.
  const signatureOf = (view: { lat: string; lng: string; zoom: string }) =>
    createHmac("sha256", geoapifyKey).update(`results-map ${view.lat} ${view.lng} ${view.zoom}`).digest("hex");

  async function loadPicture(view: MapView): Promise<Loaded> {
    const started = performance.now();
    const loaded = await load(pictureDir, staticMap(MAP_SIZE, view));
    logEnd("results_map_picture", started, loaded.outcome, loaded.outcome === "failed" ? loaded.error : undefined);
    return loaded;
  }

  // At most once a day, since each picture is read to learn its age.
  let lastCleanup = 0;
  async function deleteOldPictures() {
    const time = now().getTime();
    if (time - lastCleanup < DAY_MS) return;
    lastCleanup = time;
    for (const name of await readdir(pictureDir).catch(() => [] as string[])) {
      if (!name.endsWith(".json")) continue;
      const file = join(pictureDir, name);
      const saved = savedMap.safeParse(await readJson(file).catch(() => null));
      // A damaged one has no age to keep it by.
      const young = saved.success && time - Date.parse(saved.data.fetchedAt) < PICTURE_DAYS * DAY_MS;
      if (!young) await rm(file, { force: true });
    }
  }

  return {
    origin: publicUrl,
    // The version is the start of the saved map's own hash, so a moved Home or a new map size gets a new URL and the
    // browser never shows a kept image that is stale.
    urlFor: (home, size = "card") =>
      `${publicUrl}/map/${encodeURIComponent(home.id)}?v=${versionOf(home, size)}${size === "card" ? "" : `&size=${size}`}`,

    async serve(homeId, version = null, sizeParam = null) {
      // Any size but the Quick Look's is a card's, so an odd value costs at most the card's map.
      const size: MapSize = sizeParam === "quickLook" ? "quickLook" : "card";
      const started = performance.now();
      try {
        const home = (await homes()).find(({ id }) => id === homeId);
        if (!home) {
          logEnd("map", started, "unknown");
          return keep(new Response("No cached Home has this id.", { status: 404 }), false);
        }
        const loaded = await load(dir, mapRequest(home, size));
        if (loaded.outcome === "failed") {
          logEnd("map", started, "failed", loaded.error);
          return unavailable();
        }
        logEnd("map", started, loaded.outcome);
        // A current version's URL changes whenever its image would (urlFor), so the browser keeps that map for good. An
        // old or missing version still gets today's map, but isn't kept under that URL.
        return keep(image(loaded.map), version === versionOf(home, size));
      } catch (error) {
        logEnd("map", started, "failed", `The map couldn't be read or saved: ${String(error)}`);
        return unavailable();
      }
    },

    pictureUrlFor(view) {
      const area = { lat: String(view.lat), lng: String(view.lng), zoom: String(view.zoom) };
      return `${publicUrl}${PICTURE_ROUTE}?${new URLSearchParams({ ...area, sig: signatureOf(area) })}`;
    },

    async servePicture(address) {
      const part = (name: string) => address.get(name) ?? "";
      const area = { lat: part("lat"), lng: part("lng"), zoom: part("zoom") };
      const given = Buffer.from(part("sig"));
      const issued = Buffer.from(signatureOf(area));
      if (given.length !== issued.length || !timingSafeEqual(given, issued)) {
        logEnd("results_map_picture", performance.now(), "unknown");
        return keep(new Response("Not a map this server offered.", { status: 404 }), false);
      }
      // The signature proves pictureUrlFor wrote these numbers, so they need no other check.
      const loaded = await loadPicture({ lat: Number(area.lat), lng: Number(area.lng), zoom: Number(area.zoom) });
      // An address always names the same area, so the browser keeps its picture for good.
      return loaded.outcome === "failed" ? unavailable() : keep(image(loaded.map), true);
    },

    async loadAhead(view) {
      await deleteOldPictures().catch((error: unknown) => console.error("Deleting old map pictures failed:", error));
      await loadPicture(view);
    },

    async prune() {
      await deleteOldPictures();
      // Homes at the same spot, such as two flats in one building, share one map, kept while any of them is cached.
      const cached = new Set(
        (await homes()).flatMap((home) => sizes.map((size) => basename(cacheFile(dir, mapRequest(home, size))))),
      );
      const names = await readdir(dir).catch(() => [] as string[]);
      await Promise.all(
        names
          .filter((name) => name.endsWith(".json") && !cached.has(name))
          .map((name) => rm(join(dir, name), { force: true })),
      );
    },
  };
}

/** Lets the browser keep an answer for good, or not at all, so that a failure is asked for again. */
function keep(response: Response, forGood: boolean): Response {
  response.headers.set("Cache-Control", forGood ? "public, max-age=31536000, immutable" : "no-store");
  return response;
}

const unavailable = () => keep(new Response("The map couldn't be fetched.", { status: 502 }), false);

function image(map: SavedMap): Response {
  return new Response(Buffer.from(map.body, "base64"), { headers: { "Content-Type": map.contentType } });
}
