import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { changeParts, type RefinedSearch, uncheckedLabel } from "../homes/criteria.ts";
import { handoffUrl } from "../homes/handoff.ts";
import type { Home, OpenHome, Searched, SearchResult, WidgetHomes, ZillowListing } from "../homes/home.ts";
import { fullAddress } from "./card-parts.tsx";
import { HomeCards, type OpenedHome, type PanelRefinement, ResultsPanel } from "./home-cards.tsx";
import type { DisplayMode, Host, ToolResult } from "./host.ts";
import { type MapChannel, type MapMessage, messageIn, noChannel } from "./map-channel.ts";

// How old an answer may be and still take the side panel, only when our server can't name the chat (ChatGPT sent no
// ids, or the call failed): ChatGPT shows an answer within seconds of the server making it, while a restarted
// widget's answer is as old as its search.
// shortcut: on this path two searches under a minute apart, then a restart within it, can both ask, and the last to
// ask wins; and a browser clock a minute off the server's stops or allows the request wrongly. Upgrade if ChatGPT ever
// sends a call without ids (it sent them on every call in the #50 hand check).
const FRESH_MS = 60_000;

// The longest the chat shows "Opening results…" before the carousel, since the bridge's own timeout is a minute; the
// timing marks show how long the newest check and the panel request really take. A grant after it still opens the panel.
const OPENING_MS = 5_000;

/**
 * Whether this answer is its chat's newest, by our server, which remembers each chat's newest answer; null when the
 * server can't say, so the caller falls back to the answer's age. With it comes the panel's latest Refinement of the
 * newest answer, if any, which a restarted widget's own answer is older than.
 */
async function askNewest(
  host: Host,
  searchedAt: number,
): Promise<{ newest: boolean | null; refinement: RefinedSearch | null }> {
  try {
    const { isError, structuredContent } = await host.callServerTool("is_newest_search", { searchedAt });
    const { newest, refinement } = (structuredContent ?? {}) as { newest?: unknown; refinement?: RefinedSearch | null };
    if (!isError && typeof newest === "boolean") return { newest, refinement: refinement ?? null };
  } catch (error) {
    console.error("Asking the server for the newest search failed:", error);
  }
  return { newest: null, refinement: null };
}

/** Runs a Refinement of the search answered at this time, or null when it fails, which nothing retries by itself. */
async function runRefinement(
  host: Host,
  { criteria, uncheckedRequests }: RefinedSearch,
  searchedAt: number | null,
): Promise<Answer | null> {
  try {
    const args = { criteria, uncheckedRequests, ...(searchedAt === null ? {} : { searchedAt }) };
    return answerOf(await host.callServerTool("refine_search", args));
  } catch (error) {
    console.error("The panel refinement failed:", error);
    return null;
  }
}

/** The next Matches of the search the panel shows, after those it holds, or null when the call fails. */
async function loadMatches(host: Host, search: RefinedSearch, after: Home["id"]): Promise<Answer | null> {
  try {
    return answerOf(await host.callServerTool("more_homes", { ...search, after }));
  } catch (error) {
    console.error("Loading more homes failed:", error);
    return null;
  }
}

// Each arriving result is numbered, so the Results Panel starts its paging again for a new one (ticket #53), a panel
// Refinement's answer included.
type Answer = { result: SearchResult } & WidgetHomes;
type View =
  | { kind: "searching" }
  | { kind: "failed" }
  // searchedAt is the search_homes answer's, which a Refinement of it keeps, so its Results Map knows its own panel.
  | ({ kind: "results"; arrival: number; refined?: boolean; searchedAt: number | null } & Answer);

/** A search tool's answer as the widget renders it, or null for an error or an answer without its Homes. */
function answerOf({ isError, structuredContent, _meta }: ToolResult): Answer | null {
  // Our own server built both parts from parsed values, so they need no second parse here. The full Homes come in
  // _meta, which ChatGPT keeps from the model; without them the cards would sit empty under the count.
  const {
    homes: sent,
    addresses,
    mapPages,
  } = (_meta ?? {}) as Partial<Omit<WidgetHomes, "homes">> & {
    homes?: Older[];
  };
  if (!isError && structuredContent && !sent) console.error("A search result arrived without _meta.homes");
  if (isError || !structuredContent || !sent) return null;
  const homes = sent.map((home) => ({ ...home, detailsUrl: home.detailsUrl ?? handoffUrl(home.address) }));
  return {
    result: structuredContent as SearchResult,
    homes,
    ...(addresses ? { addresses } : {}),
    ...(mapPages ? { mapPages } : {}),
  };
}

// A Home saved in a chat before #70, which ChatGPT still serves to the newest widget, has no detailsUrl.
type Older = Omit<Home, "detailsUrl"> & Partial<Pick<Home, "detailsUrl">>;

// What the model is told after a Refinement in the panel, for its next turn: its Change, unknown after a reload, and the
// search the panel now shows, since the model never sees refine_search's answer (spec #49). ChatGPT keeps only a widget's last update, so it
// says it holds until a later search_homes call replaces it, never as a standing instruction.
function refinementContext(
  { criteria, uncheckedRequests, change }: RefinedSearch & Partial<Pick<PanelRefinement, "change">>,
  { summary, cheaperMax, chips }: SearchResult,
) {
  // Beside the Unchecked Requests, "Can't check" chips are Criteria this search left out, such as a gym still loading.
  const requested = uncheckedRequests.map(uncheckedLabel);
  const leftOut = chips.filter(({ label, priority }) => priority === "unchecked" && !requested.includes(label));
  return [
    `The person changed the search in the panel${change ? `: ${changeParts(change).join("; ")}` : ""}.`,
    `Until a later search_homes call replaces it, refine from this search: ${JSON.stringify({ criteria, uncheckedRequests })}.`,
    // The owner's decision in #54: what the person set by hand survives the next turn's Query Check.
    "These Criteria are the person's own: keep them, and if search_homes rejects a Status and price that disagree, resend them with mismatchReason other.",
    `The panel now shows: ${summary} cheaperMax: ${JSON.stringify(cheaperMax)}.`,
    ...(leftOut.length > 0 ? [`Not applied this time: ${leftOut.map(({ label }) => label).join("; ")}.`] : []),
  ].join(" ");
}

// What the model is told about the Home open in the Quick Look (spec #68), so "is it near a park?" is about it. It names
// the Home by position, address and RentCast id, since a Home past the first 10 has no reference the model holds.
function openHomeContext(opened: OpenedHome | null): string {
  if (!opened) return "The person went back to the results in the panel: no Home is open.";
  const { home, position, of } = opened;
  return (
    `The person opened Home ${position} of ${of} in the panel: ${fullAddress(home)} (RentCast id ${home.id}).` +
    ' Until they open another or go back to the results, "this home" or "it" means this Home.'
  );
}

/**
 * Tells the model about a panel refinement, or, when ChatGPT refuses that, sends it as the person's chat message, so the
 * chat and the panel never disagree.
 */
async function tellModel(host: Host, context: string, refinement: PanelRefinement) {
  try {
    await host.updateModelContext(context);
  } catch (error) {
    console.error("Updating the model's context failed, so the refinement goes to the chat:", error);
    await host
      .sendMessage(`I changed the search in the panel: ${changeParts(refinement.change).join("; ")}.`)
      .catch((failed: unknown) => console.error("Sending the refinement to the chat failed:", failed));
  }
}

/**
 * One step of a widget taking the side panel, so a hand check in ChatGPT shows where a handover's time goes (ticket
 * #65): `ms` from the widget's start, and `at`, the wall clock, which lines two widgets' marks up with each other and
 * with the server's log. `started` also says how long the iframe took to load and connect. A mark never holds the
 * search's words or Criteria.
 */
export type TimingMark = {
  step: "started" | "result" | "newest" | "panelAsked" | "mode" | "panelAnswered";
  ms: number;
  at: number;
  sinceLoad?: number;
  newest?: boolean | null;
  mode?: DisplayMode;
};

/**
 * Renders each search_homes result: as the Results Panel in ChatGPT's side panel, which it asks for when its result
 * first arrives (ADR 0004), and as the inline carousel when it is in the chat, as an earlier search is.
 */
export function Widget({
  host,
  channel = noChannel,
  logTiming = () => {},
}: {
  host: Host;
  /** Where the Results Panel tells its search's Results Map which Homes it shows. */
  channel?: MapChannel;
  logTiming?: (mark: TimingMark) => void;
}) {
  const [view, setView] = useState<View>({ kind: "searching" });
  const [mode, setMode] = useState(() => host.displayMode().mode);
  const [refining, setRefining] = useState<"updating" | "failed" | null>(null);
  // What the person typed in the search bar and hasn't sent, which a Refinement's new Results Panel keeps; null shows
  // the search's own words, as every arriving result does.
  const [draft, setDraft] = useState<string | null>(null);
  // Whether this widget may still take the side panel: until then the chat shows one line, not the carousel, which
  // would flash in the chat before the panel opens (ticket #65).
  const [opening, setOpening] = useState(false);
  // Whether the server may still say the person refined this search, as after a reload: until then even the panel shows
  // one line, so it never flashes the search from before the Refinement.
  const [checking, setChecking] = useState(false);
  // Whether the person has refined this search since it arrived, which wins over a Refinement from before a reload.
  const personRefined = useRef(false);
  // The latest logger, read by the effect's listeners, so a new one never resubscribes them.
  const log = useRef(logTiming);
  log.current = logTiming;
  // What the model was told about the latest panel Refinement, which an opened Home's update repeats, since ChatGPT
  // keeps only a widget's last update; null once a new search_homes answer replaces that search.
  const refinementNote = useRef<string | null>(null);
  // Whether the model was last told a Home is open, so a new result that closes the Quick Look can say it closed.
  const homeOpen = useRef(false);
  // Each opened Home's listing photos, by its id, kept for as long as the widget lives, so its cards show its first
  // photo in every result and in the carousel (spec #68); photos are asked for only when a Home opens, never to fill
  // cards, and each Home at most once.
  const [listings, setListings] = useState<Record<string, ZillowListing>>({});
  const listingsAsked = useRef(new Set<string>());
  const homes = useMemo(
    () =>
      view.kind === "results"
        ? view.homes.map((home) => {
            const photoUrl = listings[home.id]?.photos[0];
            return photoUrl ? { ...home, photoUrl } : home;
          })
        : [],
    [view, listings],
  );

  useEffect(() => {
    const started = performance.now();
    const mark = (step: TimingMark["step"], detail: Omit<TimingMark, "step" | "ms" | "at"> = {}) =>
      log.current({ step, ms: Math.round(performance.now() - started), at: Date.now(), ...detail });
    let latest: ToolResult | null = null;
    // Brings back the Refinement this search had before a reload. The model heard of it when it was made, so it isn't told
    // again, but an opened Home's update repeats it. A failure leaves the original search, which the map then follows.
    const restore = async (refinement: RefinedSearch, searchedAt: number, delivered: ToolResult) => {
      // The person may have searched or refined again while the server was asked.
      if (latest !== delivered || personRefined.current) return;
      // One Refinement at a time: the person's own waits for this one, whose answer would otherwise land over it.
      setRefining("updating");
      const answer = await runRefinement(host, refinement, searchedAt);
      if (latest !== delivered) return;
      setRefining(null);
      if (!answer) return;
      refinementNote.current = refinementContext(refinement, answer.result);
      setView((last) =>
        last.kind === "results"
          ? { ...last, ...answer, result: { ...answer.result, query: last.result.query }, arrival: last.arrival + 1 }
          : last,
      );
      // The new answer closes a Quick Look opened meanwhile, and this update replaces what it told the model.
      if (homeOpen.current) {
        homeOpen.current = false;
        host
          .updateModelContext(refinementNote.current)
          .catch((error: unknown) => console.error("Telling the model the Quick Look closed failed:", error));
      }
    };
    // performance.now() counts from the iframe's own start.
    mark("started", { sinceLoad: Math.round(started) });
    const unsubscribe = [
      host.onDisplayModeChange(() => {
        setMode(host.displayMode().mode);
        mark("mode", { mode: host.displayMode().mode });
      }),
      host.onToolResult((delivered) => {
        mark("result");
        latest = delivered;
        personRefined.current = false;
        refinementNote.current = null;
        if (homeOpen.current) {
          homeOpen.current = false;
          host
            .updateModelContext(openHomeContext(null))
            .catch((error: unknown) => console.error("Telling the model the Quick Look closed failed:", error));
        }
        const searchedAt = (delivered._meta as Partial<Searched> | undefined)?.searchedAt;
        const answer = answerOf(delivered);
        setRefining(null);
        setDraft(null);
        if (!answer) setView({ kind: "failed" });
        else
          setView((last) => ({
            kind: "results",
            ...answer,
            arrival: last.kind === "results" ? last.arrival + 1 : 0,
            searchedAt: searchedAt ?? null,
          }));
        // Only for the chat's newest answer: ChatGPT restarts a widget on a reload or a scroll back with its old
        // answer, and asking then would take the panel from a newer search. A mode ChatGPT doesn't offer can't be
        // granted, so the widget stays the carousel there.
        if (typeof searchedAt === "number" && host.displayMode().offered.includes("fullscreen")) {
          setOpening(true);
          setChecking(true);
          const settle = () => {
            setOpening(false);
            setChecking(false);
          };
          const giveUp = setTimeout(settle, OPENING_MS);
          askNewest(host, searchedAt)
            .then(async ({ newest, refinement }) => {
              mark("newest", { newest });
              if (refinement) await restore(refinement, searchedAt, delivered);
              setChecking(false);
              if (!(newest ?? Date.now() - searchedAt < FRESH_MS)) return;
              mark("panelAsked");
              await host.requestFullscreen();
              mark("panelAnswered", { mode: host.displayMode().mode });
            })
            .catch((error: unknown) => console.error("The side panel request failed:", error))
            // Granted, refused or not asked, the widget now shows what its mode says.
            .finally(() => {
              clearTimeout(giveUp);
              settle();
            });
        }
      }),
      host.onToolCancelled(() => setView({ kind: "failed" })),
    ];
    // A mode change between the first render and this effect has no listener to hear it.
    setMode(host.displayMode().mode);
    return () => {
      for (const stop of unsubscribe) stop();
    };
  }, [host]);

  // The Homes the Results Panel showed last, for its search's Results Map: told as they change, and again to a map that
  // starts later and asks.
  const shownPage = useRef<Extract<MapMessage, { kind: "show" }> | null>(null);
  useEffect(
    () =>
      channel.listen((received) => {
        const message = messageIn(received);
        const shown = shownPage.current;
        if (message?.kind === "ask" && shown?.searchedAt === message.searchedAt) channel.send(shown);
      }),
    [channel],
  );
  const showPage = (page: number) => {
    if (view.kind !== "results" || view.searchedAt === null) return;
    // Homes without pages are an answer from before the Results Map; no Homes, for any reason, leave nothing to map.
    if (!view.mapPages && homes.length > 0) return;
    shownPage.current = { kind: "show", searchedAt: view.searchedAt, map: view.mapPages?.[page] ?? null };
    channel.send(shownPage.current);
  };

  // A panel refinement runs refine_search, whose answer comes back only to this call, never as a tool result (spec #49).
  const refine = async (refinement: PanelRefinement) => {
    personRefined.current = true;
    setRefining("updating");
    const answer = await runRefinement(host, refinement, view.kind === "results" ? view.searchedAt : null);
    // Nothing retries by itself: the previous search stays until the person refines again.
    if (!answer) return setRefining("failed");
    setRefining(null);
    setView((last) => {
      // The search bar keeps the person's own words, since a panel refinement has none (spec #49).
      const query = last.kind === "results" ? last.result.query : answer.result.query;
      const arrival = last.kind === "results" ? last.arrival + 1 : 0;
      const searchedAt = last.kind === "results" ? last.searchedAt : null;
      return { kind: "results", ...answer, result: { ...answer.result, query }, arrival, refined: true, searchedAt };
    });
    // The Refinement's update replaces what an open Home told the model, and its answer closes the Quick Look.
    homeOpen.current = false;
    refinementNote.current = refinementContext(refinement, answer.result);
    await tellModel(host, refinementNote.current, refinement);
  };

  // The next Matches go after the panel's own, with their map pages, unless a new result arrived meanwhile; any the
  // panel holds already are left out. Whether new ones came is told back, so the panel can show them or say to try
  // again; nothing retries by itself.
  const loadMore = async (): Promise<boolean> => {
    if (view.kind !== "results") return false;
    const { arrival, result } = view;
    const { criteria, uncheckedRequests } = result;
    if (!criteria) return false;
    const search = { criteria, uncheckedRequests };
    const lastMatch = view.homes.findLast(({ similar }) => !similar);
    if (!lastMatch) return false;
    const answer = await loadMatches(host, search, lastMatch.id);
    const held = new Set(view.homes.map(({ id }) => id));
    const added = answer?.homes.filter(({ id }) => !held.has(id)) ?? [];
    if (!answer || added.length === 0) return false;
    setView((last) =>
      last.kind === "results" && last.arrival === arrival
        ? {
            ...last,
            homes: [...last.homes, ...added],
            addresses: { ...last.addresses, ...answer.addresses },
            mapPages: [...(last.mapPages ?? []), ...(answer.mapPages ?? [])],
          }
        : last,
    );
    return true;
  };

  // open_home's facts and larger map for the Quick Look, or null when the call fails. Stable, so the Quick Look asks
  // once per Home.
  const loadHome = useCallback(
    async (home: Home): Promise<OpenHome | null> => {
      try {
        const { isError, structuredContent } = await host.callServerTool("open_home", { id: home.id });
        // Our own server built the answer from parsed values, so it needs no second parse here.
        return isError || !structuredContent ? null : (structuredContent as OpenHome);
      } catch (error) {
        console.error("Loading the Home's facts failed:", error);
        return null;
      }
    },
    [host],
  );
  // zillow_listing's photos and description for one Home, asked once: a failed call means neither, since the map
  // stands in and the server stops SerpApi after a failure anyway. Stable, so the Quick Look's wait for a Home to stay
  // open holds.
  const loadListing = useCallback(
    (home: Home) => {
      if (listingsAsked.current.has(home.id)) return;
      listingsAsked.current.add(home.id);
      const found = (listing: ZillowListing) => setListings((known) => ({ ...known, [home.id]: listing }));
      const nothing: ZillowListing = { photos: [], description: null };
      host
        .callServerTool("zillow_listing", { id: home.id })
        // Our own server built the answer from parsed values, so it needs no second parse here.
        .then(({ isError, structuredContent }) =>
          found(isError || !structuredContent ? nothing : { ...nothing, ...(structuredContent as ZillowListing) }),
        )
        .catch((error: unknown) => {
          console.error("Loading the Home's Zillow listing failed:", error);
          found(nothing);
        });
    },
    [host],
  );
  // An open Home is not worth a chat message, so a refused update is only logged (spec #68), unlike a Refinement's.
  const tellOpenHome = (opened: OpenedHome | null) => {
    homeOpen.current = opened !== null;
    const context = [refinementNote.current, openHomeContext(opened)].filter((part) => part !== null).join(" ");
    host
      .updateModelContext(context)
      .catch((error: unknown) => console.error("Telling the model which Home is open failed:", error));
  };

  const layout = mode === "fullscreen" ? "panel" : "carousel";
  if (opening && layout === "carousel") return <p className="opening">Opening results…</p>;
  if (checking) {
    return (
      <ResultsPanel>
        <p className="opening">Opening results…</p>
      </ResultsPanel>
    );
  }
  if (view.kind === "results") {
    return (
      <HomeCards
        key={view.arrival}
        result={view.result}
        homes={homes}
        addresses={view.addresses ?? {}}
        layout={layout}
        onRefine={(refinement) => void refine(refinement)}
        onSendMessage={host.sendMessage}
        draft={draft}
        onDraft={setDraft}
        refining={refining}
        focusChips={view.refined ?? false}
        onOpenLink={host.openLink}
        loadHome={loadHome}
        listings={listings}
        loadListing={loadListing}
        onOpenHome={tellOpenHome}
        onShowPage={showPage}
        loadMore={loadMore}
      />
    );
  }
  const message = <p>{view.kind === "failed" ? "No homes to show for this request." : "Searching homes…"}</p>;
  return layout === "panel" ? <ResultsPanel>{message}</ResultsPanel> : message;
}
