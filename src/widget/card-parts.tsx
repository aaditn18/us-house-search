import { useRef, useState } from "react";
import { statusLabels } from "../homes/criteria.ts";
import { HANDOFF_LABEL } from "../homes/handoff.ts";
import type { Home } from "../homes/home.ts";

// The parts a Home shows the same way on its Home Card and in the Quick Look.

export const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const count = new Intl.NumberFormat("en-US");

// "3 bd", or "bd unknown" when the data has no value: the card never guesses or hides a gap.
function fact(value: number | null, unit: string): string {
  return value === null ? `${unit} unknown` : `${count.format(value)} ${unit}`;
}

/** "3 bd · 2 ba · 1,740 sq ft"; a bare lot says what it is instead of three unknowns. */
export function facts({ propertyType, beds, baths, squareFeet }: Home): string {
  if (propertyType === "land" && beds === null && baths === null && squareFeet === null) return "Land";
  return [fact(beds, "bd"), fact(baths, "ba"), fact(squareFeet, "sq ft")].join(" · ");
}

/** "$579,000", or "$1,450/mo" for a rent. */
export function priceText({ price }: Pick<Home, "price">): string {
  return `${dollars.format(price.dollars)}${price.per === "month" ? "/mo" : ""}`;
}

/** The address on one line, such as "4217 Berkman Dr, Austin, TX 78723". */
export function fullAddress({ address }: Home): string {
  return `${address.line}, ${address.city}, ${address.state} ${address.zip}`;
}

/**
 * The Home's picture, its Status and match tags over it: its photo when it has one, otherwise its map with a pin at its
 * center, otherwise its street; each one that fails to load gives way to the next. A sharper map, such as the Quick
 * Look's, loads out of sight and takes over once it has loaded, so the picture never sits empty while it is drawn; if
 * it fails, the first map stays.
 */
export function HomePicture({
  home,
  mapUrl,
  sharperUrl = null,
  photoUrl = home.photoUrl,
  photoAlt = `Photo of ${home.address.line}`,
}: {
  home: Home;
  mapUrl: string | null;
  sharperUrl?: string | null;
  /** The photo to show first; null shows the map. The Home's first photo, once one was found, by default. */
  photoUrl?: string | null;
  photoAlt?: string;
}) {
  const { line } = home.address;
  // Every picture that failed to load (maps off, Geoapify down, a blocked or removed photo), by its address.
  const [failed, setFailed] = useState<string[]>([]);
  // The sharper map that has loaded, by its address, so a new one starts out of sight again.
  const [loaded, setLoaded] = useState<string | null>(null);
  const fail = (url: string) => setFailed((known) => [...known, url]);
  const usable = (url: string | null): url is string => url !== null && !failed.includes(url);
  const photo = usable(photoUrl) ? photoUrl : null;
  const sharp = photo === null && usable(sharperUrl) && loaded === sharperUrl;
  const map = sharp ? sharperUrl : usable(mapUrl) ? mapUrl : null;
  const pending = photo === null && !sharp && usable(sharperUrl) ? sharperUrl : null;
  return (
    <div className="tile">
      {photo !== null ? (
        <img key={photo} src={photo} alt={photoAlt} draggable={false} onError={() => fail(photo)} />
      ) : map !== null ? (
        <>
          <img key={map} src={map} alt={`Map of ${line}`} onError={() => fail(map)} />
          {/* The map is centered on the Home, so the pin sits at its center. */}
          <span className="pin" aria-hidden="true" />
        </>
      ) : (
        <span className="street">{line}</span>
      )}
      {pending !== null && (
        <img className="sharper" src={pending} alt="" onLoad={() => setLoaded(pending)} onError={() => fail(pending)} />
      )}
      <span className="tags">
        <span className={`tag ${home.status}`}>{statusLabels[home.status]}</span>
        {home.similar ? <span className="tag similar">Similar</span> : <span className="tag match">Good match</span>}
      </span>
    </div>
  );
}

/** The Home's Match Reasons, one per line, with misses and unknown facts set apart. */
export function MatchReasons({ reasons, label }: { reasons: string[]; label?: string }) {
  return (
    <ul className="reasons" aria-label={label}>
      {reasons.map((reason) => (
        <li key={reason} className={reasonKind(reason)}>
          {/* The mark alone takes the accent, as the mockup's ticks do; every mark is one character. */}
          <span className="mark">{reason.slice(0, 1)}</span>
          {reason.slice(1)}
        </li>
      ))}
    </ul>
  );
}

// Each Match Reason starts with its mark (see matchReasons in match-homes.ts): ✓ met, ✗ missed, ? unknown.
function reasonKind(reason: string): "met" | "missed" | "unknown" {
  if (reason.startsWith("✗")) return "missed";
  return reason.startsWith("?") ? "unknown" : "met";
}

/** The Home's one Handoff button, which opens its own page on the Handoff Target in the person's browser. */
export function HandoffButton({ home, onOpenLink }: { home: Home; onOpenLink: (url: string) => Promise<void> }) {
  return (
    <button
      type="button"
      className="handoff"
      aria-label={`${HANDOFF_LABEL}, ${fullAddress(home)}`}
      // A refused link leaves the card as it was: the person can press it again.
      onClick={() =>
        void onOpenLink(home.detailsUrl).catch((error: unknown) =>
          console.error("Opening the Home's link failed:", error),
        )
      }
    >
      {HANDOFF_LABEL}
    </button>
  );
}

/**
 * One chat message at a time, for the search bar and the Quick Look's questions: a press while one is sending does
 * nothing, and `failed` says ChatGPT refused the last one. Nothing resends it by itself.
 */
export function useSendOnce(what: string): { failed: boolean; sendOnce: (send: () => Promise<void>) => void } {
  const [failed, setFailed] = useState(false);
  // A ref, since two presses can both come before a render.
  const sending = useRef(false);
  const sendOnce = (send: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    setFailed(false);
    send()
      .catch((error: unknown) => {
        console.error(`Sending ${what} to the chat failed:`, error);
        setFailed(true);
      })
      .finally(() => {
        sending.current = false;
      });
  };
  return { failed, sendOnce };
}
