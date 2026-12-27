import { useEffect, useRef, useState } from "react";
import { capitalized, typeNames } from "../homes/criteria.ts";
import type { Home, HomeFacts, ListingEvent, OpenHome, ZillowListing } from "../homes/home.ts";
import type { FromZillow } from "../photos/from-zillow.ts";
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
// How long a Home stays open before its listing photos are asked for: longer than a press of the arrows, short enough
// that the photos still come about as the person looks.
const PHOTO_DWELL_MS = 500;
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
  listings,
  loadListing,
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
  /** Each opened Home's photos and From Zillow facts, by its id, once zillow_listing has answered. */
  listings: Record<string, ZillowListing>;
  /** Asks zillow_listing about one Home; the widget asks each Home at most once. */
  loadListing: (home: Home) => void;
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
  // Photos cost a SerpApi request, so they are asked for only once a Home has stayed open, never for one an arrow
  // steps past (spec #68, Plan Changes); the facts above come at once.
  const listing = listings[home.id];
  useEffect(() => {
    if (listing !== undefined) return;
    const asking = setTimeout(() => loadListing(home), PHOTO_DWELL_MS);
    return () => clearTimeout(asking);
  }, [home, listing, loadListing]);
  const fromZillow = listing?.fromZillow ?? null;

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
        {/* Keyed by Home, so a picture that failed for one never hides another's, and each opens on its first photo. */}
        <Picture
          key={`picture ${home.id}`}
          home={home}
          sharperUrl={answer && answer !== "failed" ? answer.mapUrl : null}
          photos={listing?.photos ?? []}
        />
        <p className="listed">{listedWords(home)}</p>
        <p className="price">{priceText(home)}</p>
        <h3 key={`heading ${home.id}`} id="open-home-heading" ref={headingRef} tabIndex={-1}>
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
          <Facts home={home} facts={answer.facts} hoaFromZillow={fromZillow?.hoaFee != null} />
        )}
        <HandoffButton home={home} onOpenLink={onOpenLink} />
        {fromZillow && <FromZillowSection facts={fromZillow} />}
        <p className="source">
          {fromZillow ? "Listing data from RentCast and Zillow." : "Listing data from RentCast."}
        </p>
      </article>
    </div>
  );
}

// A drag at least this far across the gallery is a swipe to the next or previous photo; less is a tap.
const SWIPE_PX = 40;

/**
 * The open Home's picture: its map, or once zillow_listing has found its listing photos, a gallery of them with a Map
 * switch (ADR 0006). The gallery remembers its photo while the map shows.
 */
function Picture({ home, sharperUrl, photos }: { home: Home; sharperUrl: string | null; photos: string[] }) {
  const [tab, setTab] = useState<"photos" | "map">("photos");
  const [at, setAt] = useState(0);
  const start = useRef<number | null>(null);
  const map = <HomePicture home={home} mapUrl={home.mapUrl} sharperUrl={sharperUrl} photoUrl={null} />;
  if (photos.length === 0) return map;
  const { line } = home.address;
  // Past either end comes the other.
  const step = (by: number) => setAt((index) => (index + by + photos.length) % photos.length);
  return (
    <div className="picture">
      {/* Two toggle buttons rather than tabs, so each is one Tab stop that Enter or Space presses. */}
      <fieldset className="picture-switch" aria-label="Picture">
        {(["photos", "map"] as const).map((name) => (
          <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>
            {name === "photos" ? "Photos" : "Map"}
          </button>
        ))}
      </fieldset>
      {tab === "map" ? (
        map
      ) : (
        // A swipe is read from pointer events, so a touch, a pen or a mouse drag all step.
        <section
          className="gallery"
          aria-roledescription="carousel"
          aria-label={`Photos of ${line}`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the group takes focus so its arrow keys step the photos.
          tabIndex={0}
          onKeyDown={(event) => {
            const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
            if (by === 0) return;
            event.preventDefault();
            step(by);
          }}
          onPointerDown={(event) => {
            start.current = event.clientX;
          }}
          onPointerUp={(event) => {
            const moved = start.current === null ? 0 : event.clientX - start.current;
            start.current = null;
            if (Math.abs(moved) >= SWIPE_PX) step(moved < 0 ? 1 : -1);
          }}
          onPointerCancel={() => {
            start.current = null;
          }}
        >
          {/* Keyed by photo, so one that failed gives way to the map for itself alone. */}
          <HomePicture
            key={photos[at]}
            home={home}
            mapUrl={home.mapUrl}
            photoUrl={photos[at] ?? null}
            photoAlt={`Photo ${count.format(at + 1)} of ${count.format(photos.length)} of ${line}`}
          />
          <button type="button" className="photo-step previous" aria-label="Previous photo" onClick={() => step(-1)}>
            ‹
          </button>
          <button type="button" className="photo-step next" aria-label="Next photo" onClick={() => step(1)}>
            ›
          </button>
          <span className="counter" aria-live="polite">
            {count.format(at + 1)} / {count.format(photos.length)}
          </span>
        </section>
      )}
    </div>
  );
}

// A compact card's picture: its first photo, else its map, else the tint alone, since the street sits beside it.
function Thumb({ home }: { home: Home }) {
  const [failed, setFailed] = useState<string[]>([]);
  const shown = [home.photoUrl, home.mapUrl].find((url) => url !== null && !failed.includes(url));
  return (
    <span className="thumb">
      {shown && (
        <img key={shown} src={shown} alt="" loading="lazy" onError={() => setFailed((known) => [...known, shown])} />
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
function Facts({ home, facts: known, hoaFromZillow }: { home: Home; facts: HomeFacts; hoaFromZillow: boolean }) {
  const perMonth = home.price.per === "month";
  const perFoot = known.pricePerSquareFoot;
  const mls = [known.mlsName, known.mlsNumber && `#${known.mlsNumber}`].filter(Boolean).join(" ");
  const type = home.propertyType && typeNames[home.propertyType];
  // RentCast's history is newest first, so its first event is where the Listing stands.
  const latest = known.history?.[0];
  const grid: [string, string][] = [
    ["Property type", type ? capitalized(type) : unknown],
    ["Year built", known.yearBuilt === null ? unknown : String(known.yearBuilt)],
    ["Lot size", known.lotSize === null ? unknown : `${count.format(known.lotSize)} sq ft`],
    // An HOA fee only Zillow has shows From Zillow, so the grid doesn't call it unknown beside it.
    ...(hoaFromZillow
      ? []
      : [["HOA fee", known.hoaFee === null ? unknown : `${dollars.format(known.hoaFee)}/mo`] as [string, string]]),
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
      {/* Only the newest listing event, the Listing's status now (the owner's decision during #72); the whole history
          stays in open_home's answer for the "From Zillow" price history (#73). */}
      <section className="history" aria-labelledby="listing-status">
        <h4 id="listing-status">Listing status</h4>
        {latest ? (
          <p className="status-line">
            <span>{day.format(Date.parse(`${latest.date}T00:00:00Z`))}</span>
            <span>{eventWords(latest)}</span>
            <span>{historyPrice(latest)}</span>
          </p>
        ) : (
          <p>{unknown}</p>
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

/**
 * What Zillow adds to RentCast's facts, through SerpApi (ADR 0006): only what RentCast lacks, as the server's one rule
 * works it out, so nothing here repeats the fact grid or the listing status. It shows only when it holds something.
 */
function FromZillowSection({ facts: zillow }: { facts: FromZillow }) {
  return (
    <section className="from-zillow" aria-labelledby="from-zillow">
      <h4 id="from-zillow">From Zillow</h4>
      {zillow.description && <p className="description">{zillow.description}</p>}
      {zillow.hoaFee !== null && (
        <dl className="fact-grid">
          <div>
            <dt>HOA fee</dt>
            <dd>{`${dollars.format(zillow.hoaFee)}/mo`}</dd>
          </div>
        </dl>
      )}
      <Rows
        name="Schools"
        rows={zillow.schools.map(({ name, rating, distanceMiles }) => [
          name,
          [rating === null ? "rating unknown" : `${rating}/10`, distanceMiles !== null && `${distanceMiles} mi`]
            .filter(Boolean)
            .join(" · "),
        ])}
      />
      <Rows
        name="Tax history"
        rows={zillow.taxHistory.map(({ year, taxPaid, value }) => [
          String(year),
          `${taxPaid === null ? "tax unknown" : `${dollars.format(taxPaid)} tax`} · ${
            value === null ? "value unknown" : `${dollars.format(value)} assessed`
          }`,
        ])}
      />
      <Rows
        name="Price history"
        rows={zillow.priceHistory.map(({ date, event, price }) => [
          day.format(Date.parse(`${date}T00:00:00Z`)),
          event,
          price === null ? "price unknown" : dollars.format(price),
        ])}
      />
    </section>
  );
}

// One titled list of the From Zillow section, left out when it is empty.
function Rows({ name, rows }: { name: string; rows: string[][] }) {
  if (rows.length === 0) return null;
  const id = `zillow-${name.toLowerCase().replace(/ /g, "-")}`;
  return (
    <>
      <h5 id={id}>{name}</h5>
      <ul className="zillow-rows" aria-labelledby={id}>
        {rows.map((cells) => (
          <li key={cells.join(" ")}>
            {cells.map((cell, index) => (
              // The cells of one row never reorder, so their place is their identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed columns
              <span key={index}>{cell}</span>
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}
