# ChatGPT fills typed Criteria, code checks and matches them

`search_homes` takes the search's typed **Criteria**, each marked must-have or nice-to-have, in its input schema, and
ChatGPT fills them in when it calls the tool. Our server validates them with zod and does all matching and ranking in
code; `query` keeps the person's own words. The server has no LLM key and makes no LLM call, so a search costs us
nothing beyond the listings cache, and "the model understands, code decides" holds at the tool boundary.

The tool always takes the full Criteria and returns them, so a refinement such as "cheaper" or "drop the condos"
edits the current list rather than starting over. The server also keeps each chat's latest accepted Criteria and
the hashes of its rejected searches, apart for every chat and every person (keyed by ChatGPT's anonymized user and
conversation ids), in memory only, for 24 hours after the chat's last search.

## Considered Options

- Our server parses `query` with its own LLM call: one parser we control and can test end to end, but an API key,
  a cost per search, and a second model reading the same sentence ChatGPT already understood.
- A stateless server that relies on ChatGPT's own view of the chat: nothing stored, but no guarantee that a
  rejected search is never rejected twice, and no record of the Criteria a refinement starts from.
- Keeping each chat's past queries: the person's own words kept on our server, when the latest accepted Criteria
  already hold everything a refinement needs.

## Consequences

- We cannot unit-test how ChatGPT fills the Criteria, only how code checks and matches what it sends. Checking the
  Criteria against `query` in code, and a set of test prompts with expected Criteria, cover that gap. The check can
  be wrong ("I make $120k" is not a price), so after one rejection ChatGPT may resend with a `mismatchReason` from
  a fixed list (income, monthly payment, other cost, limit removed, approximate, other; never free text), which the
  server accepts and logs: the
  check corrects the model, it never blocks the person.
- Anything that fits no Criterion field is an **Unchecked Request**, returned in a list of its own and shown as a
  "Can't check" chip, so nothing the person asked for is silently dropped.
- Stored Criteria are a search tied to a chat, so they never reach a log or a file, and expire. If ChatGPT sends no
  user or conversation id, that call is checked without any memory, and only `mismatchReason` keeps it from being
  rejected twice.
