# ADR format

ADRs live in `docs/adr/` and are numbered in sequence: `0001-slug.md`, `0002-slug.md`.
Find the next number by listing `docs/adr/` and adding one to the highest.

## Template

```md
# {Short title of the decision}

{One to three sentences: the context, what we decided, and why.}
```

- Add a `## Considered Options` section only when the rejected alternatives are worth remembering.
- Add a `## Consequences` section only when a downstream effect is not obvious.

## Bar for an ADR

All three conditions must hold:

1. Hard to reverse: changing course later has a real cost.
2. Surprising without context: a future reader of `src/` would ask why it was built this way.
3. A real trade-off: there were genuine alternatives, and one was picked for specific reasons.

| Qualifies | Example for this product |
|---|---|
| Architectural shape | "One MCP server serves both ChatGPT and Claude." |
| Lock-in technology | "Listings come from one paid data provider behind a port." |
| Scope boundary | "We never store a Buyer's address." |
| Deliberate deviation | "Commute times come from a precomputed grid, not live routing." |
| Hidden constraint | "Search must answer in under 2 seconds inside ChatGPT." |
| Non-obvious rejection | "We rejected scraping listing sites because of their terms." |

## Superseded decisions

- Write a new ADR when the code moves on from an old one, listing the old approach under `## Considered Options`.
- Delete the superseded ADR file, because `git log` keeps its history.
- Delete any ADR that no longer meets the three-condition bar.
