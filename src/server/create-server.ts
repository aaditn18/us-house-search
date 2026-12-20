import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { SearchResult } from "../homes/home.ts";
import { homesFromRentCast, type RentCastListings } from "../homes/rentcast-listing.ts";

const WIDGET_URI = "ui://widget/home-cards.html";

export type ServerInputs = {
  /** RentCast sale and rental listings responses, parsed on every call. */
  listings: RentCastListings;
  /** The widget's complete HTML document. */
  widgetHtml: string;
};

/** Builds the US House Search MCP server: the search_homes tool and its widget. */
export function createServer({ listings, widgetHtml }: ServerInputs): McpServer {
  const server = new McpServer({ name: "us-house-search", version: "0.0.0" });

  registerAppResource(server, "Home cards", WIDGET_URI, { mimeType: RESOURCE_MIME_TYPE }, async () => ({
    contents: [{ uri: WIDGET_URI, mimeType: RESOURCE_MIME_TYPE, text: widgetHtml }],
  }));

  registerAppTool(
    server,
    "search_homes",
    {
      title: "Search homes",
      description: "Find US homes matching a request written in plain words.",
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: WIDGET_URI } },
      inputSchema: z.object({
        query: z
          .string()
          .min(1, "query must be 1 to 500 characters")
          .max(500, "query must be 1 to 500 characters")
          .describe("The person's request in their own words, such as '3 bed in Austin under $600k'."),
      }),
    },
    async ({ query }) => {
      const homes = homesFromRentCast(listings);
      // shortcut: fixture data and no filtering, until roadmap #3 (live listings) and #4 (criteria) replace both.
      const text = `${homes.length} sample homes. No filters are applied yet: these are fixture listings, not real homes.`;
      return { content: [{ type: "text", text }], structuredContent: { query, homes } satisfies SearchResult };
    },
  );

  return server;
}
