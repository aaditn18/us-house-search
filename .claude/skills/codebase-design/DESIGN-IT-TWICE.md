# Design-it-twice pattern

Use this pattern when the user wants to compare alternative interfaces for one deepening candidate in `src/`.
The first idea is rarely the best one (Ousterhout).

## Problem framing

- Write the constraints any new `export` surface must meet, for the user to read.
- List each `import` of the candidate with its category from `DEEPENING.md`.
- Add a rough TypeScript sketch that makes the constraints concrete, labelled `// sketch, not a proposal`.
- Start the subagents with the Agent tool in the same message that shows the framing.

## Parallel designs

- Start three or more subagents in one message with the Agent tool, each with a fresh context.
- Give each subagent the paths in `src/`, the coupling, the dependency category, and the terms from `SKILL.md` and `GLOSSARY.md`.
- Give each subagent one constraint from the table below.

| Subagent | Constraint |
|---|---|
| 1 | Minimize the interface to one to three entry points |
| 2 | Maximize flexibility for many use cases |
| 3 | Make the most common caller's case trivial |
| 4 (optional) | Use ports and adapters for cross-seam dependencies |

- Ask each subagent to return a TypeScript `interface` with invariants and error modes, a usage example, its adapters and its trade-offs.

## Comparison

- Present each design as its TypeScript `interface` followed by its usage example.
- Compare the designs on depth, locality and seam placement in one markdown table.
- Recommend the strongest design, or a hybrid, with the reason in one paragraph under `## Recommendation`.
