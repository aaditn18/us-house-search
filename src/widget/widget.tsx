import { useEffect, useState } from "react";
import type { Home, Searched, SearchResult, WidgetHomes } from "../homes/home.ts";
import { HomeCards, ResultsPanel } from "./home-cards.tsx";
import type { Host } from "./host.ts";

// How old an answer may be and still take the side panel, only when our server can't name the chat (ChatGPT sent no
// ids, or the call failed): ChatGPT shows an answer within seconds of the server making it, while a restarted
// widget's answer is as old as its search.
// shortcut: on this path two searches under a minute apart, then a restart within it, can both ask, and the last to
// ask wins; and a browser clock a minute off the server's stops or allows the request wrongly. Upgrade if ChatGPT ever
// sends a call without ids (it sent them on every call in the #50 hand check).
const FRESH_MS = 60_000;

/**
 * Whether this answer is its chat's newest, by our server, which remembers each chat's newest answer; null when the
 * server can't say, so the caller falls back to the answer's age.
 */
async function isNewest(host: Host, searchedAt: number): Promise<boolean | null> {
  try {
    const { isError, structuredContent } = await host.callServerTool("is_newest_search", { searchedAt });
    const newest = (structuredContent as { newest?: unknown } | undefined)?.newest;
    return !isError && typeof newest === "boolean" ? newest : null;
  } catch (error) {
    console.error("Asking the server for the newest search failed:", error);
    return null;
  }
}

// Each arriving result is numbered, so the Results Panel starts its paging again for a new one (ticket #53).
type View =
  | { kind: "searching" }
  | { kind: "failed" }
  | { kind: "results"; result: SearchResult; homes: Home[]; arrival: number };

/**
 * Renders each search_homes result: as the Results Panel in ChatGPT's side panel, which it asks for when its result
 * first arrives (ADR 0004), and as the inline carousel when it is in the chat, as an earlier search is.
 */
export function Widget({ host }: { host: Host }) {
  const [view, setView] = useState<View>({ kind: "searching" });
  const [mode, setMode] = useState(() => host.displayMode().mode);

  useEffect(() => {
    const unsubscribe = [
      host.onDisplayModeChange(() => setMode(host.displayMode().mode)),
      host.onToolResult(({ isError, structuredContent, _meta }) => {
        // Our own server built both parts from parsed values, so they need no second parse here. The full Homes
        // come in _meta, which ChatGPT keeps from the model; without them the cards would sit empty under the count.
        const homes = (_meta as Partial<WidgetHomes> | undefined)?.homes;
        if (!isError && structuredContent && !homes) console.error("search_homes result arrived without _meta.homes");
        if (isError || !structuredContent || !homes) setView({ kind: "failed" });
        else
          setView((last) => ({
            kind: "results",
            result: structuredContent as SearchResult,
            homes,
            arrival: last.kind === "results" ? last.arrival + 1 : 0,
          }));
        // Only for the chat's newest answer: ChatGPT restarts a widget on a reload or a scroll back with its old
        // answer, and asking then would take the panel from a newer search. A mode ChatGPT doesn't offer can't be
        // granted, so the widget stays the carousel there.
        const searchedAt = (_meta as Partial<Searched> | undefined)?.searchedAt;
        if (typeof searchedAt === "number" && host.displayMode().offered.includes("fullscreen")) {
          isNewest(host, searchedAt)
            .then(async (newest) => {
              if (newest ?? Date.now() - searchedAt < FRESH_MS) await host.requestFullscreen();
            })
            .catch((error: unknown) => console.error("The side panel request failed:", error));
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

  const layout = mode === "fullscreen" ? "panel" : "carousel";
  if (view.kind === "results") {
    return <HomeCards key={view.arrival} result={view.result} homes={view.homes} layout={layout} />;
  }
  const message = <p>{view.kind === "failed" ? "No homes to show for this request." : "Searching homes…"}</p>;
  return layout === "panel" ? <ResultsPanel>{message}</ResultsPanel> : message;
}
