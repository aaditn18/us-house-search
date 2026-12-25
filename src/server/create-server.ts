import { createHash } from "node:crypto";
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { cityNames, coveredCityIn } from "../homes/covered-cities.ts";
import type { SearchResult } from "../homes/home.ts";
import { homesFromRentCast } from "../homes/rentcast-listing.ts";
import type { ListingsProvider, NoSnapshot, Snapshot, Source } from "../homes/rentcast-snapshots.ts";
import type { Maps } from "../maps/geoapify-maps.ts";

// How many Homes one result shows; the side panel's "Show more" is roadmap #5 (FOLLOWUPS row 19).
const SHOWN = 10;
const count = new Intl.NumberFormat("en-US");
export type ServerInputs = {
  /** Where search_homes gets each city's Snapshots. */
  provider: ListingsProvider;
  /** The widget's complete HTML document. */
  widgetHtml: string;
  /** Receives one entry per search_homes call. */
  log: (entry: SearchLog) => void;
  /** Map images for the cards, or null when maps are off. */
  maps: Maps | null;
};

/** How a search_homes call ended. */
export type Outcome = "results" | "askedForCity" | "notCached" | "unavailable" | "failed";

/**
 * What each search_homes call logs, even when it fails: what happened, where the Homes came from, and counts. Never
 * the request text, so no search is ever tied to a person.
 */
export type SearchLog = {
  event: "search_homes";
  outcome: Outcome;
  source: Source | null;
  /** The oldest served Snapshot's age, in whole days. */
  ageDays: number | null;
  /** RentCast requests the app sent in the cap's 31-day window. */
  requestsUsed: number | null;
  homes: number;
  skipped: number;
  skippedFields: string[];
  /** Why a Snapshot couldn't be fetched or refreshed, such as "Austin, TX sale: RentCast answered 503." */
  errors?: string[];
  durationMs: number;
};

const isSnapshot = (found: Snapshot | NoSnapshot): found is Snapshot => !("missing" in found);
const orNull = (found: Snapshot | NoSnapshot) => (isSnapshot(found) ? found : null);

/** Builds the US House Search MCP server: the search_homes tool and its widget. */
export function createServer({ provider, widgetHtml, log, maps }: ServerInputs): McpServer {
  const server = new McpServer({ name: "us-house-search", version: "0.0.0" });
  // The widget's script is inlined, so the only origin it loads anything from is ours, for the map images.
  const csp = { resourceDomains: maps ? [maps.origin] : [] };
  // ChatGPT caches a widget by its address, so the address carries a fingerprint of everything the resource serves:
  // a new build or a new image origin gets a new address, and ChatGPT fetches it instead of showing the old one.
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([widgetHtml, csp]))
    .digest("hex")
    .slice(0, 12);
  const widgetUri = `ui://widget/home-cards-${fingerprint}.html`;

  registerAppResource(server, "Home cards", widgetUri, { mimeType: RESOURCE_MIME_TYPE }, async () => ({
    contents: [
      {
        uri: widgetUri,
        mimeType: RESOURCE_MIME_TYPE,
        text: widgetHtml,
        _meta: { ui: { csp } },
      },
    ],
  }));

  registerAppTool(
    server,
    "search_homes",
    {
      title: "Search homes",
      description: `Find US homes matching a request written in plain words. Only ${cityNames.join(" and ")} are covered so far: pass the one the person names as city, leave city out when they name none, and tell them when they ask for another city that it isn't covered yet.`,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
      _meta: { ui: { resourceUri: widgetUri } },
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
      const started = performance.now();
      const entry: Omit<SearchLog, "durationMs"> = {
        event: "search_homes",
        outcome: "failed",
        source: null,
        ageDays: null,
        requestsUsed: null,
        homes: 0,
        skipped: 0,
        skippedFields: [],
      };
      try {
        const { query } = args;
        // ChatGPT often leaves city out, or fills it with a state, so the request text is the fallback.
        const city = coveredCityIn(args.city ?? "") ?? coveredCityIn(query);
        const reply = (outcome: Outcome, result: Omit<SearchResult, "query">, text = result.summary) => {
          Object.assign(entry, { outcome, homes: result.homes.length });
          return { content: [{ type: "text" as const, text }], structuredContent: { query, ...result } };
        };
        const nothing = { homes: [], drawnFrom: 0, sample: false, staleDays: null };

        if (!city) {
          const summary = `Which city: ${cityNames.join(" or ")}? Other cities aren't covered yet.`;
          return reply("askedForCity", { city: null, summary, ...nothing });
        }
        const found = await Promise.all([provider.snapshot(city, "sale"), provider.snapshot(city, "rental")]);
        const errors = found.flatMap((one) => (one.error ? [one.error] : []));
        if (errors.length > 0) entry.errors = errors;
        const [sale, rental] = [orNull(found[0]), orNull(found[1])];
        const served = [sale, rental].filter((one): one is Snapshot => one !== null);
        if (served.length === 0) {
          const unavailable = found.some((one) => !isSnapshot(one) && one.missing === "unavailable");
          const summary = unavailable
            ? `${city} is unavailable right now: live data can't be fetched, so there are no Homes to show.`
            : `${city} isn't cached yet, so there are no Homes to show.`;
          return reply(unavailable ? "unavailable" : "notCached", { city, summary, ...nothing });
        }

        const parsed = homesFromRentCast({ forSale: sale?.listings ?? [], forRent: rental?.listings ?? [] });
        const ageDays = Math.max(...served.map((one) => one.ageDays));
        const source: Source = served.some((one) => one.source === "stale")
          ? "stale"
          : served.some((one) => one.source === "live")
            ? "live"
            : "cache";
        Object.assign(entry, { source, ageDays, skipped: parsed.skipped, skippedFields: parsed.skippedFields });
        // A refresh of either kind may have dropped Homes, so their saved maps go too. A failed cleanup only leaves
        // files behind, so it never fails the search.
        if (served.some((one) => one.source === "live")) {
          await maps?.prune().catch((error: unknown) => console.error("Map cleanup failed:", error));
        }
        const shown = parsed.homes.slice(0, SHOWN).map((home) => ({ ...home, mapUrl: maps?.urlFor(home.id) ?? null }));
        // A missing Snapshot counts too: with no rentals cached, the Homes are only part of the city's.
        const sample = [sale, rental].some((one) => !one?.complete);
        const staleDays = source === "stale" ? ageDays : null;
        const summary = [
          `${shown.length} of ${count.format(parsed.homes.length)} Homes in ${city}`,
          sample ? " (only part of the city's listings)" : "",
          ", newest first.",
          staleDays === null ? "" : ` Prices from ${staleDays} days ago: live data is unavailable.`,
        ].join("");
        const result = { city, summary, homes: shown, drawnFrom: parsed.homes.length, sample, staleDays };
        // shortcut: no filtering yet, until roadmap #4 turns the query into criteria and matches them in code.
        return reply("results", result, `${summary} No other filters yet.`);
      } finally {
        const requestsUsed = await provider.requestsUsed().catch(() => null);
        log({ ...entry, requestsUsed, durationMs: Math.round(performance.now() - started) });
      }
    },
  );

  return server;
}
