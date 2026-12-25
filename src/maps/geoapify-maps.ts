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

/** Map images for Home Cards, fetched from Geoapify through our server so the key never reaches the widget. */
export type Maps = {
  /** The origin map images are served from, the only one the widget's CSP allows. */
  origin: string;
  /** Where the widget loads a Home's map from. */
  urlFor(homeId: string): string;
  /** Answers the map route for one Home id. */
  serve(homeId: string): Promise<Response>;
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
  const mapRequest = ({ location }: Home) => {
    const params = new URLSearchParams({
      style: "osm-bright",
      width: "600",
      height: "300",
      scaleFactor: "2",
      center: `lonlat:${location.lng},${location.lat}`,
      zoom: "15",
      format: "jpeg",
    });
    return { method: "GET", url: `https://maps.geoapify.com/v1/staticmap?${params}` };
  };

  return {
    origin: publicUrl,
    urlFor: (homeId) => `${publicUrl}/map/${encodeURIComponent(homeId)}`,

    async serve(homeId) {
      const started = performance.now();
      const done = (outcome: MapLog["outcome"], response: Response, error?: string) => {
        log({
          event: "map",
          outcome,
          ...(error ? { error } : {}),
          durationMs: Math.round(performance.now() - started),
        });
        return response;
      };
      const home = (await homes()).find(({ id }) => id === homeId);
      if (!home) return done("unknown", new Response("No cached Home has this id.", { status: 404 }));

      const request = mapRequest(home);
      const file = cacheFile(dir, request);
      const saved = await readJson(file);
      if (saved !== null) return done("hit", image(savedMap.parse(saved)));

      const withKey = new URL(request.url);
      withKey.searchParams.set("apiKey", geoapifyKey);
      const response = await fetch(withKey).catch((reason: unknown) => String(reason));
      const failure =
        typeof response === "string"
          ? "Geoapify couldn't be reached."
          : !response.ok
            ? `Geoapify answered ${response.status}.`
            : !response.headers.get("Content-Type")?.startsWith("image/")
              ? "Geoapify's answer wasn't an image."
              : null;
      if (typeof response === "string" || failure) {
        return done("failed", new Response("The map couldn't be fetched.", { status: 502 }), failure ?? undefined);
      }
      const fetched: SavedMap = {
        request,
        fetchedAt: new Date().toISOString(),
        contentType: response.headers.get("Content-Type") ?? "image/jpeg",
        body: Buffer.from(await response.arrayBuffer()).toString("base64"),
      };
      await writeWhole(file, fetched);
      return done("miss", image(fetched));
    },

    async prune() {
      // Homes at the same spot, such as two flats in one building, share one map, kept while any of them is cached.
      const keep = new Set((await homes()).map((home) => basename(cacheFile(dir, mapRequest(home)))));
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
  return new Response(Buffer.from(map.body, "base64"), {
    headers: { "Content-Type": map.contentType, "Cache-Control": "public, max-age=86400" },
  });
}
