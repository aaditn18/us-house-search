import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { z } from "zod";
// shortcut: fixture Listings, the same ones the tests use, until roadmap #3 swaps in the RentCast adapter and its cache.
import { listings } from "../../tests/rentcast-fixtures.ts";
import { createHttpServer } from "./http.ts";

const portSetting = z.coerce.number().int().min(1).max(65535).default(8000).safeParse(process.env.PORT);
if (!portSetting.success) {
  console.error(`PORT must be a whole number from 1 to 65535, not "${process.env.PORT}".`);
  process.exit(1);
}
const widgetBundle = new URL("../../dist/widget.js", import.meta.url);

const widgetJs = await readFile(widgetBundle, "utf8").catch((error: NodeJS.ErrnoException) => {
  if (error.code !== "ENOENT") throw error;
  console.error(
    `No widget bundle at ${fileURLToPath(widgetBundle)}. Run \`npm run build:widget\` (or \`npm run dev\`) first.`,
  );
  process.exit(1);
});
// A literal "</script" inside the inlined bundle would end the script tag early.
const widgetHtml = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module">${widgetJs.replaceAll("</script", "<\\/script")}</script></body></html>`;

const port = portSetting.data;
// One JSON line per call, so the log can be parsed later without a logging library.
createHttpServer({ listings, widgetHtml, log: (entry) => console.log(JSON.stringify(entry)) }).listen(port, () =>
  console.log(`US House Search MCP server on http://localhost:${port}/mcp`),
);
