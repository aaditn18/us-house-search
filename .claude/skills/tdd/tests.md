# Good and bad tests

## Behavior through the interface

```typescript
// GOOD: tests what a caller can observe
test("buyer can save a search and get it back", async () => {
  const saved = await saveSearch({ city: "Austin", maxPrice: 500_000 });
  const found = await getSavedSearch(saved.id);
  expect(found.city).toBe("Austin");
});
```

Traits of a good test: it uses the public interface only, survives internal refactors, describes what happens rather than how, and makes one logical assertion.

## Implementation detail

```typescript
// BAD: breaks when internals change, even if behavior does not
test("saveSearch calls repository.insert", async () => {
  const insert = vi.spyOn(repository, "insert");
  await saveSearch(criteria);
  expect(insert).toHaveBeenCalledWith(criteria);
});
```

Red flags in a test: a mocked internal collaborator, a private function under test, assertions on call counts or call order, or a name that describes how instead of what.

## Side-channel checks

```typescript
// BAD: bypasses the interface to verify
test("saveSearch writes a row", async () => {
  await saveSearch(criteria);
  expect(await db.query("SELECT * FROM searches")).toHaveLength(1);
});
```

The good test above verifies the same behavior through `getSavedSearch` instead.

## Tautological tests

```typescript
// BAD: recomputes the expected value the way the code does
test("monthlyPayment matches the formula", () => {
  const expected = (principal * rate) / (1 - (1 + rate) ** -months);
  expect(monthlyPayment(principal, rate, months)).toBe(expected);
});

// GOOD: an independent, known literal
test("monthlyPayment for $300k at 6% over 30 years", () => {
  expect(monthlyPayment(300_000, 0.005, 360)).toBeCloseTo(1798.65, 2);
});
```
