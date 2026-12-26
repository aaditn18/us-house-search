# The newest search takes ChatGPT's side panel by itself

Every `search_homes` result asks ChatGPT for fullscreen (`requestDisplayMode`) as it arrives, so the **Results Panel**
opens beside the chat on the first search and moves to each newer one, whether the search came from the chat or from
the panel's own search bar. ChatGPT gives the side panel to one widget at a time and never sends a
later result to the widget already open there: a refinement typed in the chat makes a new widget, and without this
rule the panel would keep the old Homes while a second carousel piled up in the chat. The spike
(`docs/spikes/chatgpt-platform.md`, answer 2b) showed that a new widget asking for the panel swaps in with no click,
and HiringCafe's ChatGPT app behaves the same way.

## Considered Options

- Start inline and open the panel from a button, as OpenAI's UI guidelines suggest ("request more space only when the
  workflow needs it"): ChatGPT's default, but every refinement typed in the chat would leave the panel stale until the
  person clicked again.
- Keep one widget and push each new result to it: ChatGPT offers no way to deliver the model's later tool result to an
  earlier widget.

## Consequences

- A result with no Homes to show (asking for a city, a rejected call, not cached, unavailable) takes the panel too
  and shows only its message, with the **Chips** above it when the search had **Criteria** and wasn't rejected (a
  rejected call's Criteria were never applied), so the panel never shows a search older than the chat's newest. Handing the panel straight back was not chosen: it is untested, and a
  rejected call is usually followed at once by ChatGPT's corrected search, so the panel would flicker shut and open.
- The newest search never shows the inline carousel. With no **Matches**, its **Similar Homes** fill the panel.
- An earlier search's widget drops back into the chat and shows its Homes as the inline carousel. Widgets in the chat
  can restart and lose in-memory state, so everything the carousel shows comes from its own tool result.
- Only the chat's newest answer asks. ChatGPT restarts a widget on a reload or when the person scrolls back to it,
  hands it its old answer again, and gives the panel on the next reload to whichever widget asked last, so a
  restarted earlier search that asked again kept the panel from the newest. The #50 hand check found that ChatGPT
  offers no MCP Apps view state, and that its own widget state was lost for a chat's first search, so neither can
  remember that a widget already asked; and an age check alone still let an earlier search under a minute old ask
  again. So the server stamps every `search_homes` answer with the time it was made and remembers each chat's newest,
  and the widget asks it through the widget-only `is_newest_search` tool before asking for the panel. A named chat
  with no answer in memory (after a server restart, or 24 hours on) gets "not the newest", since every answer is
  remembered before it is sent; ChatGPT then keeps the panel with the widget that last held it. Only where ChatGPT
  sends no ids, or the call fails, does an answer under a minute old ask. A
  call the SDK's schema rejects carries no time and stays inline; ChatGPT's corrected search follows at once and takes
  the panel.
- Edits made in the panel, such as removing a **Chip**, go through a widget-only tool and update the same widget in
  place, so they need no new widget. Text typed into the panel's search bar goes as a chat message, and its result
  takes the panel by this rule.
- Where ChatGPT offers no fullscreen, the widget shows the inline carousel. The ChatGPT mobile app is untested.
