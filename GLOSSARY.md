# US House Search

A ChatGPT app that turns a person's plain-words request into visible criteria and shows the US homes that match.

## Language

**Home**:
One property the app shows in results, whatever its **Status**: listed, sold or never listed.
_Avoid_: property, house, unit, result

**Listing**:
One record from a data provider that offers a **Home** for sale or for rent.
_Avoid_: ad, posting

**Status**:
Where a **Home** stands on the market: for sale, for rent, sold or off-market.
_Avoid_: state, listing status

**Property Type**:
What kind of building a **Home** is, or whether it is land: single-family, condo, townhouse, multi-family,
apartment, manufactured or land.
_Avoid_: home type, kind, building type

**Home Card**:
The compact view of one **Home** in the results: photo or map, **Status** tag, price, beds, baths, square feet,
address, its **Match Reasons** and one button to open the home's full details.
_Avoid_: tile, result row

**Handoff**:
What a **Home Card**'s one button does: open exactly that **Home**, never a list, in its **Handoff Target**.
_Avoid_: redirect, deep link, open details

**Handoff Target**:
The app or site a **Handoff** opens, such as zillow.com, chosen in one place so it can change without touching the
rest of the app.
_Avoid_: destination, provider, partner

**Quick Look**:
The **Results Panel**'s view of one open **Home** beside a compact list of the others: its pictures, facts, **Match
Reasons**, **Handoff** button and sample questions to ask ChatGPT about it.
_Avoid_: home view, property view, details page, modal

**Listing Photo**:
One of a **Home**'s photos from its listing, found through SerpApi's Zillow lookup only once the Home has stayed open
in the **Quick Look**, and shown from Zillow's own image servers (ADR 0006). Once found, the Home's first one takes the place of
its map on its **Home Cards**.
_Avoid_: image, picture (a Home's picture is its photo, its map or its street)

**From Zillow**:
The **Quick Look**'s section holding only Zillow's description of the **Home**, headed "Description", at the bottom,
just above the button that opens it on Zillow. It comes from the same lookup as the **Listing Photos**, and the widget-only tool
`zillow_listing` answers both. Every other fact is RentCast's, so the two sources never overlap.
_Avoid_: Zillow data, extra details

**Results Panel**:
The whole view of one search's results in ChatGPT's side panel: its title and count, the search bar, the **Chips**
and a grid of the **Home Cards** of every **Match** and **Similar Home** it shows. Only the chat's newest search holds
it; an earlier search shows in the chat as a carousel of its Home Cards.
_Avoid_: card, widget, view

**Results Map**:
The one map in the chat that pins the 10 **Homes** the **Results Panel** loaded last, each **Match** in green and each
**Similar Home** in orange, with Homes too close to read apart sharing one pin such as "6 homes". Only the chat's newest
search's map follows the panel.
_Avoid_: map card, chat map, home map (the small map of one **Home** on its **Home Card**)

**Chip**:
One **Criterion** or **Unchecked Request** of the search as the row above the **Home Cards** shows it: a
**Must-have** such as "Under $600k", a **Nice-to-have** such as "Preferred: Townhouse", or "Can't check: charming".
_Avoid_: tag, pill, filter button

**Criteria Editor**:
The **Results Panel**'s dialog, opened from its "All filters" **Chip** or at any Chip's row, where the person sets each
**Criterion** and its **Must-have** or **Nice-to-have** by hand and removes **Unchecked Requests**; applying it is a
**Refinement**.
_Avoid_: filters editor, filter panel

**Snapshot**:
The cached **Listings** from one provider search of one city (such as Austin's rental listings), with when they
were fetched and whether they hold every **Listing** that search matches. A Snapshot that holds only some of them
is a **Sample**.
_Avoid_: cache, cached set, city cache, dump

**City Area**:
Where a searched US city is, as its lookup finds it: its official spelling, its centre, which **Commute Location**
addresses are searched near, and its bounds, padded a little past the city, which **Everyday Places** are listed within.
_Avoid_: city box, region, coverage

**Criterion**:
One condition from the person's request that a **Home** is checked against, such as 3+ beds or under $600k, marked
**Must-have** or **Nice-to-have**. A search's Criteria are all of them together.
_Avoid_: filter, constraint, requirement, preference

**Must-have**:
A **Criterion** a **Home** has to meet to count as a match; a plainly stated condition is one by default. The person
sees it as "Required", in the **Criteria Editor** and in chat.
_Avoid_: hard filter (and "required" outside what the person reads)

**Nice-to-have**:
A **Criterion** that ranks matching **Homes** without excluding any, from words such as "ideally" or "bonus if". The
person sees it as "Preferred": in the **Criteria Editor**, in chat, and on its **Chip** ("Preferred: Townhouse").
_Avoid_: optional, soft filter, bonus (and "preferred" outside what the person reads)

**Commute Location**:
One spot in the person's life, such as "office", with a short name, an address and the longest drive to it they want.
Each is a **Criterion** of its own, told apart by its name, and a **Home** is checked against every one of them.
_Avoid_: place, named place, destination, custom place

**Everyday Place**:
A kind of place people go often, of which only the one closest to a **Home** counts: gym, grocery store, school or
laundry. Each kind is one **Criterion**, in miles by road.
_Avoid_: amenity, point of interest, nearby place

**Wish**:
A **Nice-to-have** within a **Must-have** on the same fact, such as "ideally 4" in "3+ beds, ideally 4". A **Home**
meeting it ranks higher; it shows inside its **Must-have**'s **Chip** ("3+ bd, ideally 4 bd"), never as a chip of its
own. The tool argument that carries it is named `ideally`, after how people say it.
_Avoid_: preference, ideal, soft bound

**Unchecked Request**:
A part of the person's request that no **Criterion** can check yet, such as "near good schools" or "charming", shown
as a "Can't check" chip so it is never silently dropped.
_Avoid_: unmapped criterion, unsupported filter, couldNotMap

**Query Check**:
The code's check that a search's **Criteria** agree with the prices and bed counts the person's request states, and
that its **Status** agrees with its price (ADR 0005), so ChatGPT can't silently search for a number the person never
said, or read a sale price as a rent.
_Avoid_: validation, sanity check

**Mismatch Reason**:
Why ChatGPT's **Criteria** differ on purpose from a number the request states, from a fixed list (income, monthly
payment, other cost, limit removed, approximate, other); a search carrying one passes the **Query Check**.
_Avoid_: override, excuse

**Refinement**:
A follow-up in the same chat, such as "cheaper" or "drop the condos", that changes only part of the last search's
**Criteria**; the result gives its **Change**.
_Avoid_: follow-up search, edit, re-search

**Headline**:
The one fact a result gives ChatGPT's reply, beyond what the cards show, chosen by code: what to drop when nothing
matches, a small change that adds several **Matches**, a standout price per square foot, the price range, or the ZIP
with the most **Matches**. Stated as a fact, never as a "best deal".
_Avoid_: tip, insight, highlight

**Change**:
What a **Refinement** did to the last search's **Criteria**, in the chips' words: what was added, removed or changed,
such as "Under $600k → Under $540k" or "2+ bd → Preferred: 2+ bd".
_Avoid_: diff, delta

**Chat Memory**:
What the app keeps for one chat of one person: its latest accepted **Criteria**, the searches the **Query Check**
rejected, when its newest search was answered, which Homes that search's **Results Map** pins, and the **Results
Panel**'s latest **Refinement** of it. So a refinement's change can be shown, no search is rejected twice, only the
newest search holds the **Results Panel**, and the panel and its map come back as they were after a reload. Every search counts, even one that only asks for a city. In
memory only, and gone 24 hours after the chat's last search.
_Avoid_: session, history, conversation state

**Match**:
A **Home** known to meet every **Must-have** of a search.
_Avoid_: hit, result, exact match

**Similar Home**:
A **Home** that misses or has no data for some **Must-haves** but stays near the search, shown after the **Matches**
to fill the results and never called a match. Its city, ZIP and **Status** always meet the search.
_Avoid_: close match, near miss, partial match, unconfirmed match

**Miss**:
How far a **Similar Home** falls short of one **Must-have**, as a share of its bound, such as $630k against "Under
$600k". A Miss within step 1's limit (price 10%, beds or baths 1, square feet 10%, a neighboring property type) fills
places first; an unknown fact is a Miss the card shows as "? … unknown", after every known one.
_Avoid_: near miss, gap, shortfall

**Match Reason**:
A very short line on a **Home Card** that says one of the person's criteria the **Home** met, missed or has no data for.
_Avoid_: highlight, badge, explanation
