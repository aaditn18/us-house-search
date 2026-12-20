import { useApp } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { SearchResult } from "../homes/home.ts";
import { HomeCards } from "./home-cards.tsx";

/** Connects to ChatGPT through the MCP Apps bridge (ADR 0001) and renders each search_homes result. */
function Widget() {
  const [result, setResult] = useState<SearchResult | null>(null);
  const { error } = useApp({
    appInfo: { name: "us-house-search", version: "0.0.0" },
    capabilities: {},
    onAppCreated: (app) => {
      app.addEventListener("toolresult", ({ structuredContent }) => {
        // Our own server built this content from a parsed SearchResult, so it needs no second parse here.
        if (structuredContent) setResult(structuredContent as SearchResult);
      });
    },
  });

  if (error) return <p>Could not connect to ChatGPT: {error.message}</p>;
  return result ? <HomeCards result={result} /> : <p>Searching homes…</p>;
}

const root = document.getElementById("root");
if (!root) throw new Error("The widget HTML has no #root element.");
createRoot(root).render(<Widget />);
