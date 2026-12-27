// Prototype for spike #69 (UI question: does a Quick Look with SerpApi's photos look and work right in ChatGPT's side
// panel, and which link call skips ChatGPT's dialog?). Throwaway, on prototype/open-one-home only.
import { useEffect, useState } from "react";
import type { Home } from "../homes/home.ts";
import type { Host } from "./host.ts";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

type Opened = {
  recorded: boolean;
  photos: string[];
  description: string | null;
  schools: { name: string; rating: number | null; distance: number | null }[];
};

export const fullAddress = ({ address }: Home) => `${address.line}, ${address.city}, ${address.state} ${address.zip}`;

/** Zillow's address route, as the Chrome test opened it: `2006-De-Verne-St-Austin-TX-78704_rb`. */
export function zillowLink({ address }: Home): string {
  const words = `${address.line} ${address.city} ${address.state} ${address.zip}`.replace(/[,#]/g, " ").trim();
  return `https://www.zillow.com/homes/${words.split(/\s+/).join("-")}_rb/`;
}

const price = ({ price }: Home) => `${dollars.format(price.dollars)}${price.per === "month" ? "/mo" : ""}`;
const facts = ({ beds, baths, squareFeet }: Home) =>
  [`${beds ?? "?"} bd`, `${baths ?? "?"} ba`, `${squareFeet ?? "?"} sq ft`].join(" · ");

/** Both link calls side by side, each saying how it ended, so a hand check can compare them. */
export function LinkButtons({ home, host }: { home: Home; host: Host }) {
  const [result, setResult] = useState<string | null>(null);
  const open = (name: "openLink" | "openExternal") => (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    const call = host[name];
    const url = zillowLink(home);
    console.info("prototype link", name, url);
    if (!call) return setResult(`${name}: not available`);
    call(url).then(
      () => setResult(`${name}: resolved`),
      (error: unknown) => setResult(`${name}: ${String(error)}`),
    );
  };
  return (
    <div className="proto-links">
      <button type="button" onClick={open("openLink")}>
        See property on Zillow (openLink)
      </button>
      <button type="button" onClick={open("openExternal")}>
        See property on Zillow (openExternal)
      </button>
      {result && <p className="proto-result">{result}</p>}
    </div>
  );
}

export function QuickLook({
  homes,
  at,
  onAt,
  onBack,
  host,
}: {
  homes: Home[];
  at: number;
  onAt: (at: number) => void;
  onBack: () => void;
  host: Host;
}) {
  const home = homes[at] as Home;
  const [opened, setOpened] = useState<Opened | null>(null);
  const [photo, setPhoto] = useState(0);
  const [tab, setTab] = useState<"photos" | "map">("photos");
  useEffect(() => {
    setOpened(null);
    setPhoto(0);
    setTab("photos");
    host
      .callServerTool("prototype_open_home", { address: fullAddress(home) })
      .then(({ structuredContent }) => setOpened(structuredContent as Opened))
      .catch((error: unknown) => console.error("prototype_open_home failed:", error));
  }, [home, host]);
  const photos = opened?.photos ?? [];
  const showPhotos = tab === "photos" && photos.length > 0;
  return (
    <section className="proto-look">
      <ul className="proto-list" aria-label="Homes">
        {homes.map((each, index) => (
          <li key={each.id}>
            <button
              type="button"
              className={index === at ? "proto-compact open" : "proto-compact"}
              onClick={() => onAt(index)}
            >
              {each.mapUrl && <img src={each.mapUrl} alt="" />}
              <span>
                <strong>{price(each)}</strong>
                <br />
                {facts(each)}
                <br />
                {each.address.line}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <article className="proto-home">
        <div className="proto-bar">
          <button type="button" onClick={onBack}>
            ← Back to results
          </button>
          <span>
            <button type="button" disabled={at === 0} onClick={() => onAt(at - 1)}>
              ‹
            </button>{" "}
            Home {at + 1} of {homes.length}{" "}
            <button type="button" disabled={at === homes.length - 1} onClick={() => onAt(at + 1)}>
              ›
            </button>
          </span>
        </div>
        <div className="proto-picture">
          {showPhotos ? (
            <img src={photos[photo]} alt={`${fullAddress(home)}, ${photo + 1} of ${photos.length}`} />
          ) : home.mapUrl ? (
            <img src={home.mapUrl} alt={`Map of ${home.address.line}`} />
          ) : (
            <span>{home.address.line}</span>
          )}
          {showPhotos && (
            <>
              <button
                type="button"
                className="proto-prev"
                onClick={() => setPhoto((photo - 1 + photos.length) % photos.length)}
              >
                ‹
              </button>
              <button type="button" className="proto-next" onClick={() => setPhoto((photo + 1) % photos.length)}>
                ›
              </button>
              <span className="proto-count">
                {photo + 1} / {photos.length}
              </span>
            </>
          )}
        </div>
        {photos.length > 0 && (
          <p className="proto-tabs">
            <button type="button" aria-pressed={tab === "photos"} onClick={() => setTab("photos")}>
              Photos
            </button>
            <button type="button" aria-pressed={tab === "map"} onClick={() => setTab("map")}>
              Map
            </button>
          </p>
        )}
        <p className="proto-status">
          {home.status === "forSale" ? "For sale" : "For rent"}
          {home.listedDate && ` · Listed ${home.listedDate.slice(0, 10)}`}
          {opened && !opened.recorded && " · no recorded photos for this Home"}
        </p>
        <h2 className="proto-price">{price(home)}</h2>
        <p>{fullAddress(home)}</p>
        <p>{facts(home)}</p>
        {home.matchReasons.length > 0 && (
          <>
            <h3>Why it matched</h3>
            <ul>
              {home.matchReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </>
        )}
        <LinkButtons home={home} host={host} />
        {opened?.description && (
          <>
            <h3>From Zillow</h3>
            <p>{opened.description}</p>
            <ul>
              {opened.schools.map(({ name, rating, distance }) => (
                <li key={name}>
                  {name}: rated {rating ?? "?"}/10, {distance ?? "?"} mi
                </li>
              ))}
            </ul>
          </>
        )}
      </article>
    </section>
  );
}

export const prototypeCss = `
.proto-look { display: grid; grid-template-columns: minmax(200px, 30%) minmax(0, 1fr); gap: 16px; }
.proto-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; align-content: start; }
.proto-compact { display: grid; grid-template-columns: 72px 1fr; gap: 8px; width: 100%; padding: 6px; text-align: left;
  font: inherit; font-size: 13px; color: inherit; background: var(--surface); border: 1px solid var(--line);
  border-radius: 10px; cursor: pointer; }
.proto-compact.open { border-color: var(--accent); background: var(--tint); }
.proto-compact img { width: 72px; height: 56px; object-fit: cover; border-radius: 6px; }
.proto-bar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.proto-picture { position: relative; display: grid; place-items: center; aspect-ratio: 4 / 3; overflow: hidden;
  background: var(--tint); border-radius: 12px; }
.proto-picture img { width: 100%; height: 100%; object-fit: cover; }
.proto-prev, .proto-next { position: absolute; top: 50%; padding: 6px 12px; font-size: 20px; border-radius: 999px;
  border: 0; background: rgb(0 0 0 / 0.5); color: white; cursor: pointer; }
.proto-prev { left: 8px; } .proto-next { right: 8px; }
.proto-count { position: absolute; bottom: 8px; right: 8px; padding: 2px 8px; border-radius: 999px;
  background: rgb(0 0 0 / 0.6); color: white; font-size: 12px; }
.proto-tabs { display: flex; gap: 6px; }
.proto-tabs [aria-pressed="true"] { border-color: var(--accent); }
.proto-price { margin: 4px 0; font-size: 26px; }
.proto-links { display: grid; gap: 6px; margin: 12px 0; }
.proto-links button { padding: 8px; border-radius: 8px; border: 1px solid var(--accent); background: var(--tint);
  color: inherit; font: inherit; cursor: pointer; }
.proto-result { margin: 0; font-size: 12px; color: var(--muted); }
.card .proto-links { margin: 8px 0 0; }
@media (max-width: 720px) { .proto-look { grid-template-columns: 1fr; } .proto-list { display: none; } }
`;
