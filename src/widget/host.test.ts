import type { App, McpUiHostCapabilities, McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import { expect, test } from "vitest";
import { hostFrom } from "./host.ts";

type Handler = (params: Record<string, unknown>) => void;

/**
 * A stand-in for ChatGPT's end of the MCP Apps bridge, with only what hostFrom uses. As the bridge documents, a saved
 * view state comes back in the host context, and a display mode request is answered with the mode set.
 */
function fakeBridge(
  context: McpUiHostContext = {},
  capabilities: McpUiHostCapabilities = { viewState: { maxBytes: 4096 } },
) {
  const handlers = new Map<string, Handler[]>();
  const app = {
    addEventListener: (event: string, handler: Handler) =>
      handlers.set(event, [...(handlers.get(event) ?? []), handler]),
    getHostContext: () => context,
    getHostCapabilities: () => capabilities,
    setViewState: async (state: Record<string, unknown>) => {
      context.viewState = state;
      return {};
    },
    requestDisplayMode: async ({ mode }: { mode: string }) => ({ mode }),
  };
  const emit = (event: string, params: Record<string, unknown> = {}) => {
    for (const handler of handlers.get(event) ?? []) handler(params);
  };
  // Only the methods above are called, so the rest of App's surface is never reached.
  return { app: app as unknown as App, context, emit };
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

test("asking for the side panel is saved with ChatGPT, so the same widget restarted knows it already asked", async () => {
  const { app, context } = fakeBridge({ availableDisplayModes: ["inline", "fullscreen"] });
  const host = hostFrom(app);
  expect(host.panelRequested()).toBe(false);

  await host.requestFullscreen();

  // A restart is a new bridge whose context carries the saved state back.
  expect(hostFrom(fakeBridge(context).app).panelRequested()).toBe(true);
});

test("where ChatGPT can't save view state, asking for the side panel still works", async () => {
  const { app } = fakeBridge({ availableDisplayModes: ["inline", "fullscreen"] }, {});
  const host = hostFrom(app);

  await host.requestFullscreen();

  expect(host.displayMode().mode).toBe("fullscreen");
  expect(host.panelRequested()).toBe(false);
});
