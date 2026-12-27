import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { type Host, hostFrom } from "./host.ts";
import { prototypeCss } from "./quick-look-prototype.tsx";
import { css } from "./styles.ts";
import { type TimingMark, Widget } from "./widget.tsx";

// Each step of taking the side panel, for a hand check with the browser console open (ticket #65).
const logTiming = (mark: TimingMark) => console.info("us-house-search timing", JSON.stringify(mark));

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
      <style>{css + prototypeCss}</style>
      {error ? (
        <p>Could not connect to ChatGPT: {error.message}</p>
      ) : host && app ? (
        <Widget host={host} logTiming={logTiming} />
      ) : (
        <p>Searching homes…</p>
      )}
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("The widget HTML has no #root element.");
createRoot(root).render(<Main />);
