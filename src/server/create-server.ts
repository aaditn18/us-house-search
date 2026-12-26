import { createHash } from "node:crypto";
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { cityNames, coveredCityIn } from "../homes/covered-cities.ts";
import { type Criteria, chipsFor, type PriceRange, type StatusCriterion } from "../homes/criteria.ts";
import type { Dollars, Home, HomeRef, SearchResult, WidgetHomes } from "../homes/home.ts";
import { matchHomes } from "../homes/match-homes.ts";
import { homesFromRentCast } from "../homes/rentcast-listing.ts";
import type { ListingKind, ListingsProvider, NoSnapshot, Snapshot, Source } from "../homes/rentcast-snapshots.ts";
import type { Maps } from "../maps/geoapify-maps.ts";

// How many Homes one result shows; the side panel's "Show more" is roadmap #5 (FOLLOWUPS row 19).
const SHOWN = 10;
const count = new Intl.NumberFormat("en-US");

// Told to the model with every result, so its reply stays short and never contradicts the cards (FOLLOWUPS row 13).
const CARDS_SHOW_THE_HOMES =
  "The cards already show each Home with its map: don't list, tabulate, map or re-filter them.";

const dollars = z.number().int("criteria.price must be whole dollars").positive().max(100_000_000);

// The tool's criteria argument: the trust boundary where ChatGPT's reading of the request becomes typed Criteria.
const criteriaInput = z
  .object({
    city: z
      .string()
      .max(100, "criteria.city must be at most 100 characters")
      .optional()
      .describe("The covered city the person asked for, such as 'Austin, TX'. Leave out when they named none."),
    status: z
      .enum(["forSale", "forRent", "either"])
      .describe("forSale or forRent when the words say so, otherwise either."),
    price: z
      .object({
        min: dollars.optional().describe("The lowest price in dollars: a total for sale, or a rent per month."),
        max: dollars.optional().describe("The highest price in dollars: a total for sale, or a rent per month."),
      })
      .refine(({ min, max }) => min === undefined || max === undefined || min <= max, {
        message: "criteria.price.min must be at most criteria.price.max",
      })
      .optional(),
  })
  .refine(({ price, status }) => price === undefined || status !== "either", {
    message: "A price needs status forSale or forRent: a sale price and a monthly rent can't share one range.",
  });

const kindsFor: Record<StatusCriterion, ListingKind[]> = {
  forSale: ["sale"],
  forRent: ["rental"],
  either: ["sale", "rental"],
};

// The parsed bounds become Dollars here, at the edge, and an empty range is no Criterion at all.
function priceOf(price: { min?: number | undefined; max?: number | undefined } | undefined): { price?: PriceRange } {
  if (price?.min === undefined && price?.max === undefined) return {};
  return {
    price: {
      ...(price.min === undefined ? {} : { min: price.min as Dollars }),
      ...(price.max === undefined ? {} : { max: price.max as Dollars }),
    },
  };
}

function toRef(home: Home, index: number): HomeRef {
  const { status, id, address, price, beds, baths, squareFeet, matchReasons } = home;
  const line = `${address.line}, ${address.city}, ${address.state} ${address.zip}`;
  return { position: index + 1, status, id, address: line, price, beds, baths, squareFeet, matchReasons };
}

// ChatGPT's anonymized ids, as OpenAI's Apps SDK reference names them; feature 4's per-chat memory will key on both.
function idsSent(meta: Record<string, unknown> | undefined): SearchLog["ids"] {
  const present = (key: string) => typeof meta?.[key] === "string" && meta[key] !== "";
  return { user: present("openai/subject"), conversation: present("openai/session") };
}

type Coverage = { checked: number; listings: number; allLoaded: boolean; complete: boolean };

/** The line above the cards, which the model also gets, such as "37 matches in Austin, TX, from 1,000 of …". */
function countLine(city: string, matches: number, coverage: Coverage, staleDays: number | null): string {
  const found = `${count.format(matches)} ${matches === 1 ? "match" : "matches"} in ${city}`;
  const checked = count.format(coverage.checked);
  const from = coverage.complete
    ? `from all ${checked} of the city's listings`
    : coverage.allLoaded
      ? `from ${checked} of the city's ${count.format(coverage.listings)} listings`
      : `from ${checked} of the city's listings (only part of them is loaded)`;
  const stale = staleDays === null ? "" : ` Prices from ${staleDays} days ago: live data is unavailable.`;
  return `${found}, ${from}.${stale}`;
}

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
export type Outcome = "results" | "askedForCity" | "uncoveredCity" | "notCached" | "unavailable" | "failed";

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
  /** Homes shown. */
  homes: number;
  /** Every Match, shown or not. */
  matches: number;
  /** Whether ChatGPT sent its anonymized user and conversation ids with the call: never their values. */
  ids: { user: boolean; conversation: boolean };
  /** The names of the request's _meta keys, never their values, so the ids' absence can be told from a renaming. */
  metaKeys: string[];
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
      description: [
        "Find US homes matching what the person asks for. Turn their request into criteria and pass them every time,",
        "even when they only refine the last search. Status is either unless the words say for sale or for rent; a",
        "price needs one Status ('$2,500 a month' means for rent). Only",
        `${cityNames.join(" and ")} are covered so far: pass the one the person names as criteria.city, leave it out`,
        "when they name none, and tell them when they ask for another city that it isn't covered yet.",
      ].join(" "),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
      _meta: { ui: { resourceUri: widgetUri } },
      inputSchema: z.object({
        query: z
          .string()
          .min(1, "query must be 1 to 500 characters")
          .max(500, "query must be 1 to 500 characters")
          .describe("The person's latest message, word for word, such as '3 bed in Austin under $600k'."),
        criteria: criteriaInput,
      }),
    },
    async (args, ctx) => {
      const started = performance.now();
      const entry: Omit<SearchLog, "durationMs"> = {
        event: "search_homes",
        outcome: "failed",
        source: null,
        ageDays: null,
        requestsUsed: null,
        homes: 0,
        matches: 0,
        ids: idsSent(ctx.mcpReq._meta),
        metaKeys: Object.keys(ctx.mcpReq._meta ?? {}).sort(),
        skipped: 0,
        skippedFields: [],
      };
      try {
        const { query } = args;
        // ChatGPT often leaves city out, or fills it with a state, so the request text is the fallback.
        const named = args.criteria.city || null;
        const city = (named && coveredCityIn(named)) ?? coveredCityIn(query);
        // Full Homes go only to the widget (_meta); the model gets the short references (structuredContent).
        const reply = (
          outcome: Outcome,
          result: Omit<SearchResult, "query" | "homes">,
          text = result.summary,
          homes: Home[] = [],
        ) => {
          Object.assign(entry, { outcome, homes: homes.length, matches: result.matches });
          const widget: WidgetHomes = { homes };
          return {
            content: [{ type: "text" as const, text }],
            structuredContent: { query, ...result, homes: homes.map(toRef) },
            _meta: widget,
          };
        };
        const nothing = { chips: [], matches: 0, checked: 0, sample: false, staleDays: null };

        if (named && !city) {
          entry.outcome = "uncoveredCity";
          const text = `criteria.city "${named}" isn't covered: pass ${cityNames.join(" or ")}, or tell the person it isn't covered yet.`;
          return { content: [{ type: "text" as const, text }], isError: true };
        }
        if (!city) {
          const summary = `Which city: ${cityNames.join(" or ")}? Other cities aren't covered yet.`;
          return reply("askedForCity", { city: null, criteria: null, summary, ...nothing });
        }
        const { status, price } = args.criteria;
        const criteria: Criteria = status === "either" ? { city, status } : { city, status, ...priceOf(price) };
        // Only the Snapshots the Status needs, so a search for sale never spends a request on rentals.
        const kinds = kindsFor[criteria.status];
        const found = await Promise.all(kinds.map((kind) => provider.snapshot(city, kind)));
        const errors = found.flatMap((one) => (one.error ? [one.error] : []));
        if (errors.length > 0) entry.errors = errors;
        // A kind the Status doesn't need has index -1, so no Snapshot.
        const snapshotOf = (kind: ListingKind) => orNull(found[kinds.indexOf(kind)] ?? { missing: "notCached" });
        const [sale, rental] = [snapshotOf("sale"), snapshotOf("rental")];
        const served = found.filter(isSnapshot);
        if (served.length === 0) {
          const unavailable = found.some((one) => !isSnapshot(one) && one.missing === "unavailable");
          const summary = unavailable
            ? `${city} is unavailable right now: live data can't be fetched, so there are no Homes to show.`
            : `${city} isn't cached yet, so there are no Homes to show.`;
          return reply(unavailable ? "unavailable" : "notCached", { city, criteria, summary, ...nothing });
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
        const { matches } = matchHomes(parsed.homes, criteria);
        const shown = matches.slice(0, SHOWN).map((home) => ({ ...home, mapUrl: maps?.urlFor(home.id) ?? null }));
        const staleDays = source === "stale" ? ageDays : null;
        const coverage = {
          checked: parsed.homes.length,
          listings: served.reduce((sum, one) => sum + one.total, 0),
          // A Snapshot the Status needs but that isn't cached leaves the city's listings only partly loaded.
          allLoaded: served.length === kinds.length,
          complete: found.every((one) => isSnapshot(one) && one.complete),
        };
        const summary = countLine(city, matches.length, coverage, staleDays);
        const result = {
          city,
          criteria,
          chips: chipsFor(criteria),
          summary,
          matches: matches.length,
          checked: coverage.checked,
          sample: !coverage.complete,
          staleDays,
        };
        return reply("results", result, `${summary} ${CARDS_SHOW_THE_HOMES}`, shown);
      } finally {
        const requestsUsed = await provider.requestsUsed().catch(() => null);
        log({ ...entry, requestsUsed, durationMs: Math.round(performance.now() - started) });
      }
    },
  );

  return server;
}
