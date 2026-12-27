import { join } from "node:path";
import { z } from "zod";
import { cacheFile, DAY_MS, type RequestCap, readJson, requestLedger, writeWhole } from "../cache/api-cache.ts";
import type { Dollars, Home } from "../homes/home.ts";

/** Zillow's image servers, the one host every listing photo comes from (spike #69), which the widget's CSP allows. */
export const PHOTO_ORIGIN = "https://photos.zillowstatic.com";

/** A school near the Home, as Zillow lists it: its GreatSchools rating out of 10 and its distance in miles. */
export type School = { name: string; rating: number | null; distanceMiles: number | null };
/** One year of the Home's property tax: what was paid and the assessed value. */
export type TaxYear = { year: number; taxPaid: Dollars | null; value: Dollars | null };
/** One event in Zillow's price history, such as "Listed for sale", with its source, such as "Unlock MLS". */
export type PriceEvent = { date: string; event: string; price: Dollars | null; source: string | null };

/** The facts Zillow has about a Home, which the Quick Look's "From Zillow" section draws on (ADR 0006). */
export type ZillowFacts = {
  description: string | null;
  monthlyHoaFee: Dollars | null;
  schools: School[];
  /** Newest first, as Zillow gives it; empty when Zillow has none. */
  taxHistory: TaxYear[];
  /** Newest first, as Zillow gives it. */
  priceHistory: PriceEvent[];
};

/**
 * What a lookup of one Home found: its listing photos (possibly none) and Zillow's facts, from the cache or a live
 * request; or why there are none: the cap is reached, a request failed (now or earlier), or Zillow doesn't know the
 * address. Never an exception, so a missing photo never breaks the Quick Look.
 */
export type PhotoLookup =
  { photos: string[]; facts: ZillowFacts; source: "cache" | "live" } | { noPhotos: "capped" | "failed" | "notFound" };

/** Listing photos from SerpApi's Zillow lookup, fetched only when one Home opens (ADR 0006). */
export type ListingPhotos = {
  /** The origin the photos load from, which the widget's CSP must allow. */
  origin: string;
  lookUp(address: Home["address"]): Promise<PhotoLookup>;
  /** SerpApi requests the app sent in the cap's 31-day window. */
  requestsUsed(): Promise<number>;
};

export type PhotoSettings = {
  /** Where listing photos come from: SerpApi, or nowhere, as before the app is submitted to ChatGPT's directory. */
  source: "serpapi" | "none";
  apiKey: string | undefined;
  /** The API cache root; SerpApi answers go in its `serpapi` folder. */
  cacheDir: string;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
};

// The free plan allows 250 searches a month, so the app stops itself at 200 in any 31 days, which covers every
// billing month whatever day it starts (ADR 0006).
export const CAP: RequestCap = { requests: 200, days: 31 };
// A Home's photos and facts change rarely; past this age they are fetched again (spec #68).
const EXPIRES_AFTER_DAYS = 14;
// SerpApi took 1.0 to 2.8 s in the spike; past this the Quick Look shows its map instead of waiting.
const TIMEOUT_MS = 10_000;

// One saved answer, in the repo's API cache format, as the spike's fixtures are.
const savedAnswer = z.object({
  request: z.object({ method: z.string(), url: z.string() }),
  fetchedAt: z.iso.datetime(),
  body: z.unknown(),
});
type SavedAnswer = z.infer<typeof savedAnswer>;

// Each fact is kept or dropped on its own, so one odd value never costs a Home its photos.
const orNull = <T extends z.ZodType>(schema: T) =>
  schema
    .nullish()
    .transform((value) => value ?? null)
    .catch(null);
const amount = z
  .number()
  .nonnegative()
  .transform((value) => value as Dollars);
const listOf = <T extends z.ZodType>(item: T) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((items) =>
      items.flatMap((value) => {
        const parsed = item.safeParse(value);
        return parsed.success ? [parsed.data as z.output<T>] : [];
      }),
    );
// Only Zillow's image servers over HTTPS, so the widget is never handed a picture from anywhere else.
const photoUrl = z.string().refine((url) => URL.canParse(url) && new URL(url).origin === PHOTO_ORIGIN);

const school = z
  .object({ name: z.string().min(1), rating: orNull(z.number()), distance: orNull(z.number().nonnegative()) })
  .transform(({ name, rating, distance }): School => ({ name, rating, distanceMiles: distance }));
const taxYear = z
  .object({ year: z.number().int(), tax_paid: orNull(amount), value: orNull(amount) })
  .transform(({ year, tax_paid, value }): TaxYear => ({ year, taxPaid: tax_paid, value }));
const priceEvent = z
  .object({
    date: z.iso.date(),
    event: z.string().min(1),
    extracted_price: orNull(amount),
    source: orNull(z.string().min(1)),
  })
  .transform(
    ({ date, event, extracted_price, source }): PriceEvent => ({ date, event, price: extracted_price, source }),
  );

// The fields kept from a zillow_property answer (spike #69); everything else is dropped. Schools and both histories
// sit beside property_results, not inside it.
const zillowAnswer = z
  .object({
    property_results: z.object({
      images: listOf(photoUrl),
      description: orNull(z.string().min(1)),
      monthly_hoa_fee: orNull(amount),
    }),
    schools: listOf(school),
    tax_history: listOf(taxYear),
    price_history: listOf(priceEvent),
  })
  .transform(({ property_results, schools, tax_history, price_history }) => ({
    photos: property_results.images,
    facts: {
      description: property_results.description,
      monthlyHoaFee: property_results.monthly_hoa_fee,
      schools,
      taxHistory: tax_history,
      priceHistory: price_history,
    } satisfies ZillowFacts,
  }));
// SerpApi's documented answer to a search with no results: a 200 with this error and no property. Any other error,
// such as an account's, is a failure, so it stops further requests rather than being kept as "not found".
const noResults = z.object({
  error: z.string().regex(/hasn't returned any results/),
  property_results: z.undefined().optional(),
});

/** The answer's meaning: a property, an address Zillow doesn't know, or neither, which is a failure. */
function read(body: unknown, source: "cache" | "live"): PhotoLookup {
  const found = zillowAnswer.safeParse(body);
  if (found.success) return { ...found.data, source };
  return { noPhotos: noResults.safeParse(body).success ? "notFound" : "failed" };
}

/** SerpApi's Zillow lookup behind the photos port, or null when it is off, so no request can ever be sent. */
export function createSerpApiPhotos({
  source,
  apiKey,
  cacheDir,
  fetch = globalThis.fetch,
  now = () => new Date(),
}: PhotoSettings): ListingPhotos | null {
  if (source === "none" || !apiKey) return null;
  const key = apiKey;
  const dir = join(cacheDir, "serpapi");
  const ledger = requestLedger(join(cacheDir, "ledger", "serpapi.json"), CAP, now);
  const ageInDays = (saved: SavedAnswer) => Math.floor((now().getTime() - Date.parse(saved.fetchedAt)) / DAY_MS);

  // After any failed request no more are sent until a restart, as with RentCast and Geoapify: a bad key or an outage
  // would otherwise spend one request per Home opened.
  let failed = false;

  // One request, never retried. The answer is saved only when it means something: a property or an unknown address.
  async function send(request: SavedAnswer["request"]): Promise<SavedAnswer | { error: "capped" | "failed" }> {
    if (failed) return { error: "failed" };
    if (!(await ledger.take())) return { error: "capped" };
    const withKey = new URL(request.url);
    withKey.searchParams.set("api_key", key);
    // Only a status, a cause's code or an error's name, such as TimeoutError, is reported: an error's own message can
    // quote the URL, and with it the key.
    const response = await fetch(withKey, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch((reason: unknown) => {
      const failure = reason as { cause?: { code?: unknown }; name?: unknown } | null;
      return { unreachable: failure?.cause?.code ?? failure?.name ?? "no code" };
    });
    const json = "unreachable" in response || !response.ok ? null : await response.json().catch(() => null);
    const answer = json !== null && typeof json === "object" ? (json as Record<string, unknown>) : null;
    const meaning = answer && read(answer, "live");
    if (!answer || (meaning && "noPhotos" in meaning && meaning.noPhotos === "failed")) {
      failed = true;
      const why =
        "unreachable" in response
          ? `couldn't be reached (${String(response.unreachable)})`
          : !response.ok
            ? `answered ${response.status}`
            : "answered without a property or an error";
      console.error(`SerpApi ${why}, so no photo requests are sent until the server restarts.`);
      return { error: "failed" };
    }
    // search_metadata's links name our account's search archive, so it is never saved.
    const { search_metadata: _dropped, ...body } = answer;
    return { request, fetchedAt: now().toISOString(), body };
  }

  return {
    origin: PHOTO_ORIGIN,
    requestsUsed: () => ledger.used(),
    async lookUp({ line, city, state, zip }) {
      try {
        const params = new URLSearchParams({ engine: "zillow_property", address: `${line}, ${city}, ${state} ${zip}` });
        // The request without its key, which is what gets hashed and saved; the key is added only when sending.
        const request = { method: "GET", url: `https://serpapi.com/search.json?${params}` };
        const file = cacheFile(dir, request);
        // A damaged saved answer counts as none, so it is fetched again and replaced.
        const cached = savedAnswer.safeParse(await readJson(file).catch(() => null));
        const saved = cached.success ? cached.data : null;
        if (saved && ageInDays(saved) < EXPIRES_AFTER_DAYS) return read(saved.body, "cache");
        // shortcut: two opens of one Home at once both fetch it, fine while one person opens one Home at a time; share
        // the in-flight request per file if many people ever open the same Home together.
        const fetched = await send(request);
        // An old answer beats none when a refresh can't be sent or fails (CLAUDE.md, External APIs).
        if ("error" in fetched) return saved ? read(saved.body, "cache") : { noPhotos: fetched.error };
        await writeWhole(file, fetched);
        return read(fetched.body, "live");
      } catch (error) {
        console.error("The photo lookup couldn't read or save its cache:", error);
        return { noPhotos: "failed" };
      }
    },
  };
}
