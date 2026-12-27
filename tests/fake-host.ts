import { act } from "@testing-library/react";
import type { RefinedSearch } from "../src/homes/criteria.ts";
import type { Dollars, Home, HomeId, IsoDateTime, SearchResult, SquareFeet } from "../src/homes/home.ts";
import { type MapView, type ResultsMap, resultsMaps } from "../src/maps/results-map.ts";
import type { DisplayMode, Host, ToolResult } from "../src/widget/host.ts";
import type { MapChannel } from "../src/widget/map-channel.ts";

/**
 * A stand-in for ChatGPT's side of the MCP Apps bridge, keeping the Host contract: it hands a late listener the
 * latest result or cancel. Like ChatGPT, it starts every widget inline, offers inline and fullscreen (the spike's
 * finding), grants fullscreen when asked, and keeps nothing for a widget it restarts (the #50 hand check). Our
 * server's is_newest_search answers `newest`, as its own tests pin down: true for the chat's newest answer, false for an
 * earlier one, null for a chat it can't name, with what the chat's memory holds of that search in `remembered`; `serverDown` is a call that fails. refine_search answers with `refined`,
 * as its server tests pin down, and the host records each model context update and chat message, refusing the update
 * when `contextFails` and the first `refusedMessages` chat messages, as the bridge does by throwing. `holdNewest` keeps
 * is_newest_search's answer until `answerNewest()`, `keepsInline` is ChatGPT answering a panel request by keeping
 * the widget in the chat, and `panelFails` a panel request that fails, as the bridge's timeout does. Each link the
 * widget asks ChatGPT to open is recorded, and `linkFails` refuses them, as the bridge does by throwing. open_home
 * answers with `details`, as its server tests pin down, and records each Home id it is asked for; zillow_listing answers
 * with `photosFor`, no photos by default, and records each id too. more_homes answers with `more`, the next Matches as
 * its server tests pin down, and records each call's arguments.
 */
export function fakeHost({
  offered = ["inline", "fullscreen"],
  newest = true,
  remembered = {},
  serverDown = false,
  refined = async () => ({ isError: true }),
  contextFails = false,
  refusedMessages = 0,
  holdNewest = false,
  keepsInline = false,
  panelFails = false,
  linkFails = false,
  details = async () => ({ isError: true }),
  photosFor = async () => ({ structuredContent: { photos: [], description: null } }),
  more = async () => ({ isError: true }),
}: {
  offered?: DisplayMode[];
  newest?: boolean | null;
  remembered?: { map?: ResultsMap | null; refinement?: RefinedSearch | null };
  serverDown?: boolean;
  refined?: (args: Record<string, unknown>) => Promise<ToolResult>;
  contextFails?: boolean;
  refusedMessages?: number;
  holdNewest?: boolean;
  keepsInline?: boolean;
  panelFails?: boolean;
  linkFails?: boolean;
  details?: (args: Record<string, unknown>) => Promise<ToolResult>;
  photosFor?: (args: Record<string, unknown>) => Promise<ToolResult>;
  more?: (args: Record<string, unknown>) => Promise<ToolResult>;
} = {}) {
  let mode: DisplayMode = "inline";
  let latest: ToolResult | null = null;
  let cancelled = false;
  const toolResults = new Set<(result: ToolResult) => void>();
  const cancels = new Set<() => void>();
  const modeChanges = new Set<() => void>();
  const requested: DisplayMode[] = [];
  const toolCalls: string[] = [];
  const refines: Record<string, unknown>[] = [];
  const contexts: string[] = [];
  const messages: string[] = [];
  const opened: string[] = [];
  const homeRequests: unknown[] = [];
  const photoRequests: unknown[] = [];
  const moreRequests: Record<string, unknown>[] = [];
  let refusals = 0;
  // While held, is_newest_search waits for answerNewest(), as a slow round trip through ChatGPT does.
  let releaseNewest = () => {};
  const newestHeld = holdNewest ? new Promise<void>((resolve) => (releaseNewest = resolve)) : Promise.resolve();
  const subscribe = <T>(all: Set<T>, listener: T) => {
    all.add(listener);
    return () => {
      all.delete(listener);
    };
  };
  const setMode = (next: DisplayMode) => {
    mode = next;
    for (const listener of modeChanges) listener();
  };
  const host: Host = {
    onToolResult: (listener) => {
      if (latest) listener(latest);
      return subscribe(toolResults, listener);
    },
    onToolCancelled: (listener) => {
      if (cancelled) listener();
      return subscribe(cancels, listener);
    },
    displayMode: () => ({ mode, offered }),
    onDisplayModeChange: (listener) => subscribe(modeChanges, listener),
    requestFullscreen: async () => {
      requested.push("fullscreen");
      if (panelFails) throw new Error("ChatGPT didn't answer the display mode request.");
      if (offered.includes("fullscreen") && !keepsInline) setMode("fullscreen");
    },
    callServerTool: async (name, args) => {
      toolCalls.push(name);
      if (serverDown) throw new Error("The server can't be reached.");
      if (name === "refine_search") {
        refines.push(args);
        return refined(args);
      }
      if (name === "open_home") {
        homeRequests.push(args.id);
        return details(args);
      }
      if (name === "more_homes") {
        moreRequests.push(args);
        return more(args);
      }
      if (name === "zillow_listing") {
        photoRequests.push(args.id);
        return photosFor(args);
      }
      if (name !== "is_newest_search") throw new Error(`No tool ${name}.`);
      await newestHeld;
      return { structuredContent: { newest, ...remembered } };
    },
    updateModelContext: async (text) => {
      if (contextFails) throw new Error("The host refused the context update.");
      contexts.push(text);
    },
    sendMessage: async (text) => {
      if (refusals < refusedMessages) {
        refusals += 1;
        throw new Error("ChatGPT refused the chat message.");
      }
      messages.push(text);
    },
    openLink: async (url) => {
      if (linkFails) throw new Error("ChatGPT refused to open the link.");
      opened.push(url);
    },
  };
  const deliver = (result: ToolResult) =>
    act(async () => {
      latest = result;
      for (const listener of toolResults) listener(result);
    });
  const cancel = () =>
    act(() => {
      cancelled = true;
      for (const listener of cancels) listener();
    });
  return {
    host,
    requested,
    toolCalls,
    refines,
    contexts,
    messages,
    opened,
    homeRequests,
    photoRequests,
    moreRequests,
    deliver,
    cancel,
    setMode: (next: DisplayMode) => act(() => setMode(next)),
    answerNewest: () => act(async () => releaseNewest()),
  };
}

/** A Match for sale at this address, or a Similar Home. */
export function home(id: string, similar = false): Home {
  return {
    id: id as HomeId,
    status: "forSale",
    propertyType: "singleFamily",
    listedDate: "2026-11-02T00:00:00.000Z" as IsoDateTime,
    price: { dollars: 579000 as Dollars, per: "total" },
    beds: 3,
    baths: 2,
    squareFeet: 1740 as SquareFeet,
    address: { line: id, city: "Austin", state: "TX", zip: "78723" },
    location: { lat: 30.30561, lng: -97.69873 },
    photoUrl: null,
    mapUrl: null,
    detailsUrl: `https://www.zillow.com/homes/${id.replaceAll(" ", "-")}-Austin-TX-78723_rb/`,
    matchReasons: [],
    similar,
  };
}

/** Stands in for the address our server issues for the street picture of an area. */
const pictureUrl = ({ lat, lng, zoom }: MapView) => `https://homes.example.dev/results-map?at=${lat},${lng},${zoom}`;

/**
 * search_homes's result as ChatGPT delivers it: the model's part in structuredContent, the full Homes and the time of
 * the search in _meta. A new result was made just now.
 */
export function searchResult(
  homes: Home[],
  summary = "2 matches in Austin, TX, from all 2 of the city's listings.",
  searchedAt = Date.now(),
): ToolResult {
  const structuredContent: Partial<SearchResult> = {
    query: "3 bed in Austin",
    title: "3 bed homes for sale in Austin, TX",
    summary,
    note: "From all 2 of Austin's listings.",
    matches: homes.filter(({ similar }) => !similar).length,
    similar: homes.filter(({ similar }) => similar).length,
    chips: [],
    homes: [],
    updatedDaysAgo: null,
  };
  return { structuredContent, _meta: { homes, searchedAt, mapPages: resultsMaps(homes, pictureUrl) } };
}

/** show_results_map's result as ChatGPT delivers it for a search: the grid's first page, or nothing to map. */
export function mapResult(homes: Home[], searchedAt = Date.now()): ToolResult {
  const map = resultsMaps(homes, pictureUrl)[0] ?? null;
  return { structuredContent: { pinned: map?.homes.length ?? 0 }, _meta: { map, searchedAt } };
}

/**
 * A stand-in for the browser channel between widgets: like BroadcastChannel, it hands each message to every widget that
 * joined but its sender. `post` sends anything, as another page on the same origin could.
 */
export function fakeChannel() {
  const joined: Set<(message: unknown) => void>[] = [];
  const sent: unknown[] = [];
  const post = (message: unknown, sender?: Set<(message: unknown) => void>) => {
    sent.push(message);
    for (const listeners of joined) if (listeners !== sender) for (const listener of listeners) listener(message);
  };
  const join = (): MapChannel => {
    const listeners = new Set<(message: unknown) => void>();
    joined.push(listeners);
    return {
      // Copied as the browser's structured clone does, so nothing is shared by reference.
      send: (message) => post(structuredClone(message), listeners),
      listen: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
  };
  return { join, post, sent };
}
