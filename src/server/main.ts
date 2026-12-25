import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { cachedHomes } from "../homes/cached-homes.ts";
import { createRentCastProvider } from "../homes/rentcast-snapshots.ts";
import { createMaps } from "../maps/geoapify-maps.ts";
import { createHttpServer } from "./http.ts";
import { featuresOff, readSettings } from "./settings.ts";

const settings = readSettings();
const { port, rentCast, maps } = settings;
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

// One JSON line per call, so the log can be parsed later without a logging library.
createHttpServer({
  provider: createRentCastProvider(rentCast),
  maps: createMaps({
    ...maps,
    cacheDir: rentCast.cacheDir,
    homes: cachedHomes({ cacheDir: rentCast.cacheDir }),
    log: (entry) => console.log(JSON.stringify(entry)),
  }),
  widgetHtml,
  log: (entry) => console.log(JSON.stringify(entry)),
}).listen(port, () => {
  console.log(`US House Search MCP server on http://localhost:${port}/mcp`);
  for (const off of featuresOff(settings)) console.log(JSON.stringify({ event: "startup", off }));
});
