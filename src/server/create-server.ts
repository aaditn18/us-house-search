import { createHash } from "node:crypto";
import { RESOURCE_MIME_TYPE, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";
import { cheaperMax } from "../homes/cheaper-max.ts";
import { type CoveredCity, cityNames, coveredCityIn } from "../homes/covered-cities.ts";
import {
  type Bounds,
  type Change,
  type Criteria,
  changeBetween,
  chipsFor,
  orList,
  type Priority,
  type Range,
  titleFor,
} from "../homes/criteria.ts";
import { type Headline, headlineFor } from "../homes/headline.ts";
import {
  type Dollars,
  type Home,
  type HomeRef,
  propertyTypes,
  type Searched,
  type SearchResult,
  type SquareFeet,
  type Status,
  type WidgetHomes,
} from "../homes/home.ts";
import { matchHomes, PANEL_HOMES, PLACES } from "../homes/match-homes.ts";
import {
  checkQuery,
  type Mismatch,
  type MismatchReason,
  mismatchReasons,
  reasonDisagrees,
  SALE_PRICE_FROM,
} from "../homes/query-check.ts";
import { homesFromRentCast } from "../homes/rentcast-listing.ts";
import type { ListingKind, ListingsProvider, NoSnapshot, Snapshot, Source } from "../homes/rentcast-snapshots.ts";
import type { Maps } from "../maps/geoapify-maps.ts";
import type { Chat, ChatIds, ChatMemory } from "./chat-memory.ts";

const count = new Intl.NumberFormat("en-US");

// Told to the model with every result, so its reply stays short and never contradicts the cards (spec #22; FOLLOWUPS
// rows 13 and 25). The next step is a question unless the headline already suggests a change. The person learns both
// ways to refine: in the Results Panel, or by talking (spec #49).
const replyRule = (headline: Headline) =>
  "Reply in at most three sentences: what was found, what couldn't be checked, and what changed or how you read" +
  " vague words; the headline; " +
  (headline.suggestsChange
    ? "no question of your own: the headline already suggests a change."
    : "one next step as a question.") +
  " Say the Homes and chips are in the panel, where the person can edit the chips, or they can just tell you what to" +
  " change. Never list, tabulate, map or re-filter the Homes the cards show; never call a Similar Home a match; use a Home's" +
  " reference only when the person asks about that Home; never describe who an area suits or call it safe.";

// How ChatGPT picks the one Status of a search (ADR 0005); the query check rejects a price that contradicts it.
const statusOrder =
  "criteria.status is forSale or forRent, never both: the person's words decide ('rent', 'lease' or 'a month' mean " +
  "forRent; 'buy', 'for sale' or 'mortgage' mean forSale and win over 'a month'), otherwise the price " +
  `($${count.format(SALE_PRICE_FROM)} or more is forSale, less is forRent), otherwise forSale.`;

const dollars = z.number().int("criteria.price must be whole dollars").positive().max(100_000_000);

// must: a Home has to meet it. nice: it only ranks the Homes that meet every must-have.
const priority = z
  .enum(["must", "nice"])
  .describe(
    "must when the person needs it; nice when they would like it, however they say so ('ideally', 'I'd love').",
  );

const IDEALLY =
  "A wish within this must-have, in the same shape: '3+ beds, ideally 4' is beds { min: 3, priority: 'must', " +
  "ideally: { min: 4, max: 4 } }.";

// The two rules every wish follows, whatever its kind: only a must-have takes one, and it lies within that must-have.
const mustOnly = ({ priority, ideally }: { priority: Priority; ideally?: unknown }) =>
  ideally === undefined || priority === "must";
const mustOnlyError = (name: string) => ({
  message: `criteria.${name}.ideally needs priority must; a nice-to-have takes no wish`,
});
const withinError = (name: string) => ({ message: `criteria.${name}.ideally must lie within criteria.${name}` });

type Bound = { min?: number | undefined; max?: number | undefined };
const ordered = ({ min, max }: Bound) => min === undefined || max === undefined || min <= max;
// A bound the wish leaves open is its need's, since the need already filters on it: "1,500–2,500 sq ft, ideally
// 2,000+" wishes for 2,000–2,500.
const insideRange = (need: Bound, wish: Bound) => {
  const [min, max] = [wish.min ?? need.min, wish.max ?? need.max];
  return (
    (need.min === undefined || (min !== undefined && min >= need.min)) &&
    (need.max === undefined || (max !== undefined && max <= need.max)) &&
    ordered({ min, max })
  );
};
const insideList = (need: string[], wish: string[]) => wish.every((item) => need.includes(item));

// A min-max pair, both optional, with min ≤ max, a priority and an optional wish: the shape of every range Criterion.
function rangeInput<T extends z.ZodType<number>>(name: string, bound: T, [least, most]: [string, string]) {
  const pair = { min: bound.optional().describe(least), max: bound.optional().describe(most) };
  return z
    .object({
      ...pair,
      priority,
      ideally: z
        .object(pair)
        .refine(ordered, { message: `criteria.${name}.ideally.min must be at most criteria.${name}.ideally.max` })
        .optional()
        .describe(IDEALLY),
    })
    .refine(ordered, { message: `criteria.${name}.min must be at most criteria.${name}.max` })
    .refine(mustOnly, mustOnlyError(name))
    .refine((range) => range.ideally === undefined || insideRange(range, range.ideally), withinError(name))
    .optional();
}

const zipList = z
  .array(z.string().regex(/^\d{5}$/, "each of criteria.zips must be 5 digits"))
  .min(1)
  .max(10, "criteria.zips takes at most 10 ZIPs");
const typeList = z.array(z.enum(propertyTypes)).min(1).max(propertyTypes.length);

// The tool's criteria argument: the trust boundary where ChatGPT's reading of the request becomes typed Criteria.
const criteriaInput = z.object({
  city: z
    .string()
    .max(100, "criteria.city must be at most 100 characters")
    .optional()
    .describe("The covered city the person asked for, such as 'Austin, TX'. Leave out when they named none."),
  zips: z
    .object({ codes: zipList, priority, ideally: z.object({ codes: zipList }).optional().describe(IDEALLY) })
    .refine(mustOnly, mustOnlyError("zips"))
    .refine(({ codes, ideally }) => ideally === undefined || insideList(codes, ideally.codes), withinError("zips"))
    .optional()
    .describe(
      "5-digit ZIP codes the person named, or that cover a neighborhood or area they named; as a must-have, a " +
        "Home in any qualifies.",
    ),
  status: z.enum(["forSale", "forRent"], { error: statusOrder }).describe(statusOrder),
  price: rangeInput("price", dollars, [
    "The lowest price in dollars: a total for sale, or a rent per month.",
    "The highest price in dollars: a total for sale, or a rent per month.",
  ]),
  beds: rangeInput("beds", z.number().int("criteria.beds must be whole").min(0).max(20), [
    "The fewest bedrooms wanted.",
    "The most bedrooms wanted; 0 is a studio.",
  ]),
  baths: rangeInput("baths", z.number().multipleOf(0.5, "criteria.baths must be whole or half baths").min(0).max(20), [
    "The fewest bathrooms wanted.",
    "The most bathrooms wanted.",
  ]),
  squareFeet: rangeInput("squareFeet", z.number().int("criteria.squareFeet must be whole").min(1).max(100_000), [
    "The smallest size wanted, in square feet.",
    "The largest size wanted, in square feet.",
  ]),
  propertyTypes: z
    .object({ types: typeList, priority, ideally: z.object({ types: typeList }).optional().describe(IDEALLY) })
    .refine(mustOnly, mustOnlyError("propertyTypes"))
    .refine(
      ({ types, ideally }) => ideally === undefined || insideList(types, ideally.types),
      withinError("propertyTypes"),
    )
    .optional()
    .describe("The property types the person accepts; a Home of any of them qualifies. Land only when asked for."),
});

const uncheckedInput = z
  .array(
    z
      .string()
      .trim()
      .min(1, "each of uncheckedRequests must have text")
      .max(60, "each of uncheckedRequests is at most 60 characters"),
  )
  .max(5, "uncheckedRequests takes at most 5")
  .optional()
  .describe("What the person asked for that no criterion can express, in their words, such as 'charming'.");

const kindFor: Record<Status, ListingKind> = { forSale: "sale", forRent: "rental" };

// An empty range is no bound at all, and an absent bound leaves no key behind. A minimum of 0 holds for every Home with
// the fact on record, so it filters on nothing; kept, it would only hide the Homes whose fact is unknown.
function boundsOf<T extends number>(range: Bound | undefined): Bounds<T> | undefined {
  const min = range?.min === 0 ? undefined : range?.min;
  const max = range?.max;
  if (min === undefined && max === undefined) return undefined;
  return { ...(min === undefined ? {} : { min: min as T }), ...(max === undefined ? {} : { max: max as T }) };
}

// A range with its wish. A need with no bounds but a wish is the wish alone, as a nice-to-have ("ideally 4 beds").
function rangeOf<T extends number>(
  range: (Bound & { priority: Priority; ideally?: Bound | undefined }) | undefined,
): Range<T> | undefined {
  if (!range) return undefined;
  const [need, wish] = [boundsOf<T>(range), boundsOf<T>(range.ideally)];
  if (!need) return wish ? { ...wish, priority: "nice" } : undefined;
  if (range.priority === "nice") return { ...need, priority: "nice" };
  return { ...need, priority: "must", ...(wish ? { ideally: wish } : {}) };
}

const once = <V>(items: V[]) => [...new Set(items)];

/** The parsed argument as Criteria: ranges without empty bounds, prices as Dollars, ZIPs and types without repeats. */
function toCriteria(city: CoveredCity, input: z.output<typeof criteriaInput>): Criteria {
  const { status, price, zips, beds, baths, squareFeet, propertyTypes } = input;
  const zipCodes: Criteria["zips"] = zips && {
    codes: once(zips.codes),
    ...(zips.priority === "nice"
      ? { priority: "nice" }
      : { priority: "must", ...(zips.ideally ? { ideally: { codes: once(zips.ideally.codes) } } : {}) }),
  };
  const types: Criteria["propertyTypes"] = propertyTypes && {
    types: once(propertyTypes.types),
    ...(propertyTypes.priority === "nice"
      ? { priority: "nice" }
      : {
          priority: "must",
          ...(propertyTypes.ideally ? { ideally: { types: once(propertyTypes.ideally.types) } } : {}),
        }),
  };
  const [bedRange, bathRange, sizeRange] = [rangeOf(beds), rangeOf(baths), rangeOf<SquareFeet>(squareFeet)];
  const facts = {
    ...(zipCodes ? { zips: zipCodes } : {}),
    ...(bedRange ? { beds: bedRange } : {}),
    ...(bathRange ? { baths: bathRange } : {}),
    ...(sizeRange ? { squareFeet: sizeRange } : {}),
    ...(types ? { propertyTypes: types } : {}),
  };
  const priced = rangeOf<Dollars>(price);
  return { city, status, ...facts, ...(priced ? { price: priced } : {}) };
}

function toRef(home: Home, index: number): HomeRef {
  const { status, id, address, price, beds, baths, squareFeet, matchReasons, similar } = home;
  const line = `${address.line}, ${address.city}, ${address.state} ${address.zip}`;
  return { position: index + 1, status, id, address: line, price, beds, baths, squareFeet, matchReasons, similar };
}

// ChatGPT's anonymized ids, as OpenAI's Apps SDK reference names them, which the per-chat memory keys on.
function idsOf(meta: Record<string, unknown> | undefined): ChatIds {
  const text = (key: string) => {
    const value = meta?.[key];
    return typeof value === "string" && value !== "" ? value : null;
  };
  return { user: text("openai/subject"), conversation: text("openai/session") };
}

// Whether each id arrived, never its value.
function idsSent(meta: Record<string, unknown> | undefined): SearchLog["ids"] {
  const { user, conversation } = idsOf(meta);
  return { user: user !== null, conversation: conversation !== null };
}

// The change from the chat's last search, for the tool text: nothing when the chat has no last search.
function changeWords(change: Change | null): string {
  if (!change) return "";
  const { added, removed, changed } = change;
  const parts = [
    ...changed.map(({ from, to }) => `${from} → ${to}`),
    ...added.map((words) => `added ${words}`),
    ...removed.map((words) => `removed ${words}`),
  ];
  return parts.length === 0
    ? " Same criteria as the last search."
    : ` Changed since the last search: ${parts.join("; ")}.`;
}

type Coverage = { checked: number; listings: number; complete: boolean };

// Said wherever a result's prices are past their expiry: in the count line, and in the note under the panel's grid.
const staleNotice = (staleDays: number | null) =>
  staleDays === null ? "" : ` Prices from ${staleDays} days ago: live data is unavailable.`;

/**
 * The note under the Results Panel's grid, such as "From 1,000 of Austin's 9,612 listings.": the part of the count
 * line beyond the count, now that the count sits beside the title (roadmap #15).
 */
function coverageNote(city: CoveredCity, coverage: Coverage, staleDays: number | null): string {
  const from = coveredFrom(coverage, `${city.split(",")[0]}'s`);
  return `${from.charAt(0).toUpperCase()}${from.slice(1)}.${staleNotice(staleDays)}`;
}

// "from all 18 of the city's listings", or "from 1,000 of Austin's 9,612 listings" for a Sample: one wording for the
// model's count line and the panel's note, so the two never describe a search differently.
function coveredFrom({ checked, listings, complete }: Coverage, owner: string): string {
  return complete
    ? `from all ${count.format(checked)} of ${owner} listings`
    : `from ${count.format(checked)} of ${owner} ${count.format(listings)} listings`;
}

/** The line above the cards, which the model also gets, such as "37 matches in Austin, TX, from 1,000 of …". */
function countLine(
  city: string,
  place: string,
  { matches, similar }: { matches: number; similar: number },
  coverage: Coverage,
  staleDays: number | null,
): string {
  const checked = count.format(coverage.checked);
  const stale = staleNotice(staleDays);
  const fill = (where: string) =>
    similar === 0 ? "" : ` ${count.format(similar)} similar ${similar === 1 ? "home" : "homes"}${where}:`;
  // The stale notice comes first, so "N similar homes:" still introduces the cards. The checked Homes are the city's, so a line that counts them names the city even when ZIPs narrow the place.
  if (matches === 0 && coverage.complete) return `No homes meet all your criteria.${stale}${fill(` in ${place}`)}`;
  if (matches === 0)
    return `None of the ${checked} ${city} homes we checked meet all your criteria.${stale}${fill("")}`;
  if (matches < PLACES) {
    const meet = matches === 1 ? "meets" : "meet";
    return `${count.format(matches)} of the ${checked} ${city} homes we checked ${meet} all your criteria.${stale}${fill("")}`;
  }
  const found = `${count.format(matches)} matches in ${place}`;
  return `${found}, ${coveredFrom(coverage, "the city's")}.${stale}`;
}

export type ServerInputs = {
  /** Where search_homes gets each city's Snapshots. */
  provider: ListingsProvider;
  /** Reads the widget's complete HTML document, once per request, so a new build is served without a restart. */
  readWidgetHtml: () => Promise<string>;
  /** Receives one entry per search_homes or refine_search call. */
  log: (entry: SearchLog) => void;
  /** Map images for the cards, or null when maps are off. */
  maps: Maps | null;
  /** Each chat's latest Criteria and rejected searches, shared by every request the process serves. */
  memory: ChatMemory;
};

/** How a search_homes call ended. */
export type Outcome =
  "results" | "askedForCity" | "uncoveredCity" | "mismatch" | "notCached" | "unavailable" | "failed";

/**
 * What each search_homes or refine_search call logs, even when it fails: what happened, where the Homes came from, and counts. Never
 * the request text, so no search is ever tied to a person.
 */
export type SearchLog = {
  event: "search_homes" | "refine_search";
  outcome: Outcome;
  source: Source | null;
  /** The oldest served Snapshot's age, in whole days. */
  ageDays: number | null;
  /** RentCast requests the app sent in the cap's 31-day window. */
  requestsUsed: number | null;
  /** Homes the widget got: up to 50 for the Results Panel to page through. */
  homes: number;
  /** Every Match, shown or not. */
  matches: number;
  /** Similar Homes shown. */
  similar: number;
  /** Whether ChatGPT sent its anonymized user and conversation ids with the call: never their values. */
  ids: { user: boolean; conversation: boolean };
  /** The names of the request's _meta keys, never their values, so the ids' absence can be told from a renaming. */
  metaKeys: string[];
  skipped: number;
  skippedFields: string[];
  /**
   * The field whose stated numbers the Criteria disagree with (or status, when its price contradicts it), and the
   * mismatchReason ChatGPT gave, when either
   * applies: never the request or any number, so the query check's misses can be studied without exposing a search.
   */
  mismatch?: { field?: Mismatch["field"]; reason?: MismatchReason };
  /**
   * Whether the chat had searched before, within the memory's lifetime, when ChatGPT sent both ids: it shows the
   * conversation id stays the same within a chat and differs between chats. Nothing the memory holds is logged.
   */
  chatKnown?: boolean;
  /** Why a Snapshot couldn't be fetched or refreshed, such as "Austin, TX sale: RentCast answered 503." */
  errors?: string[];
  durationMs: number;
};

const isSnapshot = (found: Snapshot | NoSnapshot): found is Snapshot => !("missing" in found);

type Entry = Omit<SearchLog, "durationMs">;
type ResultParts = Omit<SearchResult, "query" | "uncheckedRequests" | "homes">;

// The parts of a result that ran no search: a city still to name, or one with no Snapshot.
const nothing = {
  chips: [],
  title: null,
  note: null,
  matches: 0,
  similar: 0,
  checked: 0,
  sample: false,
  staleDays: null,
  change: null,
  cheaperMax: {},
  headline: null,
  updatedDaysAgo: null,
} satisfies Partial<ResultParts>;

/** How a search's answer is sent, with the log entry filled to match. */
function replyFor(
  entry: Entry,
  { query, uncheckedRequests }: { query: string; uncheckedRequests: string[] },
  searched: Searched,
) {
  // Full Homes go only to the widget (_meta); the model gets the short references (structuredContent).
  return (outcome: Outcome, result: ResultParts, text = result.summary, homes: Home[] = []) => {
    Object.assign(entry, { outcome, homes: homes.length, matches: result.matches, similar: result.similar });
    const widget: WidgetHomes & Searched = { homes, ...searched };
    return {
      content: [{ type: "text" as const, text }],
      // The model sees the first PLACES, as it did before the panel held more for "Show more".
      structuredContent: { query, uncheckedRequests, ...result, homes: homes.slice(0, PLACES).map(toRef) },
      _meta: widget,
    };
  };
}

/** Builds the US House Search MCP server: the search_homes tool and its widget. */
export async function createServer({ provider, readWidgetHtml, log, maps, memory }: ServerInputs): Promise<McpServer> {
  const widgetHtml = await readWidgetHtml();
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

  // Every fingerprinted address gets the newest build: a chat may still hold the tool list from an older build.
  server.registerResource(
    "Home cards",
    new ResourceTemplate("ui://widget/home-cards-{fingerprint}.html", {
      list: async () => ({ resources: [{ uri: widgetUri, name: "Home cards", mimeType: RESOURCE_MIME_TYPE }] }),
    }),
    { mimeType: RESOURCE_MIME_TYPE },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: RESOURCE_MIME_TYPE, text: widgetHtml, _meta: { ui: { csp } } }],
    }),
  );

  // Runs one search tool call and logs it once, even when it fails: what happened, never the request.
  const logged = async <R>(
    event: SearchLog["event"],
    meta: Record<string, unknown> | undefined,
    chat: Chat | null,
    run: (entry: Entry) => Promise<R>,
  ): Promise<R> => {
    const started = performance.now();
    const entry: Entry = {
      event,
      outcome: "failed",
      source: null,
      ageDays: null,
      requestsUsed: null,
      homes: 0,
      matches: 0,
      similar: 0,
      ids: idsSent(meta),
      metaKeys: Object.keys(meta ?? {}).sort(),
      skipped: 0,
      skippedFields: [],
      ...(chat ? { chatKnown: chat.known } : {}),
    };
    try {
      return await run(entry);
    } finally {
      const requestsUsed = await provider.requestsUsed().catch(() => null);
      log({ ...entry, requestsUsed, durationMs: Math.round(performance.now() - started) });
    }
  };

  // One search once its Criteria are settled, for search_homes after its query check and for refine_search: the
  // change from the chat's last Criteria, matching over the city's Snapshot, the result, and the model's text.
  const answer = async (
    entry: Entry,
    { query, criteria, uncheckedRequests }: { query: string; criteria: Criteria; uncheckedRequests: string[] },
    chat: Chat | null,
    searched: Searched,
  ) => {
    const reply = replyFor(entry, { query, uncheckedRequests }, searched);
    const { city } = criteria;
    const change = chat?.last ? changeBetween(chat.last, criteria) : null;
    chat?.accept(criteria);
    // Only the Snapshot the Status needs, so a search for sale never spends a request on rentals.
    const found = await provider.snapshot(city, kindFor[criteria.status]);
    if (found.error) entry.errors = [found.error];
    if (!isSnapshot(found)) {
      const unavailable = found.missing === "unavailable";
      const summary = unavailable
        ? `${city} is unavailable right now: live data can't be fetched, so there are no Homes to show.`
        : `${city} isn't cached yet, so there are no Homes to show.`;
      // The Criteria still show as chips, so the Results Panel can be refined from there (spec #49).
      const chips = chipsFor(criteria, uncheckedRequests);
      const result = { city, criteria, summary, ...nothing, chips, title: titleFor(criteria), change };
      return reply(unavailable ? "unavailable" : "notCached", result, `${summary}${changeWords(change)}`);
    }

    const { listings, ageDays, source } = found;
    const parsed = homesFromRentCast({ forSale: [], forRent: [], [criteria.status]: listings });
    Object.assign(entry, { source, ageDays, skipped: parsed.skipped, skippedFields: parsed.skippedFields });
    // A refresh may have dropped Homes, so their saved maps go too. A failed cleanup only leaves files behind, so it
    // never fails the search.
    if (source === "live") {
      await maps?.prune().catch((error: unknown) => console.error("Map cleanup failed:", error));
    }
    const { matches, similar } = matchHomes(parsed.homes, criteria);
    // Similar Homes fill only the places Matches leave among the first PLACES, so they never follow 50 Matches.
    const sent = [...matches.slice(0, PANEL_HOMES), ...similar].map((home) => ({
      ...home,
      mapUrl: maps?.urlFor(home.id) ?? null,
    }));
    const staleDays = source === "stale" ? ageDays : null;
    const coverage = { checked: parsed.homes.length, listings: found.total, complete: found.complete };
    // Must-have ZIPs narrow the place, so the line names them where it says where the Homes are.
    const place = criteria.zips?.priority === "must" ? orList(criteria.zips.codes) : city;
    const counts = { matches: matches.length, similar: similar.length };
    const summary = countLine(city, place, counts, coverage, staleDays);
    const result = {
      city,
      criteria,
      chips: chipsFor(criteria, uncheckedRequests),
      title: titleFor(criteria),
      summary,
      note: coverageNote(city, coverage, staleDays),
      ...counts,
      checked: coverage.checked,
      sample: !coverage.complete,
      staleDays,
      change,
      // From the Homes the model sees, so "cheaper" reads the same price as before.
      cheaperMax: cheaperMax(sent.slice(0, PLACES)),
      headline: headlineFor(parsed.homes, criteria, matches),
      // Data a day old or more says so below the cards, unless the stale notice already gives its age.
      updatedDaysAgo: staleDays === null && ageDays >= 1 ? ageDays : null,
    };
    const chips = result.chips.filter(({ priority }) => priority !== "unchecked").map(({ label }) => label);
    const unchecked = uncheckedRequests.length > 0 ? ` Can't check: ${uncheckedRequests.join(", ")}.` : "";
    const headline = ` Headline: ${result.headline.fact}`;
    const text = [
      // The line's closing colon introduces the cards; here the Criteria follow as a new sentence.
      `${summary.replace(/:$/, ".")} Criteria: ${chips.join("; ")}.${unchecked}${changeWords(change)}${headline}`,
      replyRule(result.headline),
    ].join(" ");
    return reply("results", result, text, sent);
  };

  registerAppTool(
    server,
    "search_homes",
    {
      title: "Search homes",
      description: [
        "Find US homes matching what the person asks for. Turn their request into criteria and uncheckedRequests, and",
        "pass the criteria and uncheckedRequests every time, even when they only refine the last search: a refinement",
        "('drop the condos', 'make the townhouse a must') resends the last criteria with only that change. For",
        "'cheaper', resend the last criteria with price.max set to the last result's cheaperMax for its Status. Each",
        "result says what changed since the chat's last search: say it in your reply, such as 'max price $600k →",
        `$540k'. ${statusOrder}`,
        "Beds, baths and squareFeet are ranges, read as the person says them: a bare number is exact ('1 bed' is",
        "beds.min 1 and beds.max 1); 'at least', 'or more' or '3+' sets only min; 'up to' or 'at most' sets only max;",
        "'over 1,500 sq ft' is squareFeet.min 1500. propertyTypes lists the types the person accepts ('house' is",
        "singleFamily); include land only when they ask for land or a lot. zips are 5-digit ZIP codes.",
        "Translate vague or undefined words into criteria the app can filter on, by your own judgment: a neighborhood",
        "or area becomes the ZIP codes that cover it ('the Domain' in Austin is 78758 and 78759), and size words",
        "become ranges ('a big house' might be beds.min 3, baths.min 2 and squareFeet.min 2000). The cards' chips show",
        "what you chose, so say in your reply how you read such words.",
        "Zips, price, beds, baths, squareFeet and propertyTypes each take priority must when the person needs it or",
        "says it plainly, and priority nice when they would like it, however they phrase it ('ideally', 'I'd love',",
        "'bonus if', 'if possible'): a nice-to-have only ranks the matches. City and status are always must-haves.",
        "When one fact has both a need and a wish, pass the need with priority must and the wish as its ideally, in",
        "the same shape and within the need, for any of those criteria: '3+ beds, ideally 4' is beds { min: 3,",
        "priority: must, ideally: { min: 4, max: 4 } }; 'in 78758 or 78759, I'd love 78758' is zips { codes: ['78758',",
        "'78759'], priority: must, ideally: { codes: ['78758'] } }. A wish with no need, such as 'bonus if it's in the",
        "Domain', is that criterion with priority nice. Pass what no criterion can express as uncheckedRequests in the",
        "person's words ('charming', 'near good schools'), at most 5.",
        "When the tool says the criteria disagree with a number the person stated, correct them; if the difference is",
        "on purpose, resend them unchanged with mismatchReason: income ('I make $120k'), monthlyPayment ('$3,000 a",
        "month' for a home for sale), otherCost (a down payment), limitRemoved ('forget the $600k limit'), approximate",
        "or other.",
        "A mismatchReason explains a price; it never replaces one: with income, monthlyPayment, otherCost or",
        "approximate, pass the price you worked out, and with limitRemoved leave the price out.",
        "The person's own household needs ('a family with young kids', 'I work from home') may become nice-to-haves",
        "about the home itself, such as beds, baths or property type, and never must-haves. Never turn words about who",
        "lives nearby (other families, ages, religion, race, disability and the like) into criteria or",
        "uncheckedRequests: leave them out.",
        "Reply as each result's text says: at most three sentences; never list, tabulate, map or re-filter the Homes the",
        "cards show; never call a Similar Home a match; never describe who an area suits or call it safe.",
        `Only ${cityNames.join(" and ")} are covered so far: pass the one the person names as criteria.city, leave it`,
        "out when they name none, and tell them when they ask for another city that it isn't covered yet.",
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
        uncheckedRequests: uncheckedInput,
        mismatchReason: z
          .enum(mismatchReasons)
          .optional()
          .describe("Only when resending criteria the tool said disagree with a number the person stated, on purpose."),
      }),
    },
    (args, ctx) => {
      // On every answer, so a widget ChatGPT restarts with this answer later can tell it isn't new (ADR 0004).
      const searched: Searched = { searchedAt: Date.now() };
      // Opened for every answer, even one that only asks for a city, since any answer can hold the side panel: the
      // chat remembers its newest, which is_newest_search compares a widget's answer with.
      const chat = memory.chat(idsOf(ctx.mcpReq._meta));
      chat?.answered(searched.searchedAt);
      return logged("search_homes", ctx.mcpReq._meta, chat, async (entry) => {
        const { query } = args;
        const uncheckedRequests = [...new Set(args.uncheckedRequests ?? [])];
        // ChatGPT often leaves city out, or fills it with a state, so the request text is the fallback.
        const named = args.criteria.city || null;
        const city = (named && coveredCityIn(named)) ?? coveredCityIn(query);

        if (named && !city) {
          entry.outcome = "uncoveredCity";
          const text = `criteria.city "${named}" isn't covered: pass ${cityNames.join(" or ")}, or tell the person it isn't covered yet.`;
          return { content: [{ type: "text" as const, text }], isError: true, _meta: searched };
        }
        if (!city) {
          const summary = `Which city: ${cityNames.join(" or ")}? Other cities aren't covered yet.`;
          const reply = replyFor(entry, { query, uncheckedRequests }, searched);
          return reply("askedForCity", { city: null, criteria: null, summary, ...nothing });
        }
        const criteria = toCriteria(city, args.criteria);
        // An exact repeat of a query and Criteria this chat had rejected is accepted, with or without a reason, so
        // no search is rejected twice.
        const search = { query, criteria };
        const repeated = chat?.rejectedBefore(search) ?? false;
        // The query check: the Criteria must agree with the prices and bed counts the request states, unless ChatGPT
        // says why they differ on purpose. With a reason it still runs, only so the log can say which field differed.
        const mismatch = checkQuery(query, criteria);
        const reason = args.mismatchReason;
        if (mismatch || reason) {
          entry.mismatch = { ...(mismatch ? { field: mismatch.field } : {}), ...(reason ? { reason } : {}) };
        }
        // A reason explains a price ChatGPT worked out, or one the person dropped; it never stands in for the price.
        const disagrees = reason ? reasonDisagrees(reason, criteria) : null;
        if (reason && disagrees && !repeated) {
          chat?.reject(search);
          entry.outcome = "mismatch";
          entry.mismatch = { field: "price", reason };
          return { content: [{ type: "text" as const, text: disagrees }], isError: true, _meta: searched };
        }
        if (mismatch && !reason && !repeated) {
          chat?.reject(search);
          entry.outcome = "mismatch";
          const { field, message } = mismatch;
          // A Status that contradicts its price is only on purpose when the person said so (ADR 0005).
          const fix =
            field === "status"
              ? "Correct criteria.status, or, if the person's words say otherwise, resend the same criteria with mismatchReason other."
              : `Correct criteria.${field}, or resend the same criteria with a mismatchReason: ${orList([...mismatchReasons])}.`;
          const text = `${message} ${fix}`;
          return { content: [{ type: "text" as const, text }], isError: true, _meta: searched };
        }
        return answer(entry, { query, criteria, uncheckedRequests }, chat, searched);
      });
    },
  );

  // The Results Panel's chip edits (spec #49): the full Criteria the panel now shows, with no typed words, so it skips
  // the query check, which compares numbers in typed words. Only the widget calls it, never the model.
  registerAppTool(
    server,
    "refine_search",
    {
      title: "Refine the search",
      description:
        "Only for the US House Search widget: runs the Results Panel's edited Criteria as search_homes does.",
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
      _meta: { ui: { visibility: ["app"] } },
      inputSchema: z.object({ criteria: criteriaInput, uncheckedRequests: uncheckedInput }),
    },
    (args, ctx) => {
      // Not the chat's newest answer: the widget that holds the side panel renders it, and keeps the panel.
      const searched: Searched = { searchedAt: Date.now() };
      const chat = memory.chat(idsOf(ctx.mcpReq._meta));
      return logged("refine_search", ctx.mcpReq._meta, chat, async (entry) => {
        const city = coveredCityIn(args.criteria.city ?? "");
        if (!city) {
          entry.outcome = "uncoveredCity";
          const text = `criteria.city must be ${cityNames.join(" or ")}.`;
          return { content: [{ type: "text" as const, text }], isError: true, _meta: searched };
        }
        const uncheckedRequests = [...new Set(args.uncheckedRequests ?? [])];
        // A panel edit has no typed words: the widget keeps the search's own in its search bar.
        const search = { query: "", criteria: toCriteria(city, args.criteria), uncheckedRequests };
        return answer(entry, search, chat, searched);
      });
    },
  );

  // The widget asks this before it asks for the side panel, so that only the chat's newest answer takes it: ChatGPT
  // restarts an earlier search's widget on a reload or a scroll back and hands it its old answer (ADR 0004).
  registerAppTool(
    server,
    "is_newest_search",
    {
      title: "Is this the newest search",
      description: "Only for the US House Search widget: whether its search_homes answer is its chat's newest.",
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { visibility: ["app"] } },
      inputSchema: z.object({
        searchedAt: z.number().int().nonnegative().describe("The searchedAt in the search_homes answer's _meta."),
      }),
    },
    async ({ searchedAt }, ctx) => {
      const ids = idsOf(ctx.mcpReq._meta);
      const newestAnswer = memory.newestAnswer(ids);
      // Null only when ChatGPT sends no ids to name the chat. A named chat with no answer in memory had its answers
      // before a restart or 24 hours ago, since every answer is remembered before it is sent: so not the newest.
      const newest = !ids.user || !ids.conversation ? null : newestAnswer !== null && searchedAt >= newestAnswer;
      return { content: [{ type: "text" as const, text: JSON.stringify({ newest }) }], structuredContent: { newest } };
    },
  );

  return server;
}
