# GLOSSARY.md format

## Template

```md
# {Context Name}

{One or two sentences on what this context is and why it exists.}

## Language

**Listing**:
A home offered for sale or rent, as one record from a data source.
_Avoid_: property, house, unit

**Saved Search**:
A **Buyer**'s stored criteria that re-runs to find new **Listings**.
_Avoid_: alert, filter set
```

Bold markup inside `GLOSSARY.md` itself is part of the format: it marks terms and cross-references.

## Entry rules

- Pick one word per concept, and list the competing words under `_Avoid_`.
- Keep each definition to one or two sentences that say what the term is, not what it does.
- Bold every other glossary term inside a definition, as in `**Buyer**`.
- Add only terms specific to this product's domain, such as `Listing` or `Commute Budget`.
- *Never add general programming terms such as timeout, retry or cache to `GLOSSARY.md`.*
- Group terms under `###` subheadings once natural clusters appear.

## Several contexts

- A repo with several contexts keeps a `GLOSSARY-MAP.md` at the root that links each context's `GLOSSARY.md`.
- Each entry in `GLOSSARY-MAP.md` names the context, its path such as `src/search/GLOSSARY.md`, and one line on its job.
- A `## Relationships` section in `GLOSSARY-MAP.md` states how contexts exchange data, such as an event or a shared type.
- Ask the user which context a term belongs to whenever the topic could fit more than one.
