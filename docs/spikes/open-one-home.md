# Spike: opening one Home (ticket #69)

The spike answered three questions before the build tickets of spec #68 rely on them. The research behind it, the
Chrome tests and the design decisions are in `open-one-home-research.md`. The throwaway prototype lives only on the
`prototype/open-one-home` branch. It added:
- a script that sent the six SerpApi requests;
- a widget-only tool that served the six recorded answers;
- both link calls on every card;
- a rough Quick Look.

Run on 2026-12-27, in the owner's ChatGPT (desktop web, free plan) and Chrome. Screenshots are in `open-one-home/`,
named `chatgpt-<n>-…`.

## Verdicts

| Question | Verdict | Ticket it settles |
|---|---|---|
| Does opening a Zillow link from the widget show ChatGPT's "Check this link is safe" dialog? | **No dialog**, with `openLink` and with `openExternal`, when the widget declares `redirect_domains: ["https://www.zillow.com"]`. Both open the right single Home in a new tab. | #70 and #71: use `openLink` only (the owner's decision, below) |
| Does SerpApi's `zillow_property` lookup return photos? | **Yes, for all six test Homes**, every listing photo Zillow shows, on `photos.zillowstatic.com` | #72 holds as written |
| Does a Quick Look with those photos work in ChatGPT's side panel? | **Yes**: the photos load under the widget's CSP, the gallery steps, the layout collapses to one column in the narrow panel and shows the list in full view | #71, with two layout notes |

## 1. Opening a link

- **The test:** each card got two buttons. One called the MCP Apps `openLink`, the other ChatGPT's own `window.openai.openExternal`. The widget's resource declared ChatGPT's `openai/widgetCSP` with `redirect_domains: ["https://www.zillow.com"]` beside the standard CSP.
- **Results:** both calls resolved and opened Zillow in a new tab at once, with no dialog in the chat or the panel (`chatgpt-2`, `chatgpt-4`).
  - **Windslow, `openLink`:** landed on `…/homedetails/6301-Windslow-Ct-Austin-TX-78723/29407347_zpid/` (`chatgpt-3`).
  - **Windslow, `openExternal`:** landed on the same page. Its tab's address was recorded, but no screenshot was taken.
  - **The condo, `openLink`:** landed on `…/222-West-Ave-UNIT-2304-Austin-TX-78701/124844132_zpid/`, the right unit (`chatgpt-13`, `chatgpt-14`).
  - Both zpids match SerpApi's answers.
  - These clicks came from the buttons on grid cards. The Quick Look's button calls the same function, but it was not clicked.
- **ChatGPT changes the link:** both calls opened `…_zpid/?redirectUrl=<the chat's address>`.
  - ChatGPT adds the parameter, and our app can't remove it.
  - Zillow ignores it, but it does hand Zillow the chat's address next to the Home the person picked. Only the person can open that address.
  - The owner accepts it, since the right Home still opens.
- **Not tested:** `openLink` without `redirect_domains`, so whether the dialog shows without it is unknown.
- **Recommendation for #70 and #71:**
  - Use `openLink`. It is the MCP Apps call (ADR 0001), where `openExternal` exists only in ChatGPT's own `window.openai`. Skipping the dialog still relies on one ChatGPT-specific line: the domain in `openai/widgetCSP.redirect_domains`.
  - Declare `https://www.zillow.com` there. It is resource metadata beside the standard CSP. Putting it in the widget's fingerprint makes ChatGPT fetch the new widget.
  - A button inside a card must stop its click from also opening the Quick Look, as the prototype's do.

## 2. SerpApi's answers

One `GET https://serpapi.com/search.json?engine=zillow_property&address=<full address>` per test Home, six in all,
allowed by the owner (`allow serp api once`, then `allow serpapi 5`).
- **Where they're kept:** each is cached in `.cache/api/serpapi/` and saved as a fixture in `tests/fixtures/serpapi/`.
- **Fixture shape:** the cache's own, `{ request, fetchedAt, body }`, where `body` is SerpApi's answer without its `search_metadata`, whose links name our account's search archive.
- **The key:** no answer holds it.

| Test Home | Photos (Zillow's page in Chrome) | Description | Schools | Tax history | Price history | Monthly HOA | Zillow's status |
|---|---|---|---|---|---|---|---|
| 2006 De Verne St | 70 (70) | yes | 3 | 22 years | 27 events | — | `OTHER` (off market) |
| 6301 Windslow Ct | 5 (5) | yes | 3 | 23 years | 5 events | — | `FOR_SALE` |
| 222 West Ave, Unit 2304 | 14 (14) | yes | 3 | 12 years | 16 events | $679 | `FOR_SALE` |
| 11716 Norwegian Wood Dr | 35 (35) | yes | 3 | none | 6 events | $350 | `FOR_SALE` |
| 4909 Duval St | 4 (4) | yes | 3 | 13 years | 25 events | — | `FOR_RENT` |
| 3000 Duval St, Apt 303 | 24 (24) | yes | 3 | none | 19 events | — | `FOR_RENT` |

- **Photos:** `property_results.images` is a list of addresses, each `…-uncropped_scaled_within_1536_1152.jpg`. `property_results.thumbnail` is one small copy of the first photo (`…-p_f.jpg`). All are on `photos.zillowstatic.com`, the one host the widget's CSP needs.
- **Schools:** name, rating out of 10, distance in miles, grades, level and district.
- **Price history:** each event carries its date, the event, the price and its source, such as "Unlock MLS".
- **Facts RentCast also has:** year built, lot area, home type, beds, baths, square feet and the HOA fee. Checked against the cached RentCast records for the six test Homes:
  - Year built, square feet and HOA agree wherever both have them.
  - De Verne's lot differs: RentCast says 5,929 sq ft, Zillow 6,098.
  - Zillow has no year built or lot for the two rentals.

  So two sources can disagree on a fact, and "RentCast first" (ADR 0006) decides which one shows.
- **Status:** Zillow's can disagree too. De Verne is for sale in RentCast and off market on Zillow. The Quick Look shows RentCast's Status, and #73 shows no Zillow status.
- **Speed and size:** SerpApi took 1.0 to 2.8 s per answer, 1.5 s on average, by its own `total_time_taken`. Each fixture is 19 to 41 KB.
- **Recommendation for #72 and #73:** as specced. The adapter keeps these fields and drops the rest:
  - `property_results.images`, `property_results.description` and `property_results.monthly_hoa_fee`;
  - the top-level `schools`, `tax_history` and `price_history`, which sit beside `property_results`, not inside it.
  - A Home with no tax history (2 of 6) shows no tax section rather than an empty one.

## 3. The Quick Look in ChatGPT

- **Opening a Home:** clicking the Windslow card opened the Quick Look in the side panel. The recorded answer gave it 5 photos, served from Zillow's servers under the widget's CSP (`chatgpt-6`). The arrow buttons stepped between them (`chatgpt-7`).
- **"From Zillow":** it showed the description and three schools (`chatgpt-8`).
- **Load order:** the first photo took about 3 s to appear. The map showed in its place until then (`chatgpt-5`), which reads well: the picture never sits empty.
- **Layout:** the side panel at its default width is under 720 px, so only the open Home showed, with Back and "Home 1 of 11". In full view, the compact list showed on the left with the open Home highlighted (`chatgpt-9`, `chatgpt-15`).
- **No photos:** stepping to a Home with no recorded answer showed its map and no error (`chatgpt-10`). Back returned to the grid (`chatgpt-11`).
- **Two notes for #71:**
  - **The map is too small for the Quick Look.** The card's map, 300 × 220, is stretched to the gallery's size and looks blurry, with oversized labels (`chatgpt-10`). The Quick Look needs a larger map of its own.
  - **ChatGPT's message box floats over the bottom of the widget in full view** (`chatgpt-9`). The Quick Look needs space at its foot so the last facts and buttons can scroll clear of it.

## What changes in the plan

- **Holds as written:** ticket #72.
- **Within scope:** the two layout notes belong to #71.
- **Decided by the owner, 2026-12-27**, and recorded in the spec's Plan Changes, #70 and #71:
  - #70 and #71 open links with `openLink` only, never `openExternal`, with `www.zillow.com` declared in `openai/widgetCSP.redirect_domains`;
  - ChatGPT's added `?redirectUrl=` is accepted, as long as the right Home opens on Zillow.
- **Screenshots:** the ChatGPT ones are cropped to the chat and the panel, leaving out the sidebar with the account and its recent chats.
