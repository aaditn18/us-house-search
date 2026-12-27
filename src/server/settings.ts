import { fileURLToPath } from "node:url";
import { z } from "zod";

// An empty value, as a copied .env.example leaves it, means the setting is not set.
const unsetIfEmpty = (value: unknown) => (value === "" ? undefined : value);

const environment = z.object({
  PORT: z.preprocess(unsetIfEmpty, z.coerce.number().int().min(1).max(65535).default(8000)),
  RENTCAST_API_KEY: z.preprocess(unsetIfEmpty, z.string().optional()),
  RENTCAST_LIVE: z.preprocess(unsetIfEmpty, z.enum(["on", "off"]).default("off")),
  CACHE_DIR: z.preprocess(
    unsetIfEmpty,
    z.string().default(fileURLToPath(new URL("../../.cache/api", import.meta.url))),
  ),
  GEOAPIFY_API_KEY: z.preprocess(unsetIfEmpty, z.string().optional()),
  // Off until set, since SerpApi scrapes Zillow and the app must be submitted to ChatGPT's directory without it (ADR 0006).
  PHOTO_SOURCE: z.preprocess(unsetIfEmpty, z.enum(["serpapi", "none"]).default("none")),
  SERPAPI_API_KEY: z.preprocess(unsetIfEmpty, z.string().optional()),
  // The server's public HTTPS address, such as the ngrok domain; only its origin is kept.
  PUBLIC_URL: z.preprocess(
    unsetIfEmpty,
    z
      .url({ protocol: /^https$/, error: "must be an https:// address, which ChatGPT loads map images from" })
      .transform((url) => new URL(url).origin)
      .optional(),
  ),
});

/** The server's settings, parsed once from the environment (documented in .env.example). */
export type Settings = {
  port: number;
  rentCast: { apiKey: string | undefined; live: boolean; cacheDir: string };
  maps: { geoapifyKey: string | undefined; publicUrl: string | undefined };
  photos: { source: "serpapi" | "none"; apiKey: string | undefined };
};

/** Parses the settings, or exits with a message naming each bad one, since the server cannot start without them. */
export function readSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  const parsed = environment.safeParse(env);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) console.error(`${issue.path.join(".")}: ${issue.message}`);
    process.exit(1);
  }
  const {
    PORT,
    RENTCAST_API_KEY,
    RENTCAST_LIVE,
    CACHE_DIR,
    GEOAPIFY_API_KEY,
    PUBLIC_URL,
    PHOTO_SOURCE,
    SERPAPI_API_KEY,
  } = parsed.data;
  return {
    port: PORT,
    rentCast: { apiKey: RENTCAST_API_KEY, live: RENTCAST_LIVE === "on", cacheDir: CACHE_DIR },
    maps: { geoapifyKey: GEOAPIFY_API_KEY, publicUrl: PUBLIC_URL },
    photos: { source: PHOTO_SOURCE, apiKey: SERPAPI_API_KEY },
  };
}

/** Each feature the settings turn off, and why, for the server to say at startup. */
export function featuresOff({ rentCast, maps, photos }: Settings): string[] {
  const off: string[] = [];
  if (!rentCast.apiKey) {
    off.push("Live RentCast data is off: RENTCAST_API_KEY is not set, so only cached Snapshots are served.");
  } else if (!rentCast.live) {
    off.push("Live RentCast data is off: RENTCAST_LIVE is off, so only cached Snapshots are served.");
  }
  const mapsMissing = [maps.geoapifyKey ? "" : "GEOAPIFY_API_KEY", maps.publicUrl ? "" : "PUBLIC_URL"].filter(Boolean);
  if (mapsMissing.length > 0) {
    const verb = mapsMissing.length > 1 ? "are" : "is";
    off.push(`Maps are off: ${mapsMissing.join(" and ")} ${verb} not set, so cards show the address instead of a map.`);
  }
  const photosOff =
    photos.source === "none" ? "PHOTO_SOURCE is none" : photos.apiKey ? null : "SERPAPI_API_KEY is not set";
  if (photosOff) off.push(`Listing photos are off: ${photosOff}, so the Quick Look shows the map.`);
  return off;
}
