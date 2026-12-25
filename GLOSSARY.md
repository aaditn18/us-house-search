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

**Home Card**:
The compact view of one **Home** in the results: photo or map, **Status** tag, price, beds, baths, square feet,
address, its **Match Reasons** and one button to open the home's full details.
_Avoid_: tile, result row

**Snapshot**:
The cached **Listings** from one provider search of one city (such as Austin's rental listings), with when they
were fetched and whether they hold every **Listing** that search matches. A Snapshot that holds only some of them
is a **Sample**.
_Avoid_: cache, cached set, city cache, dump

**Match Reason**:
A very short line on a **Home Card** that says which of the person's criteria the **Home** met or missed.
_Avoid_: highlight, badge, explanation
