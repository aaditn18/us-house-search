# One Status per search, from the words, then the price, then for sale

Every search is for sale or for rent, never both. ChatGPT picks the **Status** in this order, as `search_homes`'s
description states:

1. The person's words, when they say it: "rent", "lease" or "a month" mean for rent; "buy", "for sale" or "mortgage"
   mean for sale, and win over "a month", so "a mortgage of $3,000 a month" stays for sale.
2. Otherwise the price: under $25,000 means for rent, $25,000 or more means for sale.
3. Otherwise, for sale.

The **Query Check** rejects a Status that contradicts its price: a for-rent search with a price bound of $25,000 or more,
or a for-sale search with a bound under $25,000, gets a sentence telling ChatGPT to correct `criteria.status`, or, if
the person's words say otherwise, to resend with `mismatchReason` other. The check runs whatever the words say, so the
server never guesses intent from them, and a real exception, such as a $30,000-a-month penthouse or a lot for sale
under $20,000, is explained the same way as a price or a bed count that differs from the request on purpose (ADR 0003).

The owner's #50 hand check found "find me homes in Austin under $600,000" showing rentals: Status was "either" unless the
words said otherwise, and nothing tied it to the price, so ChatGPT sent a price with the wrong Status. The $25,000
boundary sits in the gap in the cached Austin listings, whose highest rent is $19,945 a month and lowest sale price
$32,000; it is named once in the code, as `SALE_PRICE_FROM`.

## Considered Options

- Keep "either" and require a price to pick a Status: a search with no price still mixed totals and rents in one list,
  and nothing caught a price sent with the wrong Status.
- Let the server deduce the Status from the price alone: the person's words ("for rent under $30,000") would be
  overruled, and a search with no price would still need a default.
- Skip the price check whenever the request holds a Status word: "a month" in a mortgage question would then skip it
  too, and a rental search with a sale price would pass unexplained.

## Consequences

- "For sale or rent" is gone from the tool's Status argument, matching, the **Chips** and the model's text. The Status
  Chip always reads "For sale" or "For rent", and `search_homes` refuses "either" at its schema with the order above.
- A search reads only the Snapshot of its own listing kind, so it never spends a RentCast request on the other. The
  count line's "(only part of them is loaded)", which named a search of both kinds with one of them not cached, can no
  longer happen and is gone; the **Results Panel**'s note under the grid (#51) carries only the coverage and the data's
  age.
- A search's **Headline** price range and its `cheaperMax` cover one Status.
- The panel's editor (#54) offers only the two Statuses, and switching between them clears the price.
