# One Status per search, from the words, then the price, then for sale

Every search is for sale or for rent, never both. ChatGPT picks the **Status** in this order, as `search_homes`'s
description states:

1. The person's words, when they say it: "rent", "lease" or "a month" mean for rent; "buy" or "for sale" mean for sale.
2. Otherwise the price: under $25,000 means for rent, $25,000 or more means for sale.
3. Otherwise, for sale.

The **Query Check** rejects a Status that contradicts its price: a for-rent search with a price bound of $25,000 or more,
or a for-sale search with a bound under $25,000, gets a sentence telling ChatGPT to correct `criteria.status`. A
`mismatchReason` lets a real exception through, such as a $30,000-a-month penthouse, the same way it does for a price
or a bed count that differs from the request on purpose (ADR 0003).

The owner's #50 hand check found "find me homes in Austin under $600,000" showing rentals: Status was "either" unless the
words said otherwise, and nothing tied it to the price, so ChatGPT sent a price with the wrong Status. The $25,000
boundary sits in the gap in the cached Austin listings, whose highest rent is $19,945 a month and lowest sale price
$32,000; it is named once in the code, as `SALE_PRICE_FROM`.

## Considered Options

- Keep "either" and require a price to pick a Status: a search with no price still mixed totals and rents in one list,
  and nothing caught a price sent with the wrong Status.
- Let the server deduce the Status from the price alone: the person's words ("for rent under $30,000") would be
  overruled, and a search with no price would still need a default.

## Consequences

- "For sale or rent" is gone from the tool's Status argument, matching, the **Chips** and the model's text. The Status
  Chip always reads "For sale" or "For rent", and `search_homes` refuses "either" at its schema with the order above.
- A search reads only the Snapshot of its own listing kind, so it never spends a RentCast request on the other.
- A search's **Headline** price range and its `cheaperMax` cover one Status.
- The panel's editor (#54) offers only the two Statuses, and switching between them clears the price.
