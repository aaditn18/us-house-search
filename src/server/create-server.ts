import { createHash } from "node:crypto";
import { RESOURCE_MIME_TYPE, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { CachedListings } from "../homes/cached-homes.ts";
import { cheaperMax } from "../homes/cheaper-max.ts";
import type { City } from "../homes/cities.ts";
import {
  type Change,
  type Criteria,
  type CriterionId,
  capitalized,
  changeBetween,
  changeParts,
  chipsFor,
  commuteId,
  type NotChecked,
  notCheckedIn,
  orList,
  type RefinedSearch,
  titleFor,
  withoutCriterion,
} from "../homes/criteria.ts";
import { criteriaInput, statusOrder, toCriteria, uncheckedInput } from "../homes/criteria-input.ts";
import { HANDOFF_ORIGIN } from "../homes/handoff.ts";
import { type Headline, headlineFor } from "../homes/headline.ts";
import type {
  Home,
  HomeRef,
  OpenHome,
  Searched,
  SearchResult,
  Status,
  WidgetHomes,
  WidgetMap,
  ZillowListing,
} from "../homes/home.ts";
import { matchHomes, PANEL_HOMES, PLACES } from "../homes/match-homes.ts";
import {
  checkQuery,
  type Mismatch,
  type MismatchReason,
  mismatchReasons,
  reasonDisagrees,
} from "../homes/query-check.ts";
import { homesFromRentCast } from "../homes/rentcast-listing.ts";
import type { ListingKind, ListingsProvider, NoSnapshot, Snapshot, Source } from "../homes/rentcast-snapshots.ts";
import type { Maps } from "../maps/geoapify-maps.ts";
import { type ResultsMap, resultsMaps } from "../maps/results-map.ts";
import type { ListingPhotos, PhotoLookup } from "../photos/serpapi-photos.ts";
import type { CityLookup } from "../places/city-lookup.ts";
import type { CommuteTimes } from "../places/commutes.ts";
import type { EverydayPlaces } from "../places/everyday-places.ts";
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
  " change. Never list, tabulate or re-filter the Homes the cards show, or draw a map of your own; never call a Similar" +
  " Home a match; use a Home's reference only when the person asks about that Home; never describe who an area suits or call it safe.";

const kindFor: Record<Status, ListingKind> = { forSale: "sale", forRent: "rental" };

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
  const parts = changeParts(change);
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
function coverageNote(city: City, coverage: Coverage, staleDays: number | null): string {
  const from = coveredFrom(coverage, `${city.split(",")[0]}'s`);
  return `${from.charAt(0).toUpperCase()}${from.slice(1)}.${staleNotice(staleDays)}`;
}

// Both providers' data is free to use with a credit (OpenRouteService's terms, and OpenStreetMap's licence).
function placeCredits({ nearby, commutes }: Criteria): string {
  const used = [nearby ? "road distances" : "", commutes ? "travel times" : ""].filter(Boolean).join(" and ");
  return used === ""
    ? ""
    : ` ${capitalized(used)}: openrouteservice.org by HeiGIT. Places and roads: © OpenStreetMap contributors.`;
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
  /** Reads one widget's complete HTML document, once per request, so a new build is served without a restart. */
  readWidgetHtml: (widget: WidgetName) => Promise<string>;
  /** Receives one entry per search_homes, show_results_map, refine_search, more_homes, open_home or zillow_listing call. */
  log: (entry: SearchLog | ShowMapLog | OpenHomeLog | ZillowListingLog) => void;
  /** Map images for the cards, or null when maps are off. */
  maps: Maps | null;
  /** Each chat's latest Criteria and rejected searches, shared by every request the process serves. */
  memory: ChatMemory;
  /** Every cached Home and its facts, read with live fetching off, which open_home looks a Home up in. */
  cached: () => Promise<CachedListings>;
  /** Listing photos for the Quick Look, or null when they are off (ADR 0006). */
  photos: ListingPhotos | null;
  /** How far each Home is from the closest Everyday Places, worked out in the background. */
  places: EverydayPlaces;
  /** The drive from each Home to the Commute Locations a person named, kept in memory only (ADR 0007). */
  commutes: CommuteTimes;
  /** Finds a search's city, its spelling and its area, before any of its Listings are fetched. */
  cities: CityLookup;
};

/** The widgets the server serves: the Home Cards of a search, and its Results Map. */
export type WidgetName = "home-cards" | "results-map";

/**
 * What each show_results_map call logs: whether there was a map to show, and how long it took. Never the search, its
 * Homes or the chat's ids.
 */
export type ShowMapLog = { event: "show_results_map"; outcome: "map" | "nothing"; durationMs: number };

/**
 * What each open_home call logs: how it ended and how long it took. Never the Home's id or address, the chat's ids or
 * the search, so no Home is ever tied to a person.
 */
export type OpenHomeLog = { event: "open_home"; outcome: "details" | "unknownHome" | "failed"; durationMs: number };

/**
 * What each zillow_listing call logs: how the lookup ended, and why when no photos came, how many came, and the SerpApi
 * requests used. Never the Home's id or address, the photos' addresses, the chat's ids or the search.
 */
export type ZillowListingLog = {
  event: "zillow_listing";
  /**
   * How the lookup ended for the photos alone; whether a description came is the description field. off: photos are
   * off, so nothing was looked up; noPhotos: they are on and none came, for the reason given.
   */
  outcome: "photosFromCache" | "photosFetched" | "noPhotos" | "off" | "unknownHome" | "failed";
  noPhotos?: Extract<PhotoLookup, { noPhotos: unknown }>["noPhotos"] | "none";
  /** How many listing photos the answer holds. */
  photos: number;
  /** Whether the answer holds Zillow's description, which the Quick Look then shows. */
  description: boolean;
  /** SerpApi requests the app sent in the cap's 31-day window, or null when photos are off. */
  requestsUsed: number | null;
  durationMs: number;
};

/** How a search_homes call ended. */
// What ChatGPT is told to do when a search has no city.
const MISSING_CITY =
  "pass the US city the person named, with its two-letter state, as 'City, ST', or ask them which city and state they mean.";

export type Outcome =
  | "results"
  | "askedForCity"
  | "cityNotFound"
  | "noListings"
  | "mismatch"
  | "resultsChanged"
  | "notCached"
  | "unavailable"
  | "failed";

/**
 * What each search_homes or refine_search call logs, even when it fails: what happened, where the Homes came from, and counts. Never
 * the request text, so no search is ever tied to a person.
 */
export type SearchLog = {
  event: "search_homes" | "refine_search" | "more_homes";
  outcome: Outcome;
  source: Source | null;
  /** The oldest served Snapshot's age, in whole days. */
  ageDays: number | null;
  /** RentCast requests the app sent in the counter's 31-day window. */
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

const noHomes: WidgetHomes = { homes: [] };

/** How a search's answer is sent, with the log entry filled to match. */
function replyFor(
  entry: Entry,
  { query, uncheckedRequests }: { query: string; uncheckedRequests: string[] },
  searched: Searched,
) {
  // Full Homes go only to the widget (_meta); the model gets the short references (structuredContent).
  return (
    outcome: Outcome,
    result: ResultParts,
    text = result.summary,
    { homes, addresses, mapPages }: WidgetHomes = noHomes,
  ) => {
    Object.assign(entry, { outcome, homes: homes.length, matches: result.matches, similar: result.similar });
    const widget: WidgetHomes & Searched = {
      homes,
      ...(addresses ? { addresses } : {}),
      ...(mapPages ? { mapPages } : {}),
      ...searched,
    };
    return {
      content: [{ type: "text" as const, text }],
      // The model sees the first PLACES, as it did before the panel held more for "Show more".
      structuredContent: { query, uncheckedRequests, ...result, homes: homes.slice(0, PLACES).map(toRef) },
      _meta: widget,
    };
  };
}

/** Builds the US House Search MCP server: search_homes, show_results_map, their widgets and the tools those call. */
export async function createServer({
  provider,
  readWidgetHtml,
  log,
  maps,
  memory,
  cached,
  photos,
  places,
  commutes,
  cities,
}: ServerInputs): Promise<McpServer> {
  const server = new McpServer({ name: "us-house-search", version: "0.0.0" });
  // The widget's script is inlined, so it loads images only from our origin, for the maps, and from Zillow's image
  // servers when listing photos are on, which are shown from there and never copied (ADR 0006).
  const csp = { resourceDomains: [maps?.origin, photos?.origin].filter((origin) => origin !== undefined) };
  // ChatGPT reads redirect_domains only from its own CSP form, so it repeats the standard one: a Handoff to the
  // Handoff Target then opens with no "Check this link is safe" dialog (spike #69).
  const meta = {
    ui: { csp },
    "openai/widgetCSP": {
      resource_domains: csp.resourceDomains,
      connect_domains: [],
      redirect_domains: [HANDOFF_ORIGIN],
    },
  };
  // ChatGPT caches a widget by its address, so the address carries a fingerprint of everything the resource serves:
  // a new build or a new CSP gets a new address, and ChatGPT fetches it instead of showing the old one.
  const registerWidget = async (name: WidgetName, title: string): Promise<string> => {
    const html = await readWidgetHtml(name);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([html, meta]))
      .digest("hex")
      .slice(0, 12);
    const newest = `ui://widget/${name}-${fingerprint}.html`;
    // Every fingerprinted address gets the newest build: a chat may still hold the tool list from an older build.
    server.registerResource(
      title,
      new ResourceTemplate(`ui://widget/${name}-{fingerprint}.html`, {
        list: async () => ({ resources: [{ uri: newest, name: title, mimeType: RESOURCE_MIME_TYPE }] }),
      }),
      { mimeType: RESOURCE_MIME_TYPE },
      async (uri) => ({ contents: [{ uri: uri.href, mimeType: RESOURCE_MIME_TYPE, text: html, _meta: meta }] }),
    );
    return newest;
  };
  const cardsUri = await registerWidget("home-cards", "Home cards");
  const mapUri = await registerWidget("results-map", "Results map");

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
    { query, criteria: asked, uncheckedRequests }: RefinedSearch & { query: string },
    chat: Chat | null,
    searched: Searched,
    /** The search_homes answer the panel refined, by its time; null when this call is a search_homes one. */
    refines: number | null = null,
    /** The last Match the panel holds, by its id, when it loads the next ones from the cache; null for a new answer. */
    after: Home["id"] | null = null,
  ) => {
    const reply = replyFor(entry, { query, uncheckedRequests }, searched);
    // What the chat remembers of this answer: its map, and, for a panel's Refinement, the Criteria a reload runs again.
    const remember = (criteria: Criteria, map: ResultsMap | null) =>
      chat?.shows(refines ?? searched.searchedAt, {
        map,
        refinement: refines === null ? null : { criteria, uncheckedRequests },
      });
    // The city first, so a misspelled one costs no RentCast request, and a found one is searched under its own spelling.
    const located = await cities.find(asked.city);
    if ("notFound" in located) {
      remember(asked, null);
      const summary = `No US city called ${located.notFound}. Check the spelling.`;
      const result = { city: located.notFound, criteria: asked, summary, ...nothing, title: titleFor(asked) };
      return reply("cityNotFound", { ...result, chips: chipsFor(asked, uncheckedRequests) });
    }
    const criteria = { ...asked, city: located.city };
    // A city that couldn't be looked up has no area to find its places or addresses in, so neither can be checked.
    const { area } = located;
    const { city } = criteria;
    const change = chat?.last ? changeBetween(chat.last, criteria) : null;
    chat?.accept(criteria);
    // Only the Snapshot the Status needs, so a search for sale never spends a request on rentals.
    const found = await provider.snapshot(city, kindFor[criteria.status], { cachedOnly: after !== null });
    if (found.error) entry.errors = [found.error];
    if (!isSnapshot(found)) {
      remember(criteria, null);
      const unavailable = found.missing === "unavailable";
      const summary = unavailable
        ? `${city} listings can't be loaded right now, so there are no homes to show.`
        : `${city} listings aren't available yet, so there are no homes to show.`;
      // The Criteria still show as chips, so the Results Panel can be refined from there (spec #49).
      const chips = chipsFor(criteria, uncheckedRequests);
      const result = { city, criteria, summary, ...nothing, chips, title: titleFor(criteria), change };
      return reply(unavailable ? "unavailable" : "notCached", result, `${summary}${changeWords(change)}`);
    }

    const { listings, ageDays, source } = found;
    const parsed = homesFromRentCast({ forSale: [], forRent: [], [criteria.status]: listings });
    Object.assign(entry, { source, ageDays, skipped: parsed.skipped, skippedFields: parsed.skippedFields });
    // A real city RentCast has nothing listed in: "none match" would send the person loosening Criteria for nothing.
    if (parsed.homes.length === 0 && parsed.skipped === 0) {
      remember(criteria, null);
      const summary = `RentCast lists no homes ${criteria.status === "forSale" ? "for sale" : "for rent"} in ${city}.`;
      const chips = chipsFor(criteria, uncheckedRequests);
      const result = { city, criteria, summary, ...nothing, chips, title: titleFor(criteria), change };
      return reply("noListings", result, `${summary}${changeWords(change)}`);
    }
    // A refresh may have dropped Homes, so their saved maps go too. A failed cleanup only leaves files behind, so it
    // never fails the search.
    if (source === "live") {
      await maps?.prune().catch((error: unknown) => console.error("Map cleanup failed:", error));
      // Its new Homes are measured now, so a later search near a place needn't wait for them.
      if (area) void places.prepare(area, parsed.homes);
    }
    // The step before matching: the Homes gain their miles, and a Criterion no Home can be checked against sits this
    // search out, though it stays in the search's Criteria.
    const kinds = criteria.nearby?.map(({ kind }) => kind) ?? [];
    const near: { homes: Home[]; cantCheck: NotChecked } =
      kinds.length > 0 && area
        ? await places.closest(area, parsed.homes, kinds)
        : {
            homes: parsed.homes,
            cantCheck: Object.fromEntries(kinds.map((kind) => [`nearby:${kind}`, "unavailable"])),
          };
    const timed =
      criteria.commutes && area
        ? await commutes.drives(area, near.homes, criteria.commutes)
        : criteria.commutes
          ? {
              homes: near.homes,
              cantCheck: Object.fromEntries(criteria.commutes.map(({ name }) => [commuteId(name), "unavailable"])),
              addresses: {},
            }
          : null;
    const homes = timed?.homes ?? near.homes;
    const cantCheck: NotChecked = { ...near.cantCheck, ...timed?.cantCheck };
    const applied = (Object.keys(cantCheck) as Exclude<CriterionId, "city" | "status">[]).reduce(
      withoutCriterion,
      criteria,
    );
    const { matches, similar } = matchHomes(homes, applied);
    // Similar Homes fill only the places Matches leave among the first PLACES, so they never follow 50 Matches. The
    // panel loads the Matches after those PANEL_HOMES at a time.
    const from = after === null ? 0 : matches.findIndex(({ id }) => id === after) + 1;
    // The panel's last Home is no longer a Match, as when a place it couldn't check yet has since loaded: counting on
    // from elsewhere would repeat or skip Homes.
    if (from === 0 && after !== null) {
      entry.outcome = "resultsChanged";
      const text = "The results changed since this search, so no more can be loaded: search again.";
      return { content: [{ type: "text" as const, text }], isError: true, _meta: searched };
    }
    const sent = (
      after === null ? [...matches.slice(0, PANEL_HOMES), ...similar] : matches.slice(from, from + PANEL_HOMES)
    ).map((home) => ({ ...home, mapUrl: maps?.urlFor(home) ?? null }));
    const mapPages = resultsMaps(sent, (view) => maps?.pictureUrlFor(view) ?? null, {
      before: from,
      total: matches.length + similar.length,
    });
    // Loaded while ChatGPT gets round to calling the map tool, since a new picture took 5 s (spec #89's spike). A chat
    // without ids gets no map, so it costs no picture.
    if (chat && maps && mapPages[0]) void maps.loadAhead(mapPages[0].view);
    remember(criteria, mapPages[0] ?? null);
    const staleDays = source === "stale" ? ageDays : null;
    const coverage = { checked: parsed.homes.length, listings: found.total, complete: found.complete };
    // Must-have ZIPs narrow the place, so the line names them where it says where the Homes are.
    const place = criteria.zips?.priority === "must" ? orList(criteria.zips.codes) : city;
    const counts = { matches: matches.length, similar: similar.length };
    const summary = countLine(city, place, counts, coverage, staleDays);
    const result = {
      city,
      criteria,
      chips: chipsFor(criteria, uncheckedRequests, cantCheck),
      title: titleFor(criteria),
      summary,
      note: `${coverageNote(city, coverage, staleDays)}${placeCredits(applied)}`,
      ...counts,
      checked: coverage.checked,
      sample: !coverage.complete,
      staleDays,
      change,
      // From the Homes the model sees, so "cheaper" reads the same price as before.
      cheaperMax: cheaperMax(sent.slice(0, PLACES)),
      headline: headlineFor(homes, applied, matches),
      // Data a day old or more says so below the cards, unless the stale notice already gives its age.
      updatedDaysAgo: staleDays === null && ageDays >= 1 ? ageDays : null,
    };
    const chips = result.chips.filter(({ priority }) => priority !== "unchecked").map(({ label }) => label);
    const unchecked = uncheckedRequests.length > 0 ? ` Can't check: ${uncheckedRequests.join(", ")}.` : "";
    const notChecked = notCheckedIn(criteria, cantCheck);
    const whys = Object.values(cantCheck);
    const later = [
      notChecked.length > 0 ? ` Couldn't check this time: ${notChecked.join("; ")}.` : "",
      whys.some((why) => why !== "addressNotFound") ? " Keep it in the criteria: the next search tries again." : "",
      whys.includes("addressNotFound") ? " Ask the person for the full street address of any not found." : "",
    ].join("");
    const headline = ` Headline: ${result.headline.fact}`;
    const text = [
      // The line's closing colon introduces the cards; here the Criteria follow as a new sentence.
      `${summary.replace(/:$/, ".")} Criteria: ${chips.join("; ")}.${unchecked}${later}${changeWords(change)}${headline}`,
      // The map tool finds the search by the chat's ids, so without them there is nothing to call it for.
      ...(chat && sent.length > 0 ? ["Now call show_results_map, before you reply."] : []),
      replyRule(result.headline),
    ].join(" ");
    return reply("results", result, text, {
      homes: sent,
      mapPages,
      ...(timed ? { addresses: timed.addresses } : {}),
    });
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
        "Translate vague or undefined words into criteria the app can filter on, by your own judgment: a neighborhood,",
        "street or area the person names becomes the ZIP codes that cover it, in whichever city they search, and size words",
        "become ranges ('a big house' might be beds.min 3, baths.min 2 and squareFeet.min 2000). The cards' chips show",
        "what you chose, so say in your reply how you read such words.",
        "nearby is for a gym, grocery store, school or laundry close to home, in miles by road to the closest one: 'near'",
        "is maxMiles 1 and 'walking distance' is maxMiles 0.5, unless the person gives a distance. Parks and any other",
        "kind of place are uncheckedRequests, and so is how good a school is.",
        "commutes is for the drive to places in the person's life, at most 5, each with its own name, address and",
        "maxMinutes: '25 min to my office at 100 Main St' is { name: 'office', address: '100 Main St',",
        "maxMinutes: 25 }. Fill it only with an address or landmark the person gave (a landmark is its own address):",
        "when they gave none, pass their words ('25 min to my office') as an uncheckedRequest, and then ask for the address.",
        "With no time given ('close to my office at …') it is 30 minutes. Only driving is covered. Walking, cycling, transit",
        "and 'within 2 miles of' an address are uncheckedRequests.",
        "Zips, price, beds, baths, squareFeet, propertyTypes and each nearby or commutes entry take priority must when the person needs it or",
        "says it plainly, and priority nice when they would like it, however they phrase it ('ideally', 'I'd love',",
        "'bonus if', 'if possible'): a nice-to-have only ranks the matches. City and status are always must-haves.",
        "When you talk to the person, call a must-have required and a nice-to-have preferred, as the panel does.",
        "When one fact has both a need and a wish, pass the need with priority must and the wish as its ideally, in",
        "the same shape and within the need, for any of those criteria but nearby and commutes: '3+ beds, ideally 4' is beds { min: 3,",
        "priority: must, ideally: { min: 4, max: 4 } }; 'in 12345 or 12346, I'd love 12345' is zips { codes: ['12345',",
        "'12346'], priority: must, ideally: { codes: ['12345'] } }. A wish with no need, such as 'bonus if it's",
        "downtown', is that criterion with priority nice. Pass what no criterion can express as uncheckedRequests in the",
        "person's words ('charming', 'near good schools'), at most 5.",
        "When the tool says the criteria disagree with a number the person stated, correct them; if the difference is",
        "on purpose, resend them unchanged with mismatchReason: income ('I make $120k'), monthlyPayment ('$3,000 a",
        "month' for a home for sale), otherCost (a down payment), limitRemoved ('forget the $600k limit'), approximate",
        "or other.",
        "A mismatchReason explains a price; it never replaces one: with income, monthlyPayment, otherCost or",
        "approximate, pass the price you worked out, and with limitRemoved leave the price out.",
        "The person's own household needs ('a family with young kids', 'I work from home') may become nice-to-haves",
        "about the home itself, such as beds, baths or property type, or about being near a school, and never must-haves:",
        "'kid-friendly' might be a school within 1 mile and 3+ beds, both nice. Never turn words about who",
        "lives nearby (other families, ages, religion, race, disability and the like) into criteria or",
        "uncheckedRequests: leave them out.",
        "When a result has Homes, call show_results_map next, before you reply, unless its text doesn't ask for it.",
        "Reply as each result's text says: at most three sentences; never list, tabulate or re-filter the Homes the",
        "cards show, or draw a map of your own; never call a Similar Home a match; never describe who an area suits or call it safe.",
        "Any US city works: pass the one the person names as criteria.city, as 'City, ST' with its two-letter state.",
        "Fill the state in when their words make it plain, ask them when a city's name is shared by several states, and",
        "leave city out when they name none.",
      ].join(" "),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
      _meta: { ui: { resourceUri: cardsUri } },
      inputSchema: z.object({
        query: z
          .string()
          .min(1, "query must be 1 to 500 characters")
          .max(500, "query must be 1 to 500 characters")
          .describe("The person's latest message, word for word, such as '3 bed under $600k'."),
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
        const { uncheckedRequests } = args;
        // The schema has already checked a city given: one with no state never gets here.
        const { city } = args.criteria;
        // ChatGPT left the city out: it fills it in from the person's words, or asks them, as the schema says of a
        // city with no state. The query is never searched for a city, since any word may be one.
        if (!city) {
          entry.outcome = "askedForCity";
          const text = `criteria.city is missing: ${MISSING_CITY}`;
          return { content: [{ type: "text" as const, text }], isError: true, _meta: searched };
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

  // The Results Map (spec #89): a second tool because ChatGPT shows one widget per tool call. It takes no arguments, so
  // code alone picks the Homes it pins.
  registerAppTool(
    server,
    "show_results_map",
    {
      title: "Show the results on a map",
      description: [
        "Shows one map in the chat that pins the first Homes of the chat's newest search_homes result. Call it right",
        "after every search_homes call that found Homes, before you reply. Never call it when a search found no Homes.",
      ].join(" "),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: mapUri } },
      inputSchema: z.object({}),
    },
    async (_, ctx) => {
      const started = performance.now();
      const newest = memory.newestAnswer(idsOf(ctx.mcpReq._meta));
      const map = newest?.map ?? null;
      const text = map
        ? "The map is on screen above your reply, pinning the Homes the panel shows first. Now reply as the search" +
          " result's text says: draw no map of your own, and don't list the Homes."
        : "There are no Homes to map. Don't call this again until a search finds Homes, and draw no map of your own.";
      const widget: WidgetMap = { map, ...(newest ? { searchedAt: newest.searchedAt } : {}) };
      const outcome = map ? "map" : "nothing";
      log({ event: "show_results_map", outcome, durationMs: Math.round(performance.now() - started) });
      return {
        content: [{ type: "text" as const, text }],
        structuredContent: { pinned: map?.homes.length ?? 0 },
        _meta: widget,
      };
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
      inputSchema: z.object({
        criteria: criteriaInput,
        uncheckedRequests: uncheckedInput,
        // Optional, since a widget from before the Results Map doesn't send it.
        searchedAt: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("The searchedAt in the _meta of the search_homes answer being refined."),
      }),
    },
    (args, ctx) => {
      // Not the chat's newest answer: the widget that holds the side panel renders it, and keeps the panel.
      const searched: Searched = { searchedAt: Date.now() };
      const chat = memory.chat(idsOf(ctx.mcpReq._meta));
      return logged("refine_search", ctx.mcpReq._meta, chat, async (entry) => {
        const { city } = args.criteria;
        if (!city) {
          entry.outcome = "askedForCity";
          const text = `criteria.city is missing: ${MISSING_CITY}`;
          return { content: [{ type: "text" as const, text }], isError: true, _meta: searched };
        }
        const { uncheckedRequests } = args;
        // A panel edit has no typed words: the widget keeps the search's own in its search bar.
        const search = { query: "", criteria: toCriteria(city, args.criteria), uncheckedRequests };
        return answer(entry, search, chat, searched, args.searchedAt ?? 0);
      });
    },
  );

  // The Results Panel's next Matches, once Show more has shown every one it holds. They come from the Snapshots the
  // search already fetched, and nothing the chat remembers changes, so the map tool keeps the search's own map.
  registerAppTool(
    server,
    "more_homes",
    {
      title: "More homes",
      description: `Only for the US House Search widget: the next ${PANEL_HOMES} Matches of the Results Panel's Criteria.`,
      // From the cache alone, though the city is still looked up as any search's is.
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
      _meta: { ui: { visibility: ["app"] } },
      inputSchema: z.object({
        criteria: criteriaInput,
        uncheckedRequests: uncheckedInput,
        after: z.string().min(1).max(200).describe("The id of the last of the search's Matches the panel holds."),
      }),
    },
    (args, ctx) => {
      const searched: Searched = { searchedAt: Date.now() };
      return logged("more_homes", ctx.mcpReq._meta, null, async (entry) => {
        const { city } = args.criteria;
        if (!city) {
          entry.outcome = "askedForCity";
          const text = `criteria.city is missing: ${MISSING_CITY}`;
          return { content: [{ type: "text" as const, text }], isError: true, _meta: searched };
        }
        const search = {
          query: "",
          criteria: toCriteria(city, args.criteria),
          uncheckedRequests: args.uncheckedRequests,
        };
        return answer(entry, search, null, searched, null, args.after as Home["id"]);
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
      description:
        "Only for the US House Search widgets: whether a search_homes answer is its chat's newest, and what the panel last showed of it.",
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
      const newest =
        !ids.user || !ids.conversation ? null : newestAnswer !== null && searchedAt >= newestAnswer.searchedAt;
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ newest }) }],
        // What the panel last showed, so a widget ChatGPT restarts with its original answer catches up.
        structuredContent: newest
          ? { newest, map: newestAnswer?.map ?? null, refinement: newestAnswer?.refinement ?? null }
          : { newest },
      };
    },
  );

  // The Quick Look's facts and map for one Home (spec #68): from the cached Snapshots only, so it never sends a RentCast
  // request, and only for a cached Home, so nobody can look up other addresses through it.
  const homeId = z.object({
    id: z.string().min(1).max(300).describe("The id of a Home in a search_homes answer's _meta.homes."),
  });
  const unknownHome = {
    content: [{ type: "text" as const, text: "No cached Home has this id: open only a Home from a search result." }],
    isError: true,
  };
  registerAppTool(
    server,
    "open_home",
    {
      title: "Open one home",
      description: "Only for the US House Search widget: one cached Home's facts and map for the Quick Look.",
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { visibility: ["app"] } },
      inputSchema: homeId,
    },
    async ({ id }) => {
      const started = performance.now();
      let outcome: OpenHomeLog["outcome"] = "failed";
      try {
        const found = (await cached()).get(id as Home["id"]);
        if (!found) {
          outcome = "unknownHome";
          return unknownHome;
        }
        outcome = "details";
        const answer: OpenHome = { facts: found.facts, mapUrl: maps?.urlFor(found.home, "quickLook") ?? null };
        return { content: [{ type: "text" as const, text: JSON.stringify(answer) }], structuredContent: answer };
      } finally {
        log({ event: "open_home", outcome, durationMs: Math.round(performance.now() - started) });
      }
    },
  );

  // One cached Home's listing photos and Zillow description, from one SerpApi lookup (ADR 0006): a call of its own so
  // open_home's facts never wait for SerpApi. The widget asks only once a Home has stayed open, so stepping past one
  // spends no request (spec #68, Plan Changes).
  registerAppTool(
    server,
    "zillow_listing",
    {
      title: "One home's Zillow listing",
      description:
        "Only for the US House Search widget: one cached Home's listing photos and Zillow description for the Quick Look.",
      // It reaches SerpApi only when listing photos are on.
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: photos !== null },
      _meta: { ui: { visibility: ["app"] } },
      inputSchema: homeId,
    },
    async ({ id }) => {
      const started = performance.now();
      const entry: Omit<ZillowListingLog, "durationMs"> = {
        event: "zillow_listing",
        outcome: "failed",
        photos: 0,
        description: false,
        requestsUsed: null,
      };
      try {
        const found = (await cached()).get(id as Home["id"]);
        if (!found) {
          entry.outcome = "unknownHome";
          return unknownHome;
        }
        // Only a cached Home is looked up, so nobody can spend the photo quota on other addresses.
        const looked = photos ? await photos.lookUp(found.home.address) : null;
        const listing = looked && "photos" in looked ? looked : null;
        const shown = listing?.photos ?? [];
        Object.assign(entry, photoOutcome(looked), { photos: shown.length });
        const answer: ZillowListing = { photos: shown, description: listing?.description ?? null };
        entry.description = answer.description !== null;
        return { content: [{ type: "text" as const, text: JSON.stringify(answer) }], structuredContent: answer };
      } finally {
        if (photos) entry.requestsUsed = await photos.requestsUsed().catch(() => null);
        log({ ...entry, durationMs: Math.round(performance.now() - started) });
      }
    },
  );

  return server;
}

// How a lookup ended, in zillow_listing's log words: no lookup when photos are off.
function photoOutcome(looked: PhotoLookup | null): Pick<ZillowListingLog, "outcome" | "noPhotos"> {
  if (!looked) return { outcome: "off" };
  if ("noPhotos" in looked) return { outcome: "noPhotos", noPhotos: looked.noPhotos };
  if (looked.photos.length === 0) return { outcome: "noPhotos", noPhotos: "none" };
  return { outcome: looked.source === "cache" ? "photosFromCache" : "photosFetched" };
}
