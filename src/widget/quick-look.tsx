import { useEffect, useRef, useState } from "react";
import { capitalized, typeNames } from "../homes/criteria.ts";
import type { Home, HomeFacts, ListingEvent, OpenHome } from "../homes/home.ts";
import {
  count,
  dollars,
  facts,
  fullAddress,
  HandoffButton,
  HomePicture,
  MatchReasons,
  priceText,
} from "./card-parts.tsx";

const DAY_MS = 24 * 60 * 60 * 1000;
// Below about 720 px the side panel is too narrow for the list beside the open Home (spec #68).
const NARROW = "(max-width: 719px)";
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const cents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** Whether the widget is too narrow for the compact list, following the side panel as it is resized. */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const changed = () => setNarrow(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, []);
  return narrow;
}

/**
 * The Quick Look (GLOSSARY.md): the open Home beside a compact list of the search's Homes. It asks open_home for each
 * Home's facts and its larger map as the Home opens; until the larger map has loaded, the card's stands in.
 */
export function QuickLook({
  homes,
  open,
  onOpen,
  onBack,
  load,
  onOpenLink,
}: {
  /** The search's Homes in the grid's order: the Matches, then the Similar Homes. */
  homes: Home[];
  /** Where the open Home sits in homes. */
  open: number;
  onOpen: (index: number) => void;
  onBack: () => void;
  /** open_home's answer for one Home, or null when it failed. */
  load: (home: Home) => Promise<OpenHome | null>;
  onOpenLink: (url: string) => Promise<void>;
}) {
  const narrow = useNarrow();
  // Every Home opened since the Quick Look opened, so stepping back to one never asks again.
  const [answers, setAnswers] = useState<Record<string, OpenHome | "failed">>({});
  const asked = useRef(new Set<string>());
  // The Home is always in homes: the panel opens only an index it shows, and a new result closes the Quick Look.
  const home = homes[open] as Home;
  useEffect(() => {
    if (asked.current.has(home.id)) return;
    asked.current.add(home.id);
    // Kept by id, so an answer that lands after an arrow stepped on is ready when the person steps back.
    void load(home).then((answer) => {
      // A failure is asked once more on the person's next visit to the Home, never in a loop.
      if (!answer) asked.current.delete(home.id);
      setAnswers((known) => ({ ...known, [home.id]: answer ?? "failed" }));
    });
  }, [home, load]);
  const answer = answers[home.id];

  // Focus lands on the heading when a Home opens from a card, never when an arrow steps, which keeps its own focus.
  // The heading is keyed by its Home, so this runs as each new one mounts.
  const heading = useRef<HTMLHeadingElement | null>(null);
  const focusHeading = useRef(true);
  const headingRef = (node: HTMLHeadingElement | null) => {
    heading.current = node;
    if (!node || !focusHeading.current) return;
    focusHeading.current = false;
    node.focus();
  };
  const openFromList = (index: number) => {
    if (index === open) return heading.current?.focus();
    focusHeading.current = true;
    onOpen(index);
  };
  // Not disabled at the ends, which would drop keyboard focus from the arrow.
  const step = (by: number) => {
    const next = open + by;
    if (next >= 0 && next < homes.length) onOpen(next);
  };

  return (
    <div className={`quick-look${narrow ? " narrow" : ""}`}>
      {!narrow && (
        <ul className="compact" aria-label="Homes in this search">
          {homes.map((listed, index) => (
            <li key={listed.id}>
              <button
                type="button"
                aria-current={index === open ? "true" : undefined}
                onClick={() => openFromList(index)}
              >
                <Thumb home={listed} />
                <span className="compact-body">
                  <span className="compact-price">{priceText(listed)}</span>
                  <span>{facts(listed)}</span>
                  <span className="compact-street">{listed.address.line}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <article aria-labelledby="open-home-heading">
        <div className="look-bar">
          <button type="button" className="back" onClick={onBack}>
            <span aria-hidden="true">‹</span> Back to results
          </button>
          <span className="position">
            Home {count.format(open + 1)} of {count.format(homes.length)}
          </span>
          <button
            type="button"
            className="arrow"
            aria-label="Previous home"
            aria-disabled={open === 0}
            onClick={() => step(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            className="arrow"
            aria-label="Next home"
            aria-disabled={open === homes.length - 1}
            onClick={() => step(1)}
          >
            ›
          </button>
        </div>
        {/* Keyed by Home, so a map that failed for one never hides another's. */}
        <HomePicture
          key={home.id}
          home={home}
          mapUrl={home.mapUrl}
          sharperUrl={answer && answer !== "failed" ? answer.mapUrl : null}
        />
        <p className="listed">{listedWords(home)}</p>
        <p className="price">{priceText(home)}</p>
        <h3 key={home.id} id="open-home-heading" ref={headingRef} tabIndex={-1}>
          {fullAddress(home)}
        </h3>
        <p className="facts">{facts(home)}</p>
        {home.matchReasons.length > 0 && (
          <section className="matched" aria-labelledby="why-it-matched">
            <h4 id="why-it-matched">Why it matched</h4>
            <MatchReasons reasons={home.matchReasons} />
          </section>
        )}
        {answer === undefined ? (
          <p className="loading" role="status">
            Loading this home's facts…
          </p>
        ) : answer === "failed" ? (
          <p className="loading">Couldn't load this home's facts.</p>
        ) : (
          <Facts home={home} facts={answer.facts} />
        )}
        <HandoffButton home={home} onOpenLink={onOpenLink} />
        <p className="source">Listing data from RentCast.</p>
      </article>
    </div>
  );
}

// A compact card's picture: the card's map, or the tint alone when there is none, since the street sits beside it.
function Thumb({ home }: { home: Home }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="thumb">
      {home.mapUrl !== null && !failed && (
        <img src={home.mapUrl} alt="" loading="lazy" onError={() => setFailed(true)} />
      )}
    </span>
  );
}

// "Listed 12 days ago", from the Home's listed date and today.
function listedWords({ listedDate }: Home): string {
  if (listedDate === null) return "Listed date unknown";
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(listedDate)) / DAY_MS));
  if (days === 0) return "Listed today";
  return `Listed ${count.format(days)} ${days === 1 ? "day" : "days"} ago`;
}

const unknown = "unknown";

// The fact grid and the listing history, each gap shown as unknown (VISION.md, Principles: "Honest about gaps").
function Facts({ home, facts: known }: { home: Home; facts: HomeFacts }) {
  const perMonth = home.price.per === "month";
  const perFoot = known.pricePerSquareFoot;
  const mls = [known.mlsName, known.mlsNumber && `#${known.mlsNumber}`].filter(Boolean).join(" ");
  const type = home.propertyType && typeNames[home.propertyType];
  const grid: [string, string][] = [
    ["Property type", type ? capitalized(type) : unknown],
    ["Year built", known.yearBuilt === null ? unknown : String(known.yearBuilt)],
    ["Lot size", known.lotSize === null ? unknown : `${count.format(known.lotSize)} sq ft`],
    ["HOA fee", known.hoaFee === null ? unknown : `${dollars.format(known.hoaFee)}/mo`],
    // A rent per square foot is a few dollars a month, so it keeps its cents.
    [
      "Price per sq ft",
      perFoot === null ? unknown : perMonth ? `${cents.format(perFoot)}/mo` : dollars.format(perFoot),
    ],
    ["Days on market", known.daysOnMarket === null ? unknown : count.format(known.daysOnMarket)],
    ["MLS", mls || unknown],
    ["County", known.county ?? unknown],
  ];
  return (
    <>
      <dl className="fact-grid">
        {grid.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <section className="history" aria-labelledby="listing-history">
        <h4 id="listing-history">Listing history</h4>
        {known.history === null ? (
          <p>{unknown}</p>
        ) : (
          <ul>
            {known.history.map((event) => (
              <li key={`${event.date} ${event.event}`}>
                <span>{day.format(Date.parse(`${event.date}T00:00:00Z`))}</span>
                <span>{eventWords(event)}</span>
                <span>{historyPrice(event)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

// RentCast's two event names in the panel's words; any other as RentCast gives it.
function eventWords({ event }: ListingEvent): string {
  if (event === "Sale Listing") return "Listed for sale";
  return event === "Rental Listing" ? "Listed for rent" : event;
}

// "$250,000", "$1,300/mo" for a rental, and when it came off the market.
function historyPrice({ event, price, removedDate }: ListingEvent): string {
  const amount =
    price === null ? "price unknown" : `${dollars.format(price)}${event === "Rental Listing" ? "/mo" : ""}`;
  return removedDate === null ? amount : `${amount} · off market ${day.format(Date.parse(removedDate))}`;
}
