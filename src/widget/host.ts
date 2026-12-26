import type { App } from "@modelcontextprotocol/ext-apps";

/** Where ChatGPT shows the widget: inline in the chat, or fullscreen, which on desktop is the side panel. */
export type DisplayMode = "inline" | "fullscreen" | "pip";

/** One tool result as ChatGPT delivers it to the widget. */
export type ToolResult = { isError?: boolean | undefined; structuredContent?: unknown; _meta?: unknown };

/**
 * ChatGPT's side of the MCP Apps bridge (ADR 0001), as the widget uses it: one function per operation, so a test can
 * stand in a fake host for ChatGPT.
 */
export type Host = {
  /** Calls the listener with each tool result, starting with any that arrived before it was added. */
  onToolResult: (listener: (result: ToolResult) => void) => void;
  onToolCancelled: (listener: () => void) => void;
  /** The mode the widget is shown in now, and the modes ChatGPT offers it. */
  displayMode: () => { mode: DisplayMode; offered: DisplayMode[] };
  onDisplayModeChange: (listener: () => void) => void;
  /** Asks ChatGPT for the side panel; ChatGPT may keep the widget inline, which onDisplayModeChange then says. */
  requestFullscreen: () => Promise<void>;
};

/** The Host over an MCP Apps bridge; create it before the bridge connects, so no early tool result is missed. */
export function hostFrom(app: App): Host {
  let latest: ToolResult | null = null;
  let cancelled = false;
  const results: ((result: ToolResult) => void)[] = [];
  const cancels: (() => void)[] = [];
  app.addEventListener("toolresult", (result) => {
    latest = result;
    for (const listener of results) listener(result);
  });
  app.addEventListener("toolcancelled", () => {
    cancelled = true;
    for (const listener of cancels) listener();
  });

  // The latest mode ChatGPT reported, by its answer to a request or by a context change, whichever came last; before
  // either, the mode in the context ChatGPT sent when the bridge connected.
  let reported: DisplayMode | undefined;
  const modeChanges: (() => void)[] = [];
  const report = (mode: DisplayMode | undefined) => {
    if (mode === undefined) return;
    reported = mode;
    for (const listener of modeChanges) listener();
  };
  app.addEventListener("hostcontextchanged", ({ displayMode }) => report(displayMode));

  return {
    onToolResult: (listener) => {
      results.push(listener);
      if (latest) listener(latest);
    },
    onToolCancelled: (listener) => {
      cancels.push(listener);
      if (cancelled) listener();
    },
    displayMode: () => {
      const context = app.getHostContext();
      return {
        mode: reported ?? context?.displayMode ?? "inline",
        offered: context?.availableDisplayModes ?? ["inline"],
      };
    },
    onDisplayModeChange: (listener) => modeChanges.push(listener),
    requestFullscreen: async () => report((await app.requestDisplayMode({ mode: "fullscreen" })).mode),
  };
}
