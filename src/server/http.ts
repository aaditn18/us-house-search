import { createServer, type Server, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { PICTURE_ROUTE } from "../maps/geoapify-maps.ts";
import { createServer as createMcpServer, type ServerInputs } from "./create-server.ts";

const MAP_ROUTE = "/map/";
const mapsOff = () => new Response("Maps are off.", { status: 404 });

/**
 * The app's HTTP server: the MCP endpoint at /mcp, a fresh stateless MCP server per request, and, when maps
 * are on, each Home's map image at /map/<Home id> and the Results Map's street pictures at PICTURE_ROUTE.
 */
export function createHttpServer(inputs: ServerInputs): Server {
  const mcp = createMcpHandler(() => createMcpServer(inputs), {
    onerror: (error) => console.error("MCP error:", error),
  });

  // node:http speaks IncomingMessage, the MCP handler and the map route speak web Request and Response: bridge them.
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    // Lets the handlers drop their work and streams when the client goes away.
    const clientGone = new AbortController();
    res.on("close", () => clientGone.abort());
    try {
      if (url.pathname.startsWith(MAP_ROUTE) && req.method === "GET") {
        // A malformed id becomes the empty id, which no cached Home has, so it gets the same 404.
        const homeId = safeDecode(url.pathname.slice(MAP_ROUTE.length));
        await send(
          res,
          inputs.maps
            ? await inputs.maps.serve(homeId, url.searchParams.get("v"), url.searchParams.get("size"))
            : mapsOff(),
        );
        return;
      }
      if (url.pathname === PICTURE_ROUTE && req.method === "GET") {
        await send(res, inputs.maps ? await inputs.maps.servePicture(url.searchParams) : mapsOff());
        return;
      }
      if (url.pathname !== "/mcp") {
        res.writeHead(404).end("Not found. The MCP endpoint is /mcp.");
        return;
      }
      const hasBody = req.method !== "GET" && req.method !== "HEAD";
      const request = new Request(url, {
        method: req.method ?? "GET",
        headers: Object.entries(req.headers).flatMap(([name, value]) =>
          value === undefined ? [] : [[name, Array.isArray(value) ? value.join(", ") : value] as [string, string]],
        ),
        signal: clientGone.signal,
        ...(hasBody ? { body: Readable.toWeb(req) as globalThis.ReadableStream, duplex: "half" } : {}),
      });
      await send(res, await mcp.fetch(request));
    } catch (error) {
      if (clientGone.signal.aborted) return;
      console.error("Request failed:", error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
}

async function send(res: ServerResponse, response: Response): Promise<void> {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body) await pipeline(Readable.fromWeb(response.body as ReadableStream), res);
  else res.end();
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
}
