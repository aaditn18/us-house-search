import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { type Host, hostFrom } from "./host.ts";
import { css } from "./styles.ts";
import { Widget } from "./widget.tsx";

/** Connects to ChatGPT through the MCP Apps bridge (ADR 0001) and hands the widget its Host. */
function Main() {
  const [host, setHost] = useState<Host | null>(null);
  const { app, error } = useApp({
    appInfo: { name: "us-house-search", version: "0.0.0" },
    capabilities: {},
    // Before the bridge connects, so the Host hears the first tool result.
    onAppCreated: (created) => setHost(hostFrom(created)),
  });

  // Host theme (light or dark), fonts and colour variables, so the cards look native in ChatGPT.
  useHostStyles(app, app?.getHostContext());

  return (
    <>
      <style>{css}</style>
      {error ? (
        <p>Could not connect to ChatGPT: {error.message}</p>
      ) : host && app ? (
        <Widget host={host} />
      ) : (
        <p>Searching homes…</p>
      )}
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("The widget HTML has no #root element.");
createRoot(root).render(<Main />);
