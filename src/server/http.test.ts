import { once } from "node:events";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, expect, test } from "vitest";
import { createHttpServer } from "./http.ts";

const listings: unknown = JSON.parse(
  await readFile(new URL("../../tests/fixtures/rentcast/austin.json", import.meta.url), "utf8"),
);
const servers: ReturnType<typeof createHttpServer>[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

// Starts the app on a free port of this machine only; no request leaves localhost.
async function start() {
  const server = createHttpServer({ listings, widgetHtml: "<!doctype html>" });
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("an MCP client over Streamable HTTP can call search_homes at /mcp", async () => {
  const base = await start();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));

  const result = await client.callTool({ name: "search_homes", arguments: { query: "homes in Austin" } });
  await client.close();

  expect(result.isError).toBeFalsy();
  expect((result.structuredContent as { homes: unknown[] }).homes).toHaveLength(8);
});

test("any path other than /mcp is not found", async () => {
  const base = await start();

  const response = await fetch(`${base}/`);

  expect(response.status).toBe(404);
});
