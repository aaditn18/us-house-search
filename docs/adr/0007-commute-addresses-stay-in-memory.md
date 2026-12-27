# Commute addresses and their travel times stay in memory

An address in a **Commute Location** is personal, such as someone's office. So the address, its coordinates and the
travel times to it are kept in the server's memory only, for 24 hours like **Chat Memory**, and never reach a log or a
file. This is a deliberate exception to the rule in `CLAUDE.md` that every live response is saved to `.cache/api/`. A
restart costs about one Geoapify and one OpenRouteService request per address, which their daily limits (3,000 credits
and 500 requests) easily allow.

## Considered Options

- Save them to disk like every other response: no repeated requests, but the geocoding URL holds the address itself.
- Save only travel times, keyed by rounded coordinates: fewer requests after a restart, but a file would still say
  roughly where someone works.

## Consequences

- Geoapify receives the address, with nothing that says whose it is. OpenRouteService receives coordinates only, never
  the address, its name or anything about the person, as its terms require.
- Lists of **Everyday Places** are not personal, so they are saved to disk as usual.
