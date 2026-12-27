import type { App, McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import { expect, test } from "vitest";
import { followSafeArea, hostFrom } from "./host.ts";

type Handler = (params: Record<string, unknown>) => void;

/**
 * A stand-in for ChatGPT's end of the MCP Apps bridge, with only what hostFrom uses. As the bridge documents, a display
 * mode request is answered with the mode set.
 */
function fakeBridge(context: McpUiHostContext = {}) {
  const handlers = new Map<string, Handler[]>();
  const app = {
    addEventListener: (event: string, handler: Handler) =>
      handlers.set(event, [...(handlers.get(event) ?? []), handler]),
    getHostContext: () => context,
    requestDisplayMode: async ({ mode }: { mode: string }) => ({ mode }),
    // As the bridge documents, a message ChatGPT rejects comes back with isError rather than throwing.
    sendMessage: async () => ({ isError: true }),
  };
  const emit = (event: string, params: Record<string, unknown> = {}) => {
    for (const handler of handlers.get(event) ?? []) handler(params);
  };
  // Only the methods above are called, so the rest of App's surface is never reached.
  return { app: app as unknown as App, emit };
}

test("a tool result that arrives before the widget listens is still handed to it", () => {
  const { app, emit } = fakeBridge();
  const host = hostFrom(app);
  emit("toolresult", { structuredContent: { summary: "1 match" } });

  const seen: unknown[] = [];
  host.onToolResult((result) => seen.push(result.structuredContent));

  expect(seen).toEqual([{ summary: "1 match" }]);
});

test("a cancel that arrives before the widget listens is still handed to it", () => {
  const { app, emit } = fakeBridge();
  const host = hostFrom(app);
  emit("toolcancelled");

  let cancelled = false;
  host.onToolCancelled(() => {
    cancelled = true;
  });

  expect(cancelled).toBe(true);
});

test("a listener that unsubscribed hears no later results", () => {
  const { app, emit } = fakeBridge();
  const host = hostFrom(app);
  const seen: unknown[] = [];
  const unsubscribe = host.onToolResult((result) => seen.push(result.structuredContent));

  unsubscribe();
  emit("toolresult", { structuredContent: { summary: "1 match" } });

  expect(seen).toEqual([]);
});

test("the mode ChatGPT grants wins over the mode in the context it sent at connect", async () => {
  const { app } = fakeBridge({ displayMode: "inline", availableDisplayModes: ["inline", "fullscreen"] });
  const host = hostFrom(app);

  await host.requestFullscreen();

  expect(host.displayMode()).toEqual({ mode: "fullscreen", offered: ["inline", "fullscreen"] });
});

test("a chat message ChatGPT rejects fails, so the widget never takes it as sent", async () => {
  const { app } = fakeBridge();
  const host = hostFrom(app);

  await expect(host.sendMessage("I changed the search in the panel: removed 3+ bd.")).rejects.toThrow(
    "ChatGPT refused the chat message.",
  );
});

// The document root's style, as followSafeArea writes it.
function fakeRoot() {
  const set = new Map<string, string>();
  return { root: { style: { setProperty: (name: string, value: string) => set.set(name, value) } }, set };
}

test("the widget follows the bottom safe area ChatGPT reports, so the Quick Look's foot clears its controls", () => {
  const { app, emit } = fakeBridge({ safeAreaInsets: { top: 0, right: 0, bottom: 96, left: 0 } });
  const { root, set } = fakeRoot();

  followSafeArea(app, root);
  expect(set.get("--safe-area-bottom")).toBe("96px");
  emit("hostcontextchanged", { safeAreaInsets: { top: 0, right: 0, bottom: 40, left: 0 } });
  expect(set.get("--safe-area-bottom")).toBe("40px");
  // A change that leaves the insets out keeps the last ones, since ChatGPT sends only what changed.
  emit("hostcontextchanged", { displayMode: "fullscreen" });
  expect(set.get("--safe-area-bottom")).toBe("40px");
});

test("with no safe area from ChatGPT, the widget adds nothing to the Quick Look's foot", () => {
  const { app } = fakeBridge();
  const { root, set } = fakeRoot();

  followSafeArea(app, root);

  expect(set.get("--safe-area-bottom")).toBe("0px");
});
