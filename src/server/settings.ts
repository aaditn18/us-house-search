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
});

/** The server's settings, parsed once from the environment (documented in .env.example). */
export type Settings = {
  port: number;
  rentCast: { apiKey: string | undefined; live: boolean; cacheDir: string };
};

/** Parses the settings, or exits with a message naming each bad one, since the server cannot start without them. */
export function readSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  const parsed = environment.safeParse(env);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) console.error(`${issue.path.join(".")}: ${issue.message}`);
    process.exit(1);
  }
  const { PORT, RENTCAST_API_KEY, RENTCAST_LIVE, CACHE_DIR } = parsed.data;
  return { port: PORT, rentCast: { apiKey: RENTCAST_API_KEY, live: RENTCAST_LIVE === "on", cacheDir: CACHE_DIR } };
}

/** Each feature the settings turn off, and why, for the server to say at startup. */
export function featuresOff({ rentCast }: Settings): string[] {
  if (!rentCast.apiKey) {
    return ["Live RentCast data is off: RENTCAST_API_KEY is not set, so only cached Snapshots are served."];
  }
  if (!rentCast.live) return ["Live RentCast data is off: RENTCAST_LIVE is off, so only cached Snapshots are served."];
  return [];
}
