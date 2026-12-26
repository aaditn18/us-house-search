import { useEffect, useState } from "react";
import type { Home, SearchResult, WidgetHomes } from "../homes/home.ts";
import { HomeCards } from "./home-cards.tsx";
import type { Host } from "./host.ts";

type View = { kind: "searching" } | { kind: "failed" } | { kind: "results"; result: SearchResult; homes: Home[] };

/**
 * Renders each search_homes result: as the Results Panel in ChatGPT's side panel, which it asks for as each result
 * arrives (ADR 0004), and as the inline carousel when it is in the chat, as an earlier search is.
 */
export function Widget({ host }: { host: Host }) {
  const [view, setView] = useState<View>({ kind: "searching" });
  const [mode, setMode] = useState(() => host.displayMode().mode);

  useEffect(() => {
    host.onDisplayModeChange(() => setMode(host.displayMode().mode));
    host.onToolResult(({ isError, structuredContent, _meta }) => {
      // Our own server built both parts from parsed values, so they need no second parse here. The full Homes
      // come in _meta, which ChatGPT keeps from the model; without them the cards would sit empty under the count.
      const homes = (_meta as Partial<WidgetHomes> | undefined)?.homes;
      if (!isError && structuredContent && !homes) console.error("search_homes result arrived without _meta.homes");
      if (isError || !structuredContent || !homes) setView({ kind: "failed" });
      else setView({ kind: "results", result: structuredContent as SearchResult, homes });
      // A mode ChatGPT doesn't offer can't be granted, so the widget stays the carousel there.
      if (host.displayMode().offered.includes("fullscreen")) {
        host.requestFullscreen().catch((error: unknown) => console.error("The side panel request failed:", error));
      }
    });
    host.onToolCancelled(() => setView({ kind: "failed" }));
  }, [host]);

  const layout = mode === "fullscreen" ? "panel" : "carousel";
  if (view.kind === "results") return <HomeCards result={view.result} homes={view.homes} layout={layout} />;
  const message = view.kind === "failed" ? "No homes to show for this request." : "Searching homes…";
  return layout === "panel" ? (
    <section className="home-cards panel" aria-label="Results panel">
      <p>{message}</p>
    </section>
  ) : (
    <p>{message}</p>
  );
}
