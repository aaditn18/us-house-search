import type { Home, SearchResult, Status } from "../homes/home.ts";

const statusLabel: Record<Status, string> = { forSale: "For sale", forRent: "For rent" };
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const count = new Intl.NumberFormat("en-US");

// "3 bd", or "bd unknown" when the data has no value: the card never guesses or hides a gap.
function fact(value: number | null, unit: string): string {
  return value === null ? `${unit} unknown` : `${count.format(value)} ${unit}`;
}

/** The inline carousel of Home Cards from one search_homes result. */
export function HomeCards({ result }: { result: SearchResult }) {
  return (
    <section className="home-cards">
      <p className="count">{result.homes.length} sample homes</p>
      <ul className="carousel" aria-label="Homes">
        {result.homes.map((home) => (
          // One property can be listed both for sale and for rent under the same RentCast id.
          <HomeCard key={`${home.status}:${home.id}`} home={home} />
        ))}
      </ul>
    </section>
  );
}

function HomeCard({ home: { status, price, beds, baths, squareFeet, address, matchReasons } }: { home: Home }) {
  return (
    <li className="card">
      {/* shortcut: a house icon stands in for the photo, until roadmap #3 shows a map of the Home's location. */}
      <div className="tile">
        <span className={`tag ${status}`}>{statusLabel[status]}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 11 12 3l9 8v10h-6v-6H9v6H3z" />
        </svg>
      </div>
      <div className="body">
        <p className="price">
          {dollars.format(price.dollars)}
          {price.per === "month" ? "/mo" : ""}
        </p>
        <p className="facts">{[fact(beds, "bd"), fact(baths, "ba"), fact(squareFeet, "sq ft")].join(" · ")}</p>
        <p className="address">
          {address.line}, {address.city}, {address.state} {address.zip}
        </p>
        {matchReasons.length > 0 && (
          <ul className="reasons" aria-label="Why it matched">
            {matchReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
