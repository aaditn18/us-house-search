import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { SearchResult } from "../homes/home.ts";
import { homesFromRentCast } from "../homes/rentcast-listing.ts";
import { type CoveredCity, coveredCities, type ListingsProvider } from "../homes/rentcast-snapshots.ts";

const WIDGET_URI = "ui://widget/home-cards.html";
// How many Homes one result shows; the side panel's "Show more" is roadmap #5 (FOLLOWUPS row 19).
const SHOWN = 10;
const count = new Intl.NumberFormat("en-US");
const cityNames = Object.keys(coveredCities) as CoveredCity[];
// Each covered city's name as a whole word, in any case, so "Austin", "austin tx" and "Austin, TX" all name Austin, TX.
const cityPatterns = cityNames.map((name) => ({ name, pattern: new RegExp(`\\b${coveredCities[name].city}\\b`, "i") }));

/** The one covered city the text names, or undefined when it names none or several. */
function coveredCityIn(text: string): CoveredCity | undefined {
  const named = cityPatterns.filter(({ pattern }) => pattern.test(text));
  return named.length === 1 ? named[0]?.name : undefined;
}

export type ServerInputs = {
  /** Where search_homes gets each city's Snapshots. */
  listings: ListingsProvider;
  /** The widget's complete HTML document. */
  widgetHtml: string;
  /** Receives one entry per search_homes call. */
  log: (entry: SearchLog) => void;
};

/** What each search_homes call logs: counts and timing only, never the request text, so no search is ever tied to a person. */
export type SearchLog = { event: "search_homes"; homes: number; skipped: number; durationMs: number };

/** Builds the US House Search MCP server: the search_homes tool and its widget. */
export function createServer({ listings, widgetHtml, log }: ServerInputs): McpServer {
  const server = new McpServer({ name: "us-house-search", version: "0.0.0" });

  registerAppResource(server, "Home cards", WIDGET_URI, { mimeType: RESOURCE_MIME_TYPE }, async () => ({
    contents: [{ uri: WIDGET_URI, mimeType: RESOURCE_MIME_TYPE, text: widgetHtml }],
  }));

  registerAppTool(
    server,
    "search_homes",
    {
      title: "Search homes",
      description: `Find US homes matching a request written in plain words. Only ${cityNames.join(" and ")} are covered so far: pass the one the person names as city, leave city out when they name none, and tell them when they ask for another city that it isn't covered yet.`,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
      _meta: { ui: { resourceUri: WIDGET_URI } },
      inputSchema: z.object({
        query: z
          .string()
          .min(1, "query must be 1 to 500 characters")
          .max(500, "query must be 1 to 500 characters")
          .describe("The person's request in their own words, such as '3 bed in Austin under $600k'."),
        city: z
          .string()
          .max(100, "city must be at most 100 characters")
          .optional()
          .describe("The city the person asked for, such as 'Austin, TX'. Leave out when they named none."),
      }),
    },
    async (args) => {
      const { query } = args;
      // ChatGPT often leaves city out even when the request names one, so the request text is the fallback.
      const city = coveredCityIn(args.city ?? query);
      const started = performance.now();
      const reply = (result: SearchResult, skipped: number, text = result.summary) => {
        log({
          event: "search_homes",
          homes: result.homes.length,
          skipped,
          durationMs: Math.round(performance.now() - started),
        });
        return { content: [{ type: "text" as const, text }], structuredContent: result };
      };

      if (!city) {
        const summary = `Which city: ${cityNames.join(" or ")}? Other cities aren't covered yet.`;
        return reply({ query, city: null, summary, homes: [] }, 0);
      }
      const [sale, rental] = await Promise.all([listings.snapshot(city, "sale"), listings.snapshot(city, "rental")]);
      if (!sale && !rental) {
        return reply(
          { query, city, summary: `${city} isn't cached yet, so there are no Homes to show.`, homes: [] },
          0,
        );
      }
      const { homes, skipped } = homesFromRentCast({ forSale: sale?.listings ?? [], forRent: rental?.listings ?? [] });
      const shown = homes.slice(0, SHOWN);
      const sample = [sale, rental].some((snapshot) => snapshot && !snapshot.complete)
        ? " (only part of the city's listings)"
        : "";
      const summary = `${shown.length} of ${count.format(homes.length)} Homes in ${city}${sample}, newest first.`;
      // shortcut: no filtering yet, until roadmap #4 turns the query into criteria and matches them in code.
      return reply({ query, city, summary, homes: shown }, skipped, `${summary} No other filters yet.`);
    },
  );

  return server;
}
