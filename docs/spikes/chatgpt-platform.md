# Spike: four ChatGPT platform facts

Copied into the repo from the user's spike report for feature 5 (side panel and refine by talking). Tested on ChatGPT
desktop web, free plan, with a throwaway prototype connected as a developer-mode app. The prototype and its evidence
screenshots live in `spike-chatgpt-platform/` next to the repo, not in it. It uses the same MCP Apps bridge and
packages as the app. Nothing in the repo changed.

Not tested: the ChatGPT mobile app and the desktop app (FOLLOWUPS row 31). A phone script is at the end.

## Answers

| # | Question | Answer on desktop web | Evidence |
|---|---|---|---|
| 1 | Does a button's fullscreen request open the panel? | **Yes.** `requestDisplayMode({ mode: "fullscreen" })` returned `fullscreen` and the card moved into a side panel beside the chat, 832 px wide. It is the same widget instance, so its state survives the move. Modes offered: inline and fullscreen. Picture-in-picture is not offered | `2-button-opens-side-panel.jpg` |
| 2 | A refinement typed in the chat while the panel is open: where does the result go? | **To a new card in the chat. The open panel does not get it.** The panel kept showing the old result and received no event | `3-typed-refinement-…jpg` |
| 2b | Can the new card take the panel over? | **Yes, by itself.** A new card that calls `requestDisplayMode` when its result arrives replaces the panel's content with no click. The older card drops back into the chat, and the new card's place in the chat shows only its "Opened …" line | `8-new-card-takes-the-panel-by-itself.jpg` |
| 3 | Does a tool call from the widget carry `openai/subject` and `openai/session`? | **Yes, both, with the same values as the model's calls in that chat.** True for the widget-only tool and for the widget calling the model-visible tool. A second chat had the same subject and a different session | `4-widget-tool-calls-carry-ids.jpg`, server log |
| 4 | Does a widget's chat message show as the person's own message? | **Yes.** It appears as a normal blue message from the person, and ChatGPT answers it like one, tool call included | `5-widget-message-shows-as-the-persons.jpg` |
| 5 | Does a Zillow link open from the widget? | **After a confirmation.** `openLink` shows ChatGPT's "Open external link?" dialog with the address and Open link, Copy link and Cancel. Listing the domain in the widget's `redirect_domains` is the documented way to skip it; not tested | `6-open-link-asks-to-confirm.jpg` |

## HiringCafe's app does exactly this

Checked the same day in ChatGPT. "Use HiringCafe to find remote Python backend jobs" opened the side panel by
itself, with the search bar, filter chips and a two-column grid of job cards; the chat showed only the line "Opened
Display HiringCafe job results" (`9-hiringcafe-opens-panel-by-itself.jpg`). "Only show ones paying over $150k",
typed in the chat with the panel open, changed the panel to the new results, with a new title and a "Minimum
salary" chip (`10-hiringcafe-refinement-updates-panel.jpg`). So HiringCafe's widget asks for the panel on every
result, which is the rule in 2b. US House Search today shows an inline row of cards in the chat and never asks for
the panel (`11-us-house-search-today-inline.jpg`).

## What else showed up

- **A widget-only tool works.** `_meta.ui.visibility: ["app"]` registered, and the panel called it. Not checked:
  whether the model can see it.
- **A widget's own tool call returns only to the widget.** It adds nothing to the chat and fires no `toolresult`
  event, so the widget renders from the call's return value.
- **Only one card holds the panel.** Pressing the fullscreen button on a newer card swaps it in and sends the
  previous one back to the chat (`7-newer-card-takes-the-panel-on-click.jpg`).
- **Cards in the chat restart.** The second card in the chat came back as a new instance after a later message,
  with its in-memory state gone. State a card must keep belongs on the server or in the tool result.
- **What a call's `_meta` holds.** Model calls: `openai/locale`, `openai/organization`, `openai/session`,
  `openai/subject`, `openai/userAgent`, `openai/userLocation`, `timezone`, `timezone_offset_minutes`. Widget calls:
  the same `openai/` keys plus `openai/action_name`, `openai/connector_id`, `openai/link_id` and `progressToken`,
  without the two timezone keys.

## What this means for the design

- **Chat Memory works for widget calls as it is.** Its key, subject plus session, arrives on them.
- **"Refine by talking" with the panel open needs one rule:** when a result arrives, the new card asks for
  fullscreen itself (ADR 0004). Then the panel always shows the newest search. Without that rule the panel goes stale
  and a second card piles up in the chat.
- **The panel's own chips can refine in place** through a widget tool call, with memory intact. The model does not
  see that call, so the widget should also tell the model what changed (`updateModelContext`, not tested here) or
  the chat and the panel will disagree.
- **A link to Zillow or Redfin costs one extra click** unless its domain is listed in `redirect_domains` (FOLLOWUPS
  row 14).

## Still open

- The mobile app: all five checks, and what fullscreen looks like there (FOLLOWUPS row 31).
- `redirect_domains` skipping the link dialog, and `updateModelContext`.

## Phone script (two minutes, while a spike tunnel is up)

1. In the ChatGPT app, start a new chat and send: `Use the Spike app: spike search for phone test`.
2. Read the grey line in the card: `displayMode`, `available`, `platform`.
3. Tap **1 Open full screen**. Note what opens.
4. Send: `refine the spike search: auto take the panel`. Note whether the open view changes to the new result.
5. Tap **3a**, **4** and **5**, and note any that fail.

## How it was connected

The prototype ran on port 8011 behind a temporary ssh tunnel (localhost.run first, which changed its address after
five minutes, then pinggy). It was added in ChatGPT under Plugins, Add, "Add custom MCP server", with no
authentication.
