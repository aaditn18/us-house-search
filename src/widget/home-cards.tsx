import type { SearchResult } from "../homes/home.ts";

/** The inline list of Homes from one search_homes result. */
export function HomeCards({ result }: { result: SearchResult }) {
  return (
    <section>
      <p>{result.homes.length} sample homes</p>
      <ul>
        {result.homes.map(({ id, address }) => (
          <li key={id}>
            {address.line}, {address.city}, {address.state} {address.zip}
          </li>
        ))}
      </ul>
    </section>
  );
}
