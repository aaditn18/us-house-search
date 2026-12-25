// The repo's API cache convention (CLAUDE.md, External APIs): one JSON file per response under
// CACHE_DIR/<provider>/, named by the SHA-256 of the request's method, URL and body.
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** The cache file for one request. The URL must already be free of any key. */
export function cacheFile(dir: string, request: { method: string; url: string }, body = ""): string {
  const hash = createHash("sha256")
    .update(JSON.stringify([request.method, request.url, body]))
    .digest("hex");
  return join(dir, `${hash}.json`);
}

/** A cached file's parsed JSON, or null when there is none. */
export async function readJson(file: string): Promise<unknown> {
  const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  return text === null ? null : JSON.parse(text);
}

/**
 * Writes the value whole to a temp file of its own, then renames it into place, so neither an interrupted write nor
 * two writes at once can leave a half file.
 */
export async function writeWhole(file: string, value: unknown): Promise<void> {
  const temp = `${file}.${randomUUID()}.tmp`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(temp, JSON.stringify(value));
  await rename(temp, file);
}
