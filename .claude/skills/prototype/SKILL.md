---
name: prototype
description: Build a throwaway prototype to answer a design question. Use when the user wants to sanity-check whether a state model or logic feels right, or explore what a UI should look like.
---

# Throwaway prototypes

A prototype is throwaway code that answers one question, and the question decides its shape.

## Question types

| Question | Shape | Guide |
|---|---|---|
| Does this logic or state model feel right? | One self-contained HTML file around a pure module | `LOGIC.md` |
| What should this look like? | Several UI variants on one route behind `?variant=` | `UI.md` |

- Read `LOGIC.md` or `UI.md` in this folder before building, depending on the question.
- Pick `LOGIC.md` for a backend module and `UI.md` for a widget when the question is ambiguous and the user is away.
- State that assumption in the first line of the prototype file.

## Shared rules

- Place the prototype file next to the module or widget it explores, with `prototype` in its file name.
- Make the prototype start with one command, such as `npx tsx src/search/prototype-rank.ts`.
- Keep prototype state in memory, using a `PROTOTYPE-wipe-me.json` file only when persistence is the question.
- Render the full relevant state after every action or `?variant=` switch.
- *Never add tests, error handling beyond what runs, or abstractions to a prototype.*
- *Never invent a new top-level folder in `src/` for a prototype route.*

## Capturing the result

- Fold the validated decision into the real code on the ticket branch.
- Commit the prototype itself to a throwaway branch such as `prototype/<question>`, kept out of `main`.
- Comment on the issue with `gh issue comment`, giving the question, the verdict and the throwaway branch name.
