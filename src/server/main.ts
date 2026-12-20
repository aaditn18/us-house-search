import { readFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { fileURLToPath } from "node:url";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createServer } from "./create-server.ts";

const port = Number(process.env.PORT ?? 8000);
const widgetBundle = new URL("../../dist/widget.js", import.meta.url);
// shortcut: fixture Listings, until roadmap #3 swaps in the RentCast adapter and its cache.
const fixture = new URL("../../tests/fixtures/rentcast/austin.json", import.meta.url);

const widgetJs = await readFile(widgetBundle, "utf8").catch(() => {
  console.error(
    `No widget bundle at ${fileURLToPath(widgetBundle)}. Run \`npm run build:widget\` (or \`npm run dev\`) first.`,
  );
  process.exit(1);
});
// A literal "</script" inside the inlined bundle would end the script tag early.
const widgetHtml = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module">${widgetJs.replaceAll("</script", "<\\/script")}</script></body></html>`;
const listings: unknown = JSON.parse(await readFile(fixture, "utf8"));

const mcp = createMcpHandler(() => createServer({ listings, widgetHtml }));

// node:http speaks IncomingMessage, the MCP handler speaks web Request and Response: bridge the two.
const http = createHttpServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  if (url.pathname !== "/mcp") {
    res.writeHead(404).end("Not found. The MCP endpoint is /mcp.");
    return;
  }
  try {
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const request = new Request(url, {
      method: req.method ?? "GET",
      headers: Object.entries(req.headers).flatMap(([name, value]) =>
        value === undefined ? [] : [[name, Array.isArray(value) ? value.join(", ") : value] as [string, string]],
      ),
      ...(hasBody ? { body: Readable.toWeb(req) as globalThis.ReadableStream, duplex: "half" } : {}),
    });
    const response = await mcp.fetch(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body as ReadableStream).pipe(res);
    else res.end();
  } catch (error) {
    console.error("MCP request failed:", error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

http.listen(port, () => console.log(`US House Search MCP server on http://localhost:${port}/mcp`));
