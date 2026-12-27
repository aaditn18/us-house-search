import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { followSafeArea, type Host, hostFrom } from "./host.ts";
import { browserChannel } from "./map-channel.ts";
import { MapWidget } from "./map-widget.tsx";
import { css } from "./styles.ts";
import { type TimingMark, Widget } from "./widget.tsx";

// Each step of taking the side panel, for a hand check with the browser console open (ticket #65).
const logTiming = (mark: TimingMark) => console.info("us-house-search timing", JSON.stringify(mark));

const root = document.getElementById("root");
if (!root) throw new Error("The widget HTML has no #root element.");
// Our server serves this one bundle for both widgets, and names the one it is.
const isMap = root.dataset.widget === "results-map";
const channel = browserChannel();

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
  // The room ChatGPT's own controls take at the widget's foot, which the Quick Look leaves clear.
  useEffect(() => {
    if (app) followSafeArea(app, document.documentElement);
  }, [app]);

  return (
    <>
      <style>{css}</style>
      {error ? (
        <p>Could not connect to ChatGPT: {error.message}</p>
      ) : host && app ? (
        isMap ? (
          <MapWidget host={host} channel={channel} />
        ) : (
          <Widget host={host} channel={channel} logTiming={logTiming} />
        )
      ) : (
        <p>{isMap ? "Opening the map…" : "Searching homes…"}</p>
      )}
    </>
  );
}

createRoot(root).render(<Main />);
