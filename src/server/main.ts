import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { createHttpServer } from "./http.ts";

const portSetting = z.coerce.number().int().min(1).max(65535).default(8000).safeParse(process.env.PORT);
if (!portSetting.success) {
  console.error(`PORT must be a whole number from 1 to 65535, not "${process.env.PORT}".`);
  process.exit(1);
}
const widgetBundle = new URL("../../dist/widget.js", import.meta.url);
// shortcut: fixture Listings, until roadmap #3 swaps in the RentCast adapter and its cache.
const fixtures = new URL("../../tests/fixtures/rentcast/", import.meta.url);

const widgetJs = await readFile(widgetBundle, "utf8").catch((error: NodeJS.ErrnoException) => {
  if (error.code !== "ENOENT") throw error;
  console.error(
    `No widget bundle at ${fileURLToPath(widgetBundle)}. Run \`npm run build:widget\` (or \`npm run dev\`) first.`,
  );
  process.exit(1);
});
// A literal "</script" inside the inlined bundle would end the script tag early.
const widgetHtml = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module">${widgetJs.replaceAll("</script", "<\\/script")}</script></body></html>`;
const fixture = async (name: string): Promise<unknown> => JSON.parse(await readFile(new URL(name, fixtures), "utf8"));
const listings = { forSale: await fixture("austin-sale.json"), forRent: await fixture("austin-rental.json") };

const port = portSetting.data;
createHttpServer({ listings, widgetHtml }).listen(port, () =>
  console.log(`US House Search MCP server on http://localhost:${port}/mcp`),
);
