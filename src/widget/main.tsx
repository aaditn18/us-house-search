import { useApp } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { SearchResult } from "../homes/home.ts";
import { HomeCards } from "./home-cards.tsx";

type View = { kind: "searching" } | { kind: "failed" } | { kind: "results"; result: SearchResult };

/** Connects to ChatGPT through the MCP Apps bridge (ADR 0001) and renders each search_homes result. */
function Widget() {
  const [view, setView] = useState<View>({ kind: "searching" });
  const { error } = useApp({
    appInfo: { name: "us-house-search", version: "0.0.0" },
    capabilities: {},
    onAppCreated: (app) => {
      app.addEventListener("toolresult", ({ isError, structuredContent }) => {
        // Our own server built this content from a parsed SearchResult, so it needs no second parse here.
        if (isError || !structuredContent) setView({ kind: "failed" });
        else setView({ kind: "results", result: structuredContent as SearchResult });
      });
      app.addEventListener("toolcancelled", () => setView({ kind: "failed" }));
    },
  });

  if (error) return <p>Could not connect to ChatGPT: {error.message}</p>;
  if (view.kind === "failed") return <p>No homes to show for this request.</p>;
  if (view.kind === "searching") return <p>Searching homes…</p>;
  return <HomeCards result={view.result} />;
}

const root = document.getElementById("root");
if (!root) throw new Error("The widget HTML has no #root element.");
createRoot(root).render(<Widget />);
