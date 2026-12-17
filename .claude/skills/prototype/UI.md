# UI prototype

A UI prototype renders several radically different variants on one route, switchable from a floating bottom bar.
The user flips between variants, picks one or combines parts, and the rest gets thrown away.

## Hosting

- Mount the variants inside an existing widget or page whenever one could host them, behind a `?variant=` search parameter.
- Keep the host's real data fetching, so each variant is judged against real data and density.
- Create a new throwaway route under the project's routing convention, with `prototype` in its path, only when nothing could host the variants.

## Variant rules

- Default to three variants, and cap the set at five.
- Write the plan in one line at the top of the file, such as "Three variants of the results widget behind `?variant=`."
- Make the variants structurally different in layout, hierarchy and primary action, not in colour or copy.
- Export each variant with a clear name such as `VariantA`, using the project's existing styling system.
- Point any variant that needs to write data at a stub.
- *Never share a layout component between variants, because each variant must be free to change the layout.*

## Switcher

```tsx
const variant = searchParams.get("variant") ?? "A";
return (
  <>
    {variant === "A" && <VariantA {...data} />}
    {variant === "B" && <VariantB {...data} />}
    {variant === "C" && <VariantC {...data} />}
    <PrototypeSwitcher variants={["A", "B", "C"]} current={variant} />
  </>
);
```

- Build `PrototypeSwitcher` as a fixed bar at the bottom centre with a left arrow, the variant label and a right arrow.
- Update the URL search parameter on every switch, so a variant survives a reload and can be shared.
- Bind the `←` and `→` keys to switching, except while an `<input>`, `<textarea>` or `[contenteditable]` has focus.
- Hide the bar when `process.env.NODE_ENV === "production"`.

## Wrap-up

- Give the user the URL and the variant keys, and expect answers like "the header from B with the list from C".
- Record which variant won and why, then fold the winner into the real code with proper tests.
- Move the losing variants and the switcher to the throwaway branch, as [SKILL.md](SKILL.md) describes.
- *Never promote prototype code to production unchanged: rewrite it to the standards in `docs/CODING_STANDARDS.md`.*
