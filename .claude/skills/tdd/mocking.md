# Mocking rules for `vitest`

Mock only at system boundaries, and keep every module in `src/` real in tests.

## Where mocks belong

| Mock it | Keep it real |
|---|---|
| External APIs, such as a listings data provider or a geocoder | Your own modules in `src/` |
| Time, with `vi.useFakeTimers()`, and randomness | Internal collaborators |
| The filesystem, only when a temp directory will not do | Anything this repo controls |

## Injected dependencies

Pass an external client in, so a test can hand over a fake:

```typescript
// Easy to fake: the client is a parameter
function findHomes(criteria: Criteria, listings: ListingsClient) {
  return listings.search(criteria);
}

// Hard to fake: the client is built inside
function findHomes(criteria: Criteria) {
  const listings = new ProviderClient(process.env.PROVIDER_KEY);
  return listings.search(criteria);
}
```

## SDK-style ports

Give each external operation its own function, so each fake returns one shape:

```typescript
// GOOD: one function per operation
const listings = {
  search: (criteria: Criteria) => get("/listings", criteria),
  byId: (id: string) => get(`/listings/${id}`),
};

// BAD: one generic fetcher forces branching logic into every fake
const listings = { fetch: (path: string, init?: RequestInit) => fetch(path, init) };
```

Per-operation functions make each test show which endpoints it exercises, and they keep type safety per endpoint.
