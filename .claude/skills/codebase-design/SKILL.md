---
name: codebase-design
description: Shared vocabulary for designing deep modules. Use when the user wants to design or improve a module's interface, find deepening opportunities, decide where a seam goes, make code more testable or AI-navigable, or when another skill needs the deep-module vocabulary.
---

# Deep-module design vocabulary

Design deep modules: a lot of behavior behind a small interface, at a clean seam, testable through that interface.
The aim is leverage for callers, locality for maintainers, and testability for everyone.

## Terms

Use these terms exactly in code reviews, specs and reports, because consistent words are the point.

| Term | Meaning | Avoid |
|---|---|---|
| Module | Anything with an interface and an implementation: a function, class, package or slice | unit, component, service |
| Interface | Everything a caller must know: types, invariants, ordering, error modes, config, performance | API, signature |
| Implementation | The code inside a module | |
| Depth | Behavior a caller can exercise per unit of interface learned | |
| Seam | The place where a module's interface lives, where behavior can change without editing there | boundary |
| Adapter | A concrete thing that satisfies an interface at a seam | |
| Leverage | What callers gain from depth: more capability per unit of interface | |
| Locality | What maintainers gain from depth: change and bugs concentrate in one place | |

A module is deep when a small interface hides a lot of implementation, and shallow when the interface is nearly as big as the implementation.

## Interface questions

- Check whether each exported interface in `src/` can lose a method, a parameter or a required config value.
- Check whether more of the complexity can move behind the module's `export` surface.
- Run the deletion test on each module in `src/`: if deleting it would push its complexity into every caller, the module earns its keep.

## Principles

- Measure depth at the interface, because a deep module may be built from small internal parts.
- Keep internal seams private, used only by the module's own tests.
- Test through the interface, because callers and tests cross the same seam.
- Introduce a seam only when two adapters vary across it, typically the production adapter and a test adapter.
- *Never add a seam with a single adapter: that is indirection, not design.*

## Testability shape

```typescript
// Testable: dependencies come in, results go out
function rankListings(listings: Listing[], commute: CommuteClient): Ranked[] {}

// Hard to test: builds its own client and mutates its input
function rankListings(listings: Listing[]): void {
  const commute = new LiveCommuteClient();
}
```

## Further reading

- Read [DEEPENING.md](DEEPENING.md) for dependency categories, seam discipline and the replace-don't-layer test strategy.
- Read [DESIGN-IT-TWICE.md](DESIGN-IT-TWICE.md) to compare several radically different interfaces with parallel subagents.
