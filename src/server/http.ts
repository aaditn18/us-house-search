import { createServer, type Server } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createServer as createMcpServer, type ServerInputs } from "./create-server.ts";

/** The app's HTTP server: the MCP endpoint at /mcp, a fresh stateless MCP server per request. */
export function createHttpServer(inputs: ServerInputs): Server {
  const mcp = createMcpHandler(() => createMcpServer(inputs), {
    onerror: (error) => console.error("MCP error:", error),
  });

  // node:http speaks IncomingMessage, the MCP handler speaks web Request and Response: bridge the two.
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname !== "/mcp") {
      res.writeHead(404).end("Not found. The MCP endpoint is /mcp.");
      return;
    }
    // Lets the MCP handler drop its work and streams when the client goes away.
    const clientGone = new AbortController();
    res.on("close", () => clientGone.abort());
    try {
      const hasBody = req.method !== "GET" && req.method !== "HEAD";
      const request = new Request(url, {
        method: req.method ?? "GET",
        headers: Object.entries(req.headers).flatMap(([name, value]) =>
          value === undefined ? [] : [[name, Array.isArray(value) ? value.join(", ") : value] as [string, string]],
        ),
        signal: clientGone.signal,
        ...(hasBody ? { body: Readable.toWeb(req) as globalThis.ReadableStream, duplex: "half" } : {}),
      });
      const response = await mcp.fetch(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) await pipeline(Readable.fromWeb(response.body as ReadableStream), res);
      else res.end();
    } catch (error) {
      if (clientGone.signal.aborted) return;
      console.error("MCP request failed:", error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
}
