import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { Home, SearchResult, WidgetHomes } from "../homes/home.ts";
import { HomeCards } from "./home-cards.tsx";
import { css } from "./styles.ts";

type View = { kind: "searching" } | { kind: "failed" } | { kind: "results"; result: SearchResult; homes: Home[] };

/** Connects to ChatGPT through the MCP Apps bridge (ADR 0001) and renders each search_homes result. */
function Widget() {
  const [view, setView] = useState<View>({ kind: "searching" });
  const { app, error } = useApp({
    appInfo: { name: "us-house-search", version: "0.0.0" },
    capabilities: {},
    onAppCreated: (app) => {
      app.addEventListener("toolresult", ({ isError, structuredContent, _meta }) => {
        // Our own server built both parts from parsed values, so they need no second parse here. The full Homes
        // come in _meta, which ChatGPT keeps from the model; without them the cards would sit empty under the count.
        const homes = (_meta as Partial<WidgetHomes> | undefined)?.homes;
        if (!isError && structuredContent && !homes) console.error("search_homes result arrived without _meta.homes");
        if (isError || !structuredContent || !homes) setView({ kind: "failed" });
        else setView({ kind: "results", result: structuredContent as SearchResult, homes });
      });
      app.addEventListener("toolcancelled", () => setView({ kind: "failed" }));
    },
  });

  // Host theme (light or dark), fonts and colour variables, so the cards look native in ChatGPT.
  useHostStyles(app, app?.getHostContext());

  return (
    <>
      <style>{css}</style>
      {error ? (
        <p>Could not connect to ChatGPT: {error.message}</p>
      ) : view.kind === "failed" ? (
        <p>No homes to show for this request.</p>
      ) : view.kind === "searching" ? (
        <p>Searching homes…</p>
      ) : (
        <HomeCards result={view.result} homes={view.homes} />
      )}
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("The widget HTML has no #root element.");
createRoot(root).render(<Widget />);
