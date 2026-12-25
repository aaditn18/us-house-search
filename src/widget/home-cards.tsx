import { useState } from "react";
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
      <p className="count">{result.summary}</p>
      <ul className="carousel" aria-label="Homes">
        {result.homes.map((home) => (
          // The server keeps one Home per property, so a RentCast id is unique within a result.
          <HomeCard key={home.id} home={home} />
        ))}
      </ul>
    </section>
  );
}

function HomeCard({ home: { status, price, beds, baths, squareFeet, address, mapUrl, matchReasons } }: { home: Home }) {
  // A map that fails to load (maps off, Geoapify down, a blocked request) gives way to the street address.
  const [mapFailed, setMapFailed] = useState(false);
  const showMap = mapUrl !== null && !mapFailed;
  return (
    <li className="card">
      <div className="tile">
        {showMap ? (
          <>
            <img src={mapUrl} alt={`Map of ${address.line}`} onError={() => setMapFailed(true)} />
            {/* The map is centered on the Home, so the pin sits at its center. */}
            <span className="pin" aria-hidden="true" />
          </>
        ) : (
          <span className="street">{address.line}</span>
        )}
        <span className={`tag ${status}`}>{statusLabel[status]}</span>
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
