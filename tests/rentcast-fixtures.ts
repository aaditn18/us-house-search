import { readFile } from "node:fs/promises";

async function fixture(name: string): Promise<unknown> {
  return JSON.parse(await readFile(new URL(`./fixtures/rentcast/${name}`, import.meta.url), "utf8"));
}

/** The recorded-shape RentCast responses the tests serve: eight Austin sale listings and two rentals. */
export const listings = { forSale: await fixture("austin-sale.json"), forRent: await fixture("austin-rental.json") };
