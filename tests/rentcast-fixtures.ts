import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRentCastProvider, type ListingsProvider } from "../src/homes/rentcast-snapshots.ts";

async function fixture(name: string): Promise<unknown[]> {
  return JSON.parse(await readFile(new URL(`./fixtures/rentcast/${name}`, import.meta.url), "utf8"));
}

/** Synthetic RentCast-shaped responses: eight Austin sale listings and two rentals, each last seen on its own day. */
export const listings = { forSale: await fixture("austin-sale.json"), forRent: await fixture("austin-rental.json") };

type Served = { body: unknown; total?: number; status?: number };

/**
 * A fake of RentCast's two listings endpoints, as its docs describe them: a JSON list in the body and the match count
 * in the `X-Total-Count` header when `includeTotalCount=true`. Records every request it receives.
 */
export function fakeRentCast(serve: { sale?: Served; rental?: Served } = {}) {
  const requests: { url: URL; headers: Headers }[] = [];
  const sale = serve.sale ?? { body: listings.forSale };
  const rental = serve.rental ?? { body: listings.forRent };
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push({ url, headers: new Headers(init?.headers) });
    const served = url.pathname.endsWith("/listings/sale") ? sale : rental;
    const total = served.total ?? (Array.isArray(served.body) ? served.body.length : 0);
    return new Response(JSON.stringify(served.body), {
      status: served.status ?? 200,
      headers: { "Content-Type": "application/json", "X-Total-Count": String(total) },
    });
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
