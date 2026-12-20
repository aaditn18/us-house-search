# The widget uses the MCP Apps standard, not window.openai

The widget is served as a `ui://` resource with mimeType `text/html;profile=mcp-app`, linked to `search_homes` by
`_meta.ui.resourceUri`, and talks to ChatGPT through the `@modelcontextprotocol/ext-apps` bridge. OpenAI's Apps SDK
docs recommend this for new apps and keep `window.openai` with `text/html+skybridge` only as a compatibility alias,
even though the `openai-apps-sdk-examples` repo still uses the older form.

## Considered Options

- `window.openai` and `text/html+skybridge`, as in the `pizzaz` example: more sample code to copy, but a legacy path.

## Consequences

- A ChatGPT-only capability the bridge lacks may still be reached through `window.openai`, behind one widget module,
  so the rest of the widget stays on the standard.
