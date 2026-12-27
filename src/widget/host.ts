import type { App, McpUiDisplayMode } from "@modelcontextprotocol/ext-apps";

/** Where ChatGPT shows the widget: inline in the chat, or fullscreen, which on desktop is the side panel. */
export type DisplayMode = McpUiDisplayMode;

/** One tool result as ChatGPT delivers it to the widget. */
export type ToolResult = { isError?: boolean | undefined; structuredContent?: unknown; _meta?: unknown };

/** Removes the listener it was returned for. */
export type Unsubscribe = () => void;

/**
 * ChatGPT's side of the MCP Apps bridge (ADR 0001), as the widget uses it: one function per operation, so a test can
 * stand in a fake host for ChatGPT.
 */
export type Host = {
  /** Calls the listener with each tool result, starting with any that arrived before it was added. */
  onToolResult: (listener: (result: ToolResult) => void) => Unsubscribe;
  /** Calls the listener when the tool call is cancelled, at once if it already was. */
  onToolCancelled: (listener: () => void) => Unsubscribe;
  /** The mode the widget is shown in now, and the modes ChatGPT offers it. */
  displayMode: () => { mode: DisplayMode; offered: DisplayMode[] };
  onDisplayModeChange: (listener: () => void) => Unsubscribe;
  /** Asks ChatGPT for the side panel; ChatGPT may keep the widget inline, which onDisplayModeChange then says. */
  requestFullscreen: () => Promise<void>;
  /** Calls one of our server's tools through ChatGPT, which sends the chat's ids with it, as with the model's calls. */
  callServerTool: (name: string, args: Record<string, unknown>) => Promise<ToolResult>;
  /** Replaces what the model is told about the widget, for its next turn; fails when ChatGPT refuses it. */
  updateModelContext: (text: string) => Promise<void>;
  /** Sends text to the chat as the person's own message; fails when ChatGPT refuses it. */
  sendMessage: (text: string) => Promise<void>;
  /** Prototype (#69): the MCP Apps link call. */
  openLink?: (url: string) => Promise<void>;
  /** Prototype (#69): ChatGPT's own link call, which redirect_domains is said to spare the dialog. */
  openExternal?: (url: string) => Promise<void>;
};

type OpenAiGlobal = { openai?: { openExternal?: (options: { href: string }) => unknown } };

function listeners<T extends unknown[]>() {
  const all = new Set<(...args: T) => void>();
  return {
    add: (listener: (...args: T) => void): Unsubscribe => {
      all.add(listener);
      return () => all.delete(listener);
    },
    call: (...args: T) => {
      for (const listener of all) listener(...args);
    },
  };
}

/** The Host over an MCP Apps bridge; create it before the bridge connects, so no early tool result is missed. */
export function hostFrom(app: App): Host {
  let latest: ToolResult | null = null;
  let cancelled = false;
  const results = listeners<[ToolResult]>();
  const cancels = listeners<[]>();
  app.addEventListener("toolresult", (result) => {
    latest = result;
    results.call(result);
  });
  app.addEventListener("toolcancelled", () => {
    cancelled = true;
    cancels.call();
  });

  // The latest mode ChatGPT reported, by its answer to a request or by a context change, whichever came last; before
  // either, the mode in the context ChatGPT sent when the bridge connected.
  let reported: DisplayMode | undefined;
  const modeChanges = listeners<[]>();
  const report = (mode: DisplayMode | undefined) => {
    if (mode === undefined) return;
    reported = mode;
    modeChanges.call();
  };
  app.addEventListener("hostcontextchanged", ({ displayMode }) => report(displayMode));

  return {
    onToolResult: (listener) => {
      const unsubscribe = results.add(listener);
      if (latest) listener(latest);
      return unsubscribe;
    },
    onToolCancelled: (listener) => {
      const unsubscribe = cancels.add(listener);
      if (cancelled) listener();
      return unsubscribe;
    },
    displayMode: () => {
      const context = app.getHostContext();
      return {
        mode: reported ?? context?.displayMode ?? "inline",
        offered: context?.availableDisplayModes ?? ["inline"],
      };
    },
    onDisplayModeChange: modeChanges.add,
    requestFullscreen: async () => report((await app.requestDisplayMode({ mode: "fullscreen" })).mode),
    callServerTool: (name, args) => app.callServerTool({ name, arguments: args }),
    updateModelContext: async (text) => {
      await app.updateModelContext({ content: [{ type: "text", text }] });
    },
    sendMessage: async (text) => {
      const { isError } = await app.sendMessage({ role: "user", content: [{ type: "text", text }] });
      if (isError) throw new Error("ChatGPT refused the chat message.");
    },
    openLink: async (url) => {
      const { isError } = await app.openLink({ url });
      if (isError) throw new Error("ChatGPT refused openLink.");
    },
    openExternal: async (url) => {
      const openExternal = (window as unknown as OpenAiGlobal).openai?.openExternal;
      if (!openExternal) throw new Error("window.openai.openExternal is missing.");
      await openExternal({ href: url });
    },
  };
}
