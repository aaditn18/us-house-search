import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { expect, test } from "vitest";
import { listings } from "../../tests/rentcast-fixtures.ts";
import { createServer } from "./create-server.ts";

const widgetHtml = "<!doctype html><div id=root></div>";

type LogEntry = Record<string, unknown>;

async function connect(inputs: { listings?: typeof listings; logged?: LogEntry[] } = {}) {
  const logged = inputs.logged ?? [];
  const server = createServer({
    listings: inputs.listings ?? listings,
    widgetHtml,
    log: (entry) => logged.push(entry),
  });
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  return client;
}

test("search_homes returns every fixture Home for any request", async () => {
  const client = await connect();

  const result = await client.callTool({ name: "search_homes", arguments: { query: "3 bed in Austin under $600k" } });

  expect(result.isError).toBeFalsy();
  expect(result.structuredContent).toMatchObject({ query: "3 bed in Austin under $600k" });
  const { homes } = result.structuredContent as { homes: unknown[] };
  expect(homes).toHaveLength(10);
  expect(homes[0]).toEqual({
    id: "4217-Berkman-Dr,-Austin,-TX-78723",
    status: "forSale",
    price: { dollars: 579000, per: "total" },
    beds: 3,
    baths: 2,
    squareFeet: 1740,
    address: { line: "4217 Berkman Dr", city: "Austin", state: "TX", zip: "78723" },
    location: { lat: 30.30561, lng: -97.69873 },
    photoUrl: null,
    matchReasons: [],
  });
});

test("search_homes returns rentals for rent at a monthly price, with unknown facts as null", async () => {
  const client = await connect();

  const result = await client.callTool({ name: "search_homes", arguments: { query: "1 bed to rent in Austin" } });

  const { homes } = result.structuredContent as { homes: unknown[] };
  expect(homes).toContainEqual({
    id: "907-W-Annie-St,-Unit-4,-Austin,-TX-78704",
    status: "forRent",
    price: { dollars: 1450, per: "month" },
    beds: 1,
    baths: 1,
    squareFeet: null,
    address: { line: "907 W Annie St, Unit 4", city: "Austin", state: "TX", zip: "78704" },
    location: { lat: 30.24987, lng: -97.76102 },
    photoUrl: null,
    matchReasons: [],
  });
  expect(homes).toContainEqual({
    id: "2013-Arborside-Dr,-Austin,-TX-78754",
    status: "forRent",
    price: { dollars: 2200, per: "month" },
    beds: 3,
    baths: 2.5,
    squareFeet: 1878,
    address: { line: "2013 Arborside Dr", city: "Austin", state: "TX", zip: "78754" },
    location: { lat: 30.35127, lng: -97.63391 },
    photoUrl: null,
    matchReasons: [],
  });
});

test("search_homes is advertised as a read-only tool that shows the home cards widget", async () => {
  const client = await connect();

  const { tools } = await client.listTools();

  expect(tools.map((tool) => tool.name)).toEqual(["search_homes"]);
  expect(tools[0]?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
  expect(tools[0]?._meta).toMatchObject({ ui: { resourceUri: "ui://widget/home-cards.html" } });
});

test("the home cards widget is served as an MCP Apps resource", async () => {
  const client = await connect();

  const { contents } = await client.readResource({ uri: "ui://widget/home-cards.html" });

  expect(contents).toEqual([
    expect.objectContaining({
      uri: "ui://widget/home-cards.html",
      mimeType: "text/html;profile=mcp-app",
      text: "<!doctype html><div id=root></div>",
    }),
  ]);
});

test.each([
  ["empty", ""],
  ["over 500 characters", "a".repeat(501)],
])("search_homes rejects a request that is %s with an error the model can act on", async (_, query) => {
  const client = await connect();

  const result = await client.callTool({ name: "search_homes", arguments: { query } });

  expect(result.isError).toBe(true);
  expect(JSON.stringify(result.content)).toContain("1 to 500 characters");
});

test("search_homes tells the model these are sample homes with no filters applied", async () => {
  const client = await connect();

  const result = await client.callTool({ name: "search_homes", arguments: { query: "anything" } });

  expect(result.content).toEqual([
    { type: "text", text: "10 sample homes. No filters are applied yet: these are fixture listings, not real homes." },
  ]);
});

test("search_homes skips each Listing missing its id, address, price or status, counts them, and returns every valid Home", async () => {
  const logged: LogEntry[] = [];
  // A real fixture record with exactly one required field removed, so each rule is proved on its own.
  const without = (field: string) => {
    const record: Record<string, unknown> = {
      ...(listings.forSale as Record<string, unknown>[])[0],
      id: `bad-${field}`,
    };
    delete record[field];
    return record;
  };
  const badRecords = ["id", "addressLine1", "price", "status"].map(without);
  const client = await connect({
    listings: { ...listings, forSale: [...(listings.forSale as unknown[]), ...badRecords] },
    logged,
  });

  const result = await client.callTool({ name: "search_homes", arguments: { query: "homes in Austin" } });

  expect(result.isError).toBeFalsy();
  const ids = (result.structuredContent as { homes: { id: string }[] }).homes.map((home) => home.id);
  expect(ids).toEqual([
    "4217-Berkman-Dr,-Austin,-TX-78723",
    "1913-Cedar-Ave,-Austin,-TX-78702",
    "6611-Shadywood-Dr,-Austin,-TX-78745",
    "5309-Avenue-F,-Austin,-TX-78751",
    "2817-Wheless-Ln,-Austin,-TX-78723",
    "7113-Lancret-Hill-Dr,-Austin,-TX-78745",
    "1407-Manor-Rd,-Unit-12,-Austin,-TX-78722",
    "3109-Govalle-Ave,-Austin,-TX-78702",
    "2013-Arborside-Dr,-Austin,-TX-78754",
    "907-W-Annie-St,-Unit-4,-Austin,-TX-78704",
  ]);
  expect(logged).toEqual([expect.objectContaining({ event: "search_homes", homes: 10, skipped: 4 })]);
});

test("each search_homes call is logged with counts and timing, never with the request", async () => {
  const logged: LogEntry[] = [];
  const client = await connect({ logged });
  const request = "quiet street near Zilker Park for my family";

  await client.callTool({ name: "search_homes", arguments: { query: request } });

  expect(logged).toEqual([{ event: "search_homes", homes: 10, skipped: 0, durationMs: expect.any(Number) }]);
  expect(JSON.stringify(logged)).not.toContain("Zilker");
});
