import { useEffect, useState } from "react";
import type { Home, Searched, SearchResult, WidgetHomes } from "../homes/home.ts";
import { HomeCards, type PanelEdit, ResultsPanel } from "./home-cards.tsx";
import type { Host, ToolResult } from "./host.ts";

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

// Each arriving result is numbered, so the Results Panel starts its paging again for a new one (ticket #53), a panel
// edit's answer included.
type View =
  | { kind: "searching" }
  | { kind: "failed" }
  | { kind: "results"; result: SearchResult; homes: Home[]; arrival: number };

/** A search tool's answer as the widget renders it, or null for an error or an answer without its Homes. */
function answerOf({ isError, structuredContent, _meta }: ToolResult): { result: SearchResult; homes: Home[] } | null {
  // Our own server built both parts from parsed values, so they need no second parse here. The full Homes come in
  // _meta, which ChatGPT keeps from the model; without them the cards would sit empty under the count.
  const homes = (_meta as Partial<WidgetHomes> | undefined)?.homes;
  if (!isError && structuredContent && !homes) console.error("A search result arrived without _meta.homes");
  return isError || !structuredContent || !homes ? null : { result: structuredContent as SearchResult, homes };
}

// What the model is told after a panel edit, for its next turn: the change, and the search to start the next
// search_homes call from, since the model never sees refine_search's answer (spec #49).
function editContext({ criteria, uncheckedRequests, change }: PanelEdit, { summary, cheaperMax }: SearchResult) {
  return [
    `The person changed the search in the panel: ${change.join("; ")}.`,
    `For the next search_homes call, start from these criteria and uncheckedRequests: ${JSON.stringify({ criteria, uncheckedRequests })}.`,
    `The panel now shows: ${summary} cheaperMax: ${JSON.stringify(cheaperMax)}.`,
  ].join(" ");
}

/**
 * Tells the model about a panel edit, or, when ChatGPT refuses that, sends it as the person's chat message, so the
 * chat and the panel never disagree.
 */
async function tellModel(host: Host, edit: PanelEdit, result: SearchResult) {
  try {
    await host.updateModelContext(editContext(edit, result));
  } catch (error) {
    console.error("Updating the model's context failed, so the edit goes to the chat:", error);
    await host
      .sendMessage(`I changed the search in the panel: ${edit.change.join("; ")}.`)
      .catch((failed: unknown) => console.error("Sending the edit to the chat failed:", failed));
  }
}

/**
 * Renders each search_homes result: as the Results Panel in ChatGPT's side panel, which it asks for when its result
 * first arrives (ADR 0004), and as the inline carousel when it is in the chat, as an earlier search is.
 */
export function Widget({ host }: { host: Host }) {
  const [view, setView] = useState<View>({ kind: "searching" });
  const [mode, setMode] = useState(() => host.displayMode().mode);
  const [editing, setEditing] = useState<"updating" | "failed" | null>(null);

  useEffect(() => {
    const unsubscribe = [
      host.onDisplayModeChange(() => setMode(host.displayMode().mode)),
      host.onToolResult((delivered) => {
        const { _meta } = delivered;
        const answer = answerOf(delivered);
        setEditing(null);
        if (!answer) setView({ kind: "failed" });
        else
          setView((last) => ({ kind: "results", ...answer, arrival: last.kind === "results" ? last.arrival + 1 : 0 }));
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

  // A panel edit runs refine_search, whose answer comes back only to this call, never as a tool result (spec #49).
  const edit = async (change: PanelEdit) => {
    setEditing("updating");
    const { criteria, uncheckedRequests } = change;
    const answer = await host
      .callServerTool("refine_search", { criteria, uncheckedRequests })
      .then(answerOf)
      .catch((error: unknown) => {
        console.error("The panel edit failed:", error);
        return null;
      });
    // Nothing retries by itself: the previous search stays until the person edits again.
    if (!answer) return setEditing("failed");
    setEditing(null);
    setView((last) => {
      // The search bar keeps the person's own words, since a panel edit has none (spec #49).
      const query = last.kind === "results" ? last.result.query : answer.result.query;
      const arrival = last.kind === "results" ? last.arrival + 1 : 0;
      return { kind: "results", result: { ...answer.result, query }, homes: answer.homes, arrival };
    });
    await tellModel(host, change, answer.result);
  };

  const layout = mode === "fullscreen" ? "panel" : "carousel";
  if (view.kind === "results") {
    return (
      <HomeCards
        key={view.arrival}
        result={view.result}
        homes={view.homes}
        layout={layout}
        onEdit={(change) => void edit(change)}
        editing={editing}
      />
    );
  }
  const message = <p>{view.kind === "failed" ? "No homes to show for this request." : "Searching homes…"}</p>;
  return layout === "panel" ? <ResultsPanel>{message}</ResultsPanel> : message;
}
