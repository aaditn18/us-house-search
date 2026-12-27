import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRentCastProvider, type ListingsProvider } from "../src/homes/rentcast-snapshots.ts";

async function fixture(name: string): Promise<unknown[]> {
  return JSON.parse(await readFile(new URL(`./fixtures/rentcast/${name}`, import.meta.url), "utf8"));
}

/** Synthetic RentCast-shaped responses: eight Austin sale listings and two rentals, each last seen on its own day. */
export const listings = { forSale: await fixture("austin-sale.json"), forRent: await fixture("austin-rental.json") };

/**
 * Real Austin records copied from the cached Snapshots of 2026-12-25: three per property type (land: two with no
 * beds, baths or square feet, one with some), with listing agent, office and builder contact details removed.
 * No cached record lacks a listed date, and none but land lacks beds, so tests cover those gaps by editing a copy.
 */
export const realAustin = {
  forSale: await fixture("austin-real-sale.json"),
  forRent: await fixture("austin-real-rental.json"),
};

// total: null leaves the X-Total-Count header out, as a broken or changed RentCast answer might.
// failAt makes the page starting at each of those offsets answer 503.
type Served = { body: unknown; total?: number | null; status?: number; failAt?: number[] };

/**
 * A fake of RentCast's two listings endpoints, as its docs describe them (developers.rentcast.io, Pagination): the
 * page of the list from `offset`, at most `limit` long (50 by default), and the match count in the `X-Total-Count`
 * header when `includeTotalCount=true`. Records every request it receives.
 */
export function fakeRentCast(serve: { sale?: Served; rental?: Served } = {}) {
  const requests: { url: URL; headers: Headers }[] = [];
  const sale = serve.sale ?? { body: listings.forSale };
  const rental = serve.rental ?? { body: listings.forRent };
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push({ url, headers: new Headers(init?.headers) });
    const served = url.pathname.endsWith("/listings/sale") ? sale : rental;
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 50);
    const total = served.total === undefined && Array.isArray(served.body) ? served.body.length : served.total;
    const headers = new Headers({ "Content-Type": "application/json" });
    if (total !== null && total !== undefined && url.searchParams.get("includeTotalCount") === "true") {
      headers.set("X-Total-Count", String(total));
    }
    const status = served.failAt?.includes(offset) ? 503 : (served.status ?? 200);
    const body = Array.isArray(served.body) ? served.body.slice(offset, offset + limit) : served.body;
    return new Response(JSON.stringify(body), { status, headers });
  };
  return { fetch, requests };
}

/** A fresh, empty cache directory for one test. */
export function emptyCacheDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "us-house-search-"));
}

/** A RentCast provider over an empty temp cache that fetches live from the fake, so the first search fills it. */
export async function liveProvider(rentCast = fakeRentCast()): Promise<ListingsProvider> {
  return createRentCastProvider({
    cacheDir: await emptyCacheDir(),
    apiKey: "test-key",
    live: true,
    fetch: rentCast.fetch,
  });
}
