import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Change, type Chip, chipSource, type RefinedSearch, withoutChip } from "../homes/criteria.ts";
import { COMMUTES_MOST } from "../homes/criteria-input.ts";
import type { Home, OpenHome, SearchResult, ZillowListing } from "../homes/home.ts";
import { PLACES } from "../homes/match-homes.ts";
import {
  count,
  facts,
  fullAddress,
  HandoffButton,
  HomePicture,
  MatchReasons,
  priceText,
  useSendOnce,
} from "./card-parts.tsx";
import { CriteriaEditor, type EditorRow } from "./criteria-editor.tsx";
import { QuickLook } from "./quick-look.tsx";

const priorityName = {
  must: "required",
  nice: "preferred",
  unchecked: "not applied",
} satisfies Record<Chip["priority"], string>;

/** A Refinement in the Results Panel: the search it makes, and its Change, such as removed "3+ bd". */
export type PanelRefinement = RefinedSearch & { change: Change };

/** The Home open in the Quick Look: its place in the grid's order, from 1, of how many the search holds. */
export type OpenedHome = { home: Home; position: number; of: number };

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

// The panel shows the first PLACES, the Homes the model can name, and each "Next page" as many more; the carousel
// shows only those first ones.
const PAGE = PLACES;

// "38 matches", or "6 matches · 4 similar" when Similar Homes fill the places the Matches leave. With more Matches than
// one page, the page shown: "Showing 11 to 20 of 609 matches".
function countOf({ matches, similar }: SearchResult, page?: { first: number; last: number }): string {
  const found = `${count.format(matches)} ${matches === 1 ? "match" : "matches"}`;
  if (page && similar === 0 && matches > PAGE) {
    return `Showing ${count.format(page.first)} to ${count.format(page.last)} of ${found}`;
  }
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
  addresses = {},
  layout,
  onRefine,
  onSendMessage,
  draft = null,
  onDraft,
  refining = null,
  focusChips = false,
  onOpenLink,
  loadHome,
  listings = {},
  loadListing = () => {},
  onOpenHome,
  onShowPage,
  loadMore,
}: {
  result: SearchResult;
  homes: Home[];
  /** The full address each Commute Location matched, for the Criteria Editor, by the name commuteKey gives it. */
  addresses?: Record<string, string>;
  layout: Layout;
  /**
   * Sends text to the chat as the person's own message: the search bar's, so ChatGPT stays the one parser (ADR 0003),
   * and the Quick Look's questions.
   */
  onSendMessage?: (text: string) => Promise<void>;
  /** Text typed in the search bar and not sent, shown in place of the search's own words; null for those. */
  draft?: string | null;
  onDraft?: (text: string) => void;
  /** Runs a refinement of the Results Panel's search; without it, or in the carousel, the chips only show the search. */
  onRefine?: (refinement: PanelRefinement) => void;
  /** Where the last refinement stands: running, failed with the previous search still shown, or neither. */
  refining?: "updating" | "failed" | null;
  /** Whether the chips take keyboard focus as they show: after a Refinement, whose × went with the old search. */
  focusChips?: boolean;
  /** Opens a link in the person's browser, for each card's Handoff. */
  onOpenLink: (url: string) => Promise<void>;
  /** open_home's answer for one Home; without it, or in the carousel, a card opens no Quick Look (ADR 0004). */
  loadHome?: (home: Home) => Promise<OpenHome | null>;
  /** Each opened Home's photos and Zillow description, by its id, once zillow_listing has answered. */
  listings?: Record<string, ZillowListing>;
  /** Asks zillow_listing about one Home, at most once per Home. */
  loadListing?: (home: Home) => void;
  /** Hears which Home the Quick Look opens, or null when the person goes back to the results. */
  onOpenHome?: (opened: OpenedHome | null) => void;
  /** Hears which page of the grid the Results Panel loaded last, from 0, for the Results Map. */
  onShowPage?: (page: number) => void;
  /** Loads the search's next Matches into homes, answering whether they came. */
  loadMore?: () => Promise<boolean>;
}) {
  // Shows one page of PAGE Homes at a time, and "Next page" swaps in the next. It needs no server call until the
  // Homes the result holds run out; then it loads the search's next Matches. A new result is a new HomeCards (the
  // Widget keys it), so it starts again at the first page.
  const [page, setPage] = useState(0);
  const start = layout === "panel" ? page * PAGE : 0;
  const [loading, setLoading] = useState<"loading" | "failed" | null>(null);
  // Set at the press itself, since a second click can land before the panel renders the first one's loading.
  const loadingNow = useRef(false);
  // A double press never sends the search twice, and a refused one says so.
  const { failed: searchFailed, sendOnce } = useSendOnce("the search bar's text");
  const visible = homes.slice(start, start + PAGE);
  const more = start + PAGE < homes.length;
  // After "Next page" or "Previous page", keyboard focus moves to the page's first card, which also brings it into
  // view, so it is never lost when a button goes. Not on the first render, which turns no page.
  const gridRef = useRef<HTMLUListElement>(null);
  const turned = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: it runs once per page turned, so the page is what it follows.
  useEffect(() => {
    if (turned.current) (gridRef.current?.children[0] as HTMLElement | undefined)?.focus();
  }, [page]);
  const turnTo = (next: number) => {
    turned.current = true;
    setPage(next);
  };
  // The latest listener, so a new one never reports the same page again.
  const showPage = useRef(onShowPage);
  showPage.current = onShowPage;
  useEffect(() => {
    if (layout === "panel") showPage.current?.(page);
  }, [layout, page]);
  // The Home open in the Quick Look, by its place in homes, and the card and scroll the person came from, which Back
  // returns to. A new result or a Refinement's answer is a new HomeCards (the Widget keys it), so it closes.
  const [open, setOpen] = useState<{ index: number; from: number; scrollY: number } | null>(null);
  const backTo = useRef<{ from: number; scrollY: number } | null>(null);
  const openable = layout === "panel" && loadHome !== undefined;
  const showHome = (index: number) => {
    const home = homes[index];
    if (!home) return;
    setOpen(open ? { ...open, index } : { index, from: index, scrollY: window.scrollY });
    // The Quick Look starts at its top; Back restores the grid's scroll, read just above.
    if (!open) window.scrollTo(0, 0);
    onOpenHome?.({ home, position: index + 1, of: homes.length });
  };
  const back = () => {
    backTo.current = open;
    setOpen(null);
    onOpenHome?.(null);
  };
  useEffect(() => {
    if (open || !backTo.current) return;
    const { from, scrollY } = backTo.current;
    backTo.current = null;
    window.scrollTo(0, scrollY);
    gridRef.current?.children[from - start]?.querySelector<HTMLElement>(".open-home")?.focus({ preventScroll: true });
  }, [open, start]);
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
    return source ? ("request" in source ? "unchecked" : source.id) : null;
  };
  const editor = search && editorAt !== undefined && (
    <CriteriaEditor
      search={search}
      addresses={addresses}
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
      {search && (search.criteria.commutes ?? []).length < COMMUTES_MOST && (
        <li className="chip all">
          <button
            type="button"
            className="open"
            aria-disabled={refining === "updating"}
            onClick={(event) => openEditor("newCommute", event.currentTarget)}
          >
            + Add commute location
          </button>
        </li>
      )}
    </ul>
  );
  const grid = homes.length > 0 && (
    <ul
      ref={gridRef}
      className={layout === "panel" ? `grid${refining === "updating" ? " dimmed" : ""}` : "carousel"}
      aria-label="Homes"
      aria-busy={refining === "updating"}
    >
      {visible.map((home, index) => (
        // The server keeps one Home per property, so a RentCast id is unique within a result.
        <HomeCard
          key={home.id}
          home={home}
          onOpenLink={onOpenLink}
          {...(openable ? { onOpen: () => showHome(start + index) } : {})}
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
          if (!text || !onSendMessage) return;
          sendOnce(() => onSendMessage(text));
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
  // The count line the model gets splits here: its count beside the title, the rest in the note under the grid. Both
  // stay above the Quick Look, over the list and the open Home (the owner's decision in #71).
  const heading = (
    <header className="heading">
      {/* An answer from before titles existed, which ChatGPT may replay, has none. */}
      {result.title && <h2 className="title">{result.title}</h2>}
      <p className="count">{countOf(result, { first: start + 1, last: start + visible.length })}</p>
    </header>
  );
  if (open && loadHome && onSendMessage) {
    return (
      <ResultsPanel>
        {heading}
        <QuickLook
          homes={homes}
          open={open.index}
          onOpen={showHome}
          onBack={back}
          load={loadHome}
          listings={listings}
          loadListing={loadListing}
          onOpenLink={onOpenLink}
          onAsk={onSendMessage}
        />
      </ResultsPanel>
    );
  }
  const note = [result.note, updated && `${updated}.`].filter((part) => part !== null).join(" ");
  // The server sends the panel 50 Matches at a time, so past those it holds, Show more loads the next ones. A double
  // press never loads them twice.
  const canLoad =
    search !== null && loadMore !== undefined && result.matches > homes.filter(({ similar }) => !similar).length;
  const showMore = async () => {
    if (more) return turnTo(page + 1);
    if (!loadMore || loadingNow.current) return;
    loadingNow.current = true;
    setLoading("loading");
    const loaded = await loadMore();
    loadingNow.current = false;
    setLoading(loaded ? null : "failed");
    if (loaded) turnTo(page + 1);
  };
  return (
    <ResultsPanel>
      {heading}
      {searchBar}
      {chips}
      {editor}
      {progress}
      {grid}
      {/* Previous page from the second page on, Next page until the search's last Match is shown. */}
      {(page > 0 || more || canLoad) && (
        <div className="pages">
          {page > 0 && (
            <button type="button" className="more" onClick={() => turnTo(page - 1)}>
              Previous page
            </button>
          )}
          {(more || canLoad) && (
            <button type="button" className="more" aria-busy={loading === "loading"} onClick={() => void showMore()}>
              Next page
            </button>
          )}
        </div>
      )}
      {loading === "failed" && (
        <p className="failed" role="alert">
          Couldn't load more homes. Try again.
        </p>
      )}
      {note && <p className="note">{note}</p>}
    </ResultsPanel>
  );
}

function HomeCard({
  home,
  onOpenLink,
  onOpen,
}: {
  home: Home;
  onOpenLink: (url: string) => Promise<void>;
  /** Opens the Home in the Quick Look; only the Results Panel's cards have it. */
  onOpen?: () => void;
}) {
  const address = fullAddress(home);
  return (
    // Focusable only from code, for "Next page" and "Previous page": it stays out of the Tab order.
    <li className={onOpen ? "card openable" : "card"} tabIndex={-1}>
      <HomePicture home={home} mapUrl={home.mapUrl} />
      <div className="body">
        <p className="price">{priceText(home)}</p>
        <p className="facts">{facts(home)}</p>
        {onOpen ? (
          // Its click area covers the whole card, under the Handoff button, so a click there never also opens the
          // Quick Look (spike #69).
          <button type="button" className="address open-home" aria-label={`Open ${address}`} onClick={onOpen}>
            {address}
          </button>
        ) : (
          <p className="address">{address}</p>
        )}
        {home.matchReasons.length > 0 && <MatchReasons reasons={home.matchReasons} label="How it fits your criteria" />}
        <HandoffButton home={home} onOpenLink={onOpenLink} />
      </div>
    </li>
  );
}
