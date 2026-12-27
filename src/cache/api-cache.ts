// The repo's API cache convention (CLAUDE.md, External APIs): one JSON file per response under
// CACHE_DIR/<provider>/, named by the SHA-256 of the request's method, URL and body.
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";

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

/** The names of the cached answers in one folder, leaving out a write still in progress; none when there is no folder. */
export async function cachedNames(dir: string): Promise<string[]> {
  const names = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  return names.filter((name) => name.endsWith(".json"));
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

/**
 * Why a request got no answer, safe to log: a cause's code or an error's name, such as TimeoutError. The error's own
 * message is left out, since it can quote the URL, and with it the key.
 */
export function unreachable(reason: unknown): { unreachable: string } {
  const failure = reason as { cause?: { code?: unknown }; name?: unknown } | null;
  return { unreachable: String(failure?.cause?.code ?? failure?.name ?? "no code") };
}

/** A provider's cap on the app's own requests: at most this many in any window of this many days. */
export type RequestCap = { requests: number; days: number };

/** One day in milliseconds, which every cache's age and every cap's window counts in. */
export const DAY_MS = 24 * 60 * 60 * 1000;
// When each request was sent, newest last, so the ledger counts the app's own requests.
const ledgerEntries = z.array(z.iso.datetime());

/**
 * One provider's count of the app's requests, kept on disk so a restart doesn't reset it. Calls run one at a time, so
 * two requests sent together can't both take the last one left.
 */
// shortcut: one process only, since two (the fill script beside a live server) could each write back their own list
// and drop a request; add a lock file if both ever run live together.
export function requestLedger(file: string, cap: RequestCap, now: () => Date) {
  let queue: Promise<unknown> = Promise.resolve();
  const inWindow = async () => {
    const since = now().getTime() - cap.days * DAY_MS;
    return ledgerEntries.parse((await readJson(file)) ?? []).filter((sent) => Date.parse(sent) > since);
  };
  const serially = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  };
  return {
    used: () => serially(async () => (await inWindow()).length),
    /** Records one request about to be sent, or answers false at the cap. Counted before sending, since a sent request is billed. */
    take: () =>
      serially(async () => {
        const sent = await inWindow();
        if (sent.length >= cap.requests) return false;
        await writeWhole(file, [...sent, now().toISOString()]);
        return true;
      }),
  };
}
