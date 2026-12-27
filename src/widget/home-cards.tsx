import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  type Change,
  type Chip,
  chipSource,
  type RefinedSearch,
  statusLabels,
  withoutChip,
} from "../homes/criteria.ts";
import type { Home, SearchResult } from "../homes/home.ts";
import { PLACES } from "../homes/match-homes.ts";
import { CriteriaEditor, type EditorRow } from "./criteria-editor.tsx";
import type { Host } from "./host.ts";
import { LinkButtons, QuickLook } from "./quick-look-prototype.tsx";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const count = new Intl.NumberFormat("en-US");

// "3 bd", or "bd unknown" when the data has no value: the card never guesses or hides a gap.
function fact(value: number | null, unit: string): string {
  return value === null ? `${unit} unknown` : `${count.format(value)} ${unit}`;
}

// A bare lot has no beds, baths or square feet to show, so its card says what it is instead of three unknowns.
function facts({ propertyType, beds, baths, squareFeet }: Home): string {
  if (propertyType === "land" && beds === null && baths === null && squareFeet === null) return "Land";
  return [fact(beds, "bd"), fact(baths, "ba"), fact(squareFeet, "sq ft")].join(" · ");
}

const priorityName = {
  must: "required",
  nice: "bonus",
  unchecked: "not applied",
} satisfies Record<Chip["priority"], string>;

/** A Refinement in the Results Panel: the search it makes, and its Change, such as removed "3+ bd". */
export type PanelRefinement = RefinedSearch & { change: Change };

/** Where the Home Cards show: the Results Panel's grid in ChatGPT's side panel, or a carousel in the chat. */
export type Layout = "panel" | "carousel";

/** The Results Panel's region in ChatGPT's side panel, whatever it holds: a search's Home Cards or only a message. */
export function ResultsPanel({ children }: { children: ReactNode }) {
  return (
    <section className="home-cards panel" aria-label="Results panel">
      {children}
    </section>
  );
}

// The panel shows the first PLACES, the Homes the model can name, and each "Show more" adds as many; the carousel
// shows only those first ones.
const PAGE = PLACES;

// "38 matches", or "6 matches · 4 similar" when Similar Homes fill the places the Matches leave.
function countOf({ matches, similar }: SearchResult): string {
  const found = `${count.format(matches)} ${matches === 1 ? "match" : "matches"}`;
  return similar === 0 ? found : `${found} · ${count.format(similar)} similar`;
}

/**
 * The Home Cards from one search_homes result, as the Results Panel or as the inline carousel: the model-facing result
 * (structuredContent) gives the title, chips, lines and counts, and the full Homes come from the result's _meta, which
 * only the widget receives.
 */
export function HomeCards({
  result,
  homes,
  layout,
  onRefine,
  onSearch,
  draft = null,
  onDraft,
  refining = null,
  focusChips = false,
  host,
}: {
  /** Prototype (#69): for the Quick Look and the link buttons. */
  host?: Host;
  result: SearchResult;
  homes: Home[];
  layout: Layout;
  /** Sends the search bar's text to ChatGPT as the person's own message, so ChatGPT stays the one parser (ADR 0003). */
  onSearch?: (text: string) => Promise<void>;
  /** Text typed in the search bar and not sent, shown in place of the search's own words; null for those. */
  draft?: string | null;
  onDraft?: (text: string) => void;
  /** Runs a refinement of the Results Panel's search; without it, or in the carousel, the chips only show the search. */
  onRefine?: (refinement: PanelRefinement) => void;
  /** Where the last refinement stands: running, failed with the previous search still shown, or neither. */
  refining?: "updating" | "failed" | null;
  /** Whether the chips take keyboard focus as they show: after a Refinement, whose × went with the old search. */
  focusChips?: boolean;
}) {
  // Pages through the Homes the result already holds, so "Show more" needs no server call. A new result is a new
  // HomeCards (the Widget keys it), so it starts again at the first page.
  const [shown, setShown] = useState(PAGE);
  // Prototype (#69): the open Home's place in the list, or null for the grid.
  const [openAt, setOpenAt] = useState<number | null>(null);
  // Whether ChatGPT refused the search bar's last message; nothing resends it by itself.
  const [searchFailed, setSearchFailed] = useState(false);
  // One message at a time, so a double press never sends the search twice; a ref, since both presses can come before
  // a render.
  const sending = useRef(false);
  const visible = homes.slice(0, layout === "panel" ? shown : PAGE);
  // After "Show more", keyboard focus moves to the first card it added, so it is never lost when the button goes.
  const gridRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (shown > PAGE) (gridRef.current?.children[shown - PAGE] as HTMLElement | undefined)?.focus();
  }, [shown]);
  const chipsRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (focusChips) chipsRef.current?.focus();
  }, [focusChips]);
  // Only the Results Panel refines its search: an earlier search's carousel in the chat stays as it was.
  const search =
    layout === "panel" && onRefine && result.criteria
      ? { criteria: result.criteria, uncheckedRequests: result.uncheckedRequests }
      : null;
  // One Refinement at a time, so a slow answer never lands over a newer one.
  const refine = (refinement: PanelRefinement) => {
    if (refining !== "updating") onRefine?.(refinement);
  };
  // The Criteria Editor, open at a chip's row or at the top; closing hands focus back to what opened it. Like the ×, it
  // waits while a Refinement runs, whose answer would replace the search being edited.
  const [editorAt, setEditorAt] = useState<EditorRow | undefined>(undefined);
  const opener = useRef<HTMLElement | null>(null);
  const openEditor = (row: EditorRow, from: HTMLElement) => {
    if (refining === "updating") return;
    opener.current = from;
    setEditorAt(row);
  };
  const closeEditor = () => setEditorAt(undefined);
  // Only once the dialog is gone: while it is open the modal makes the panel inert, and focus can't land there.
  useEffect(() => {
    if (editorAt !== undefined || !opener.current) return;
    opener.current.focus();
    opener.current = null;
  }, [editorAt]);
  const rowOf = (label: string): EditorRow => {
    const source = search && chipSource(search, label);
    return source ? ("request" in source ? "unchecked" : source.field) : null;
  };
  const editor = search && editorAt !== undefined && (
    <CriteriaEditor
      search={search}
      at={editorAt}
      onClose={closeEditor}
      onApply={(edited, change) => {
        closeEditor();
        refine({ ...edited, change });
      }}
    />
  );
  const chips = result.chips.length > 0 && (
    // Focusable only from code, after a Refinement: it stays out of the Tab order.
    <ul ref={chipsRef} className="chips" aria-label="Criteria" tabIndex={-1}>
      {search && (
        <li className="chip all">
          <button
            type="button"
            className="open"
            aria-disabled={refining === "updating"}
            onClick={(event) => openEditor(null, event.currentTarget)}
          >
            All filters
          </button>
        </li>
      )}
      {result.chips.map(({ label, priority }) => {
        const without = search && withoutChip(search, label);
        return (
          <li key={label} className={`chip ${priority}`} aria-label={`${label}, ${priorityName[priority]}`}>
            {search ? (
              <button
                type="button"
                className="open"
                aria-disabled={refining === "updating"}
                onClick={(event) => openEditor(rowOf(label), event.currentTarget)}
              >
                {label}
              </button>
            ) : (
              label
            )}
            {without && (
              <button
                type="button"
                className="remove"
                aria-label={`Remove ${label}`}
                // One Refinement at a time, so a slow answer never lands over a newer one. Not disabled, which would drop
                // keyboard focus from the × while it runs.
                aria-disabled={refining === "updating"}
                onClick={() => refine({ ...without, change: { added: [], removed: [label], changed: [] } })}
              >
                ×
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
  const grid = homes.length > 0 && (
    <ul
      ref={gridRef}
      className={layout === "panel" ? `grid${refining === "updating" ? " dimmed" : ""}` : "carousel"}
      aria-label="Homes"
      aria-busy={refining === "updating"}
    >
      {visible.map((home) => (
        // The server keeps one Home per property, so a RentCast id is unique within a result.
        <HomeCard
          key={home.id}
          home={home}
          host={host}
          onOpen={layout === "panel" && host ? () => setOpenAt(homes.indexOf(home)) : undefined}
        />
      ))}
    </ul>
  );
  const days = result.updatedDaysAgo;
  const updated = days === null ? null : `Updated ${days} ${days === 1 ? "day" : "days"} ago`;

  if (layout === "carousel") {
    return (
      <section className="home-cards">
        {chips}
        <p className="summary">{result.summary}</p>
        {grid}
        {updated && <p className="updated">{updated}</p>}
      </section>
    );
  }
  // Nothing retries by itself: the previous search stays until the person refines again.
  const progress =
    refining === "updating" ? (
      <p className="updating" role="status">
        Updating…
      </p>
    ) : (
      refining === "failed" && (
        <p className="failed" role="alert">
          Couldn't update the search. Try again.
        </p>
      )
    );
  // The search bar, as the person's own chat message to ChatGPT, the one parser (ADR 0003).
  const searchBar = (
    <search>
      <form
        className="search"
        onSubmit={(event) => {
          event.preventDefault();
          const text = String(new FormData(event.currentTarget).get("query") ?? "").trim();
          if (!text || !onSearch || sending.current) return;
          sending.current = true;
          setSearchFailed(false);
          onSearch(text)
            .catch((error: unknown) => {
              console.error("Sending the search bar's text to the chat failed:", error);
              setSearchFailed(true);
            })
            .finally(() => {
              sending.current = false;
            });
        }}
      >
        <input
          type="search"
          name="query"
          aria-label="Search homes"
          defaultValue={draft ?? result.query}
          onChange={(event) => onDraft?.(event.currentTarget.value)}
        />
        <button type="submit">Search</button>
      </form>
      {searchFailed && (
        <p className="failed" role="alert">
          Couldn't send your search. Try again.
        </p>
      )}
    </search>
  );
  // A result with no Homes is only its message, such as "Which city?" or a city not cached yet, under the search bar
  // and its chips (the owner's decision in #55), so the person can retype there.
  if (homes.length === 0) {
    return (
      <ResultsPanel>
        {searchBar}
        {chips}
        {editor}
        {progress}
        <p className="summary">{result.summary}</p>
      </ResultsPanel>
    );
  }
  if (openAt !== null && host) {
    return (
      <ResultsPanel>
        <QuickLook homes={homes} at={openAt} onAt={setOpenAt} onBack={() => setOpenAt(null)} host={host} />
      </ResultsPanel>
    );
  }
  // The count line the model gets splits here: its count beside the title, the rest in the note under the grid.
  const note = [result.note, updated && `${updated}.`].filter((part) => part !== null).join(" ");
  return (
    <ResultsPanel>
      <header className="heading">
        {/* An answer from before titles existed, which ChatGPT may replay, has none. */}
        {result.title && <h2 className="title">{result.title}</h2>}
        <p className="count">{countOf(result)}</p>
      </header>
      {searchBar}
      {chips}
      {editor}
      {progress}
      {grid}
      {visible.length < homes.length ? (
        <button type="button" className="more" onClick={() => setShown(shown + PAGE)}>
          Show more
        </button>
      ) : (
        // The server sends only the first of many Matches, so past them only a narrower search can show the rest.
        result.matches > homes.length && (
          <p className="end">
            Showing {count.format(homes.length)} of {count.format(result.matches)} matches. Add a filter to narrow them
            down.
          </p>
        )
      )}
      {note && <p className="note">{note}</p>}
    </ResultsPanel>
  );
}

function HomeCard({ home, host, onOpen }: { home: Home; host?: Host | undefined; onOpen?: (() => void) | undefined }) {
  const { status, price, address, mapUrl, matchReasons, similar } = home;
  // A map that fails to load (maps off, Geoapify down, a blocked request) gives way to the street address.
  const [mapFailed, setMapFailed] = useState(false);
  const showMap = mapUrl !== null && !mapFailed;
  return (
    // Focusable only from code, for "Show more": it stays out of the Tab order.
    // biome-ignore lint/a11y/useKeyWithClickEvents: prototype (#69) only, a click opens the Quick Look.
    <li className="card" tabIndex={-1} onClick={onOpen} style={onOpen ? { cursor: "pointer" } : undefined}>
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
        <span className="tags">
          <span className={`tag ${status}`}>{statusLabels[status]}</span>
          {similar ? <span className="tag similar">Similar</span> : <span className="tag match">Good match</span>}
        </span>
      </div>
      <div className="body">
        <p className="price">
          {dollars.format(price.dollars)}
          {price.per === "month" ? "/mo" : ""}
        </p>
        <p className="facts">{facts(home)}</p>
        <p className="address">
          {address.line}, {address.city}, {address.state} {address.zip}
        </p>
        {matchReasons.length > 0 && (
          <ul className="reasons" aria-label="How it fits your criteria">
            {matchReasons.map((reason) => (
              <li key={reason} className={reasonKind(reason)}>
                {/* The mark alone takes the accent, as the mockup's ticks do; every mark is one character. */}
                <span className="mark">{reason.slice(0, 1)}</span>
                {reason.slice(1)}
              </li>
            ))}
          </ul>
        )}
        {host && <LinkButtons home={home} host={host} />}
      </div>
    </li>
  );
}

// Each Match Reason starts with its mark (see matchReasons in match-homes.ts): ✓ met, ✗ missed, ? unknown.
function reasonKind(reason: string): "met" | "missed" | "unknown" {
  if (reason.startsWith("✗")) return "missed";
  return reason.startsWith("?") ? "unknown" : "met";
}
