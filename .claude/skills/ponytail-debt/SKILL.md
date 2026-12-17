---
name: ponytail-debt
description: >
  List every `shortcut:` comment (and older `ponytail:` ones) as a debt ledger. One-shot report,
  changes nothing. Use for "ponytail debt", "what did ponytail defer", "list the
  shortcuts", /ponytail-debt.
---

# Shortcut debt ledger

Every deliberate shortcut carries a `shortcut:` comment that names its limit and its upgrade path; older code may say `ponytail:`.
This skill collects those comments into one ledger so a deferral cannot quietly become permanent.

## Scan command

- Run `git grep --no-index --exclude-standard -nE '(#|//|/[*]) ?(shortcut|ponytail):'` from the repo root.
- Swap the marker word for the user's own word when they type something like `/ponytail-debt TODO`.
- Drop any hit that is not a deferral, such as a comment about a keyboard shortcut.

## Ledger format

- Write one row per marker, grouped by file, in the form `<file>:<line>, <what was simplified>. ceiling: <the limit>. upgrade: <the trigger>.`
- Take the ceiling and the trigger straight from the comment text after `shortcut:`.
- Add the owner of a row with `git blame -L<line>,<line> <file>` only when the user asks for owners.
- Tag a marker that names no upgrade trigger with `no-trigger`, because those are the ones that rot.
- End the ledger with `<N> markers, <M> with no trigger.`
- With no hits, print exactly `No shortcut debt. Clean ledger.`

## Boundaries

- *Never edit files during a `/ponytail-debt` run: it only reads and reports.*
- Write the ledger to a file such as `PONYTAIL-DEBT.md` only when the user asks for one.
