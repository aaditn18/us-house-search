---
name: domain-modeling
description: Build and sharpen a project's domain model. Use when discussing codebase terminology, writing or editing a GLOSSARY.md, or recording or editing an ADR.
---

# Domain modeling

This skill changes the domain model: it challenges terms, invents edge-case scenarios, and records terms and decisions the moment they settle.
Reading `GLOSSARY.md` for vocabulary is a habit every skill shares, and needs no call to this skill.

## File layout

This repo has one bounded context: `GLOSSARY.md` at the root and decision records in `docs/adr/`.
A `GLOSSARY-MAP.md` at the root would signal several contexts, each with its own `GLOSSARY.md`, as [GLOSSARY-FORMAT.md](GLOSSARY-FORMAT.md) describes.

- Create `GLOSSARY.md` only when the first term is resolved.
- Create `docs/adr/` only when the first ADR is needed.

## Session habits

| Habit | Trigger | Example line to the user |
|---|---|---|
| Challenge against the glossary | A term clashes with `GLOSSARY.md` | "The glossary defines Listing as X, but you seem to mean Y. Which is it?" |
| Sharpen fuzzy language | A vague or overloaded word | "By account, do you mean the Buyer or the Agent?" |
| Probe with scenarios | A relationship between concepts | "What happens to a Saved Search when its Listing goes off-market?" |
| Cross-check the code | A claim about how something works | "The code drops sold Listings, but you said they stay visible. Which is right?" |

## Glossary updates

- Write a resolved term into `GLOSSARY.md` at once, in the format of [GLOSSARY-FORMAT.md](GLOSSARY-FORMAT.md).
- *Never put implementation details, specs or scratch notes into `GLOSSARY.md`.*

## ADR offers

- Offer an ADR only when the decision is hard to reverse, surprising without context, and the result of a real trade-off.
- Skip the ADR when any one of those three conditions is missing.
- Write each ADR in the format of [ADR-FORMAT.md](ADR-FORMAT.md).
