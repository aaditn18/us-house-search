import { readdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { z } from "zod";
import { cacheFile, readJson, writeWhole } from "../cache/api-cache.ts";
import type { Home } from "../homes/home.ts";

/** How one map request ended: served from the saved image, fetched from Geoapify, failed, or not a cached Home. */
export type MapLog = {
  event: "map";
  outcome: "hit" | "miss" | "failed" | "unknown";
  error?: string;
  durationMs: number;
};

/** Which picture a map is drawn for: a Home Card's tile, or the Quick Look's larger picture (spike #69). */
export type MapSize = "card" | "quickLook";

/** Map images for Home Cards, fetched from Geoapify through our server so the key never reaches the widget. */
export type Maps = {
  /** The origin map images are served from, the only one the widget's CSP allows. */
  origin: string;
  /** Where the widget loads a Home's map from; it changes whenever the Home's map image would. */
  urlFor(home: Home, size?: MapSize): string;
  /** Answers the map route for one Home id, the version its URL names (urlFor), if any, and its size, if not a card's. */
  serve(homeId: string, version?: string | null, size?: string | null): Promise<Response>;
  /** Deletes each saved map whose Home is no longer in a cached Snapshot. */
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
};

// One saved map, in the repo's API cache format, with the image as base64 so it stays one JSON file.
const savedMap = z.object({
  request: z.object({ method: z.string(), url: z.string() }),
  fetchedAt: z.iso.datetime(),
  contentType: z.string(),
  body: z.base64(),
});
type SavedMap = z.infer<typeof savedMap>;

// Each picture's size in CSS pixels, drawn at scale 2 for sharp screens. A card's is the most its tile shows (220 x 112
// in the carousel, about 300 x 220 in the panel at its widest): a third of 600 x 300's pixels, so each new widget
// downloads less (ticket #65). The Quick Look's fills its picture at the panel's widest single column, since the card's
// map stretched there looked blurry (spike #69).
const dimensions: Record<MapSize, { width: string; height: string }> = {
  card: { width: "300", height: "220" },
  quickLook: { width: "720", height: "400" },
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
}: MapSettings): Maps | null {
  if (!publicUrl || !geoapifyKey) return null;
  const dir = join(cacheDir, "geoapify");

  // The request without its key, which is what gets hashed, saved and logged; the key is added only when sending.
  const mapRequest = ({ location }: Home, size: MapSize) => {
    const params = new URLSearchParams({
      style: "osm-bright",
      ...dimensions[size],
      scaleFactor: "2",
      center: `lonlat:${location.lng},${location.lat}`,
      zoom: "15",
      format: "jpeg",
    });
    return { method: "GET", url: `https://maps.geoapify.com/v1/staticmap?${params}` };
  };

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
    // Only the cause's code is kept: the error's own message can quote the URL, and with it the key.
    const response = await fetch(withKey).catch((reason: unknown) => ({
      unreachable: (reason as { cause?: { code?: unknown } }).cause?.code ?? "no code",
    }));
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
    return { request, fetchedAt: new Date().toISOString(), contentType, body };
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
      // Whether the URL names the map's current version, set once the Home is found.
      let current = false;
      const done = (outcome: MapLog["outcome"], response: Response, error?: string) => {
        // A current version's URL changes whenever its image would (urlFor), so the browser keeps that map for good. An
        // old or missing version still gets today's map, but isn't kept under that URL; nor is a failure, so the next
        // card asks again.
        response.headers.set(
          "Cache-Control",
          response.ok && current ? "public, max-age=31536000, immutable" : "no-store",
        );
        log({
          event: "map",
          outcome,
          ...(error ? { error } : {}),
          durationMs: Math.round(performance.now() - started),
        });
        return response;
      };
      const unavailable = () => new Response("The map couldn't be fetched.", { status: 502 });
      try {
        const home = (await homes()).find(({ id }) => id === homeId);
        if (!home) return done("unknown", new Response("No cached Home has this id.", { status: 404 }));
        current = version === versionOf(home, size);

        const request = mapRequest(home, size);
        const file = cacheFile(dir, request);
        // A damaged saved map counts as none, so it is fetched again and replaced.
        const saved = savedMap.safeParse(await readJson(file).catch(() => null));
        if (saved.success) return done("hit", image(saved.data));

        // shortcut: two first requests for one map at once both fetch it, fine for up to 50 different cards a search,
        // rendered 10 at a time;
        // share the in-flight request per file if one map is ever requested by many cards at once.
        const fetched = await fetchMap(request);
        if ("error" in fetched) return done("failed", unavailable(), fetched.error);
        await writeWhole(file, fetched);
        return done("miss", image(fetched));
      } catch (error) {
        return done("failed", unavailable(), `The map couldn't be read or saved: ${String(error)}`);
      }
    },

    async prune() {
      // Homes at the same spot, such as two flats in one building, share one map, kept while any of them is cached.
      const keep = new Set(
        (await homes()).flatMap((home) => sizes.map((size) => basename(cacheFile(dir, mapRequest(home, size))))),
      );
      const names = await readdir(dir).catch(() => [] as string[]);
      await Promise.all(
        names
          .filter((name) => name.endsWith(".json") && !keep.has(name))
          .map((name) => rm(join(dir, name), { force: true })),
      );
    },
  };
}

function image(map: SavedMap): Response {
  return new Response(Buffer.from(map.body, "base64"), { headers: { "Content-Type": map.contentType } });
}
