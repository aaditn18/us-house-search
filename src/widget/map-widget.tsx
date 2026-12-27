import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { WidgetMap } from "../homes/home.ts";
import { MAP_SIZE, type Pin, type PinnedHome, placePins, type ResultsMap } from "../maps/results-map.ts";
import { count, priceText } from "./card-parts.tsx";
import type { Host } from "./host.ts";
import { type MapChannel, messageIn } from "./map-channel.ts";

type View = { kind: "loading" } | { kind: "failed" } | { kind: "shown"; map: ResultsMap | null };

/**
 * The Results Map in the chat: starts from show_results_map's result, then follows the Results Panel of its own search
 * over the channel. Nothing on it changes the panel.
 */
export function MapWidget({ host, channel }: { host: Host; channel: MapChannel }) {
  const [view, setView] = useState<View>({ kind: "loading" });

  useEffect(() => {
    let searchedAt: number | undefined;
    // Whether the panel has spoken: what it shows, "Show more" included, is newer than anything the server remembers.
    let panelSpoke = false;
    // The same map again changes nothing, so it never closes a list the person has open.
    const show = (map: ResultsMap | null) =>
      setView((last) =>
        last.kind === "shown" && JSON.stringify(last.map) === JSON.stringify(map) ? last : { kind: "shown", map },
      );
    const unsubscribe = [
      channel.listen((received) => {
        const message = messageIn(received);
        if (message?.kind !== "show" || message.searchedAt !== searchedAt) return;
        panelSpoke = true;
        show(message.map);
      }),
      host.onToolResult(({ isError, _meta }) => {
        // Our own server built it from parsed values, so it needs no second parse here.
        const answer = _meta as WidgetMap | undefined;
        if (isError || !answer) return setView({ kind: "failed" });
        searchedAt = answer.searchedAt;
        show(answer.map);
        // Without a search there is no panel to follow.
        if (searchedAt === undefined) return;
        // The panel may have moved on while ChatGPT was calling the tool.
        channel.send({ kind: "ask", searchedAt });
        // After a reload ChatGPT hands over the original answer, so the server says what the panel last showed. For an
        // earlier search it says nothing, and the map keeps its own Homes.
        host
          .callServerTool("is_newest_search", { searchedAt })
          .then(({ isError, structuredContent }) => {
            const { map } = (structuredContent ?? {}) as Partial<WidgetMap>;
            if (!isError && map !== undefined && !panelSpoke) show(map);
          })
          .catch((error: unknown) => console.error("Asking the server for the panel's Homes failed:", error));
      }),
      host.onToolCancelled(() => setView({ kind: "failed" })),
    ];
    return () => {
      for (const stop of unsubscribe) stop();
    };
  }, [host, channel]);

  if (view.kind === "loading") return <p className="opening">Opening the map…</p>;
  if (view.kind === "failed") return <p className="opening">The map couldn't be shown.</p>;
  if (!view.map) return <p className="opening">No homes to map for the search in the panel.</p>;
  return <PinnedMap map={view.map} />;
}

// A pin's color, and a price's in a group's list: green for a Match, orange for a Similar Home. A group with at least
// one Match is green, so no Match is overlooked.
const kindOf = (homes: PinnedHome[]) => (homes.some(({ similar }) => !similar) ? "match" : "similar");
const kindName = { match: "Good match", similar: "Similar" };

function PinnedMap({ map }: { map: ResultsMap }) {
  const { ref, width } = useWidth(MAP_SIZE.width);
  const pins = useMemo(() => placePins(map.homes, map.view, width), [map, width]);
  const [failedPicture, setFailedPicture] = useState<string | null>(null);
  const picture = map.pictureUrl !== failedPicture ? map.pictureUrl : null;
  const [opened, setOpened] = useState<{ pin: Pin; button: HTMLElement } | null>(null);
  // New pins from the panel, or a new width, close the list, since its pin is gone.
  const open = opened && pins.includes(opened.pin) ? opened : null;
  const last = map.first + map.homes.length - 1;
  const range = map.first === last ? `Home ${last}` : `Homes ${map.first}–${last}`;
  return (
    <section className="results-map" aria-label="Results map">
      <p className="range">
        {range} of {count.format(map.total)}
      </p>
      <div ref={ref} className="map-area">
        {/* The pins say where the Homes are to a screen reader, so the streets behind them are decoration. */}
        {picture && <img key={picture} src={picture} alt="" onError={() => setFailedPicture(picture)} />}
        <ul aria-label="Homes on the map">
          {pins.map((pin) => {
            const { x, y, label, homes } = pin;
            const kind = kindOf(homes);
            return (
              <li key={homes[0]?.id} className={`map-pin ${kind}`} style={{ left: x, top: y }}>
                {homes.length > 1 ? (
                  <button
                    type="button"
                    aria-label={groupName(pin)}
                    aria-expanded={open?.pin === pin}
                    onClick={({ currentTarget }) =>
                      setOpened(open?.pin === pin ? null : { pin, button: currentTarget })
                    }
                  >
                    {label}
                  </button>
                ) : (
                  <>
                    {label}
                    <span className="unseen">, {kindName[kind]}</span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {open && <GroupList {...open} width={width} onClose={() => setOpened(null)} />}
      </div>
      <div className="map-foot">
        <ul className="map-key" aria-label="Key">
          <li className="tag match">{kindName.match}</li>
          <li className="tag similar">{kindName.similar}</li>
        </ul>
        {!picture && <p>Street map unavailable</p>}
      </div>
    </section>
  );
}

/** "6 homes, 4 good matches, 2 similar", since a group's one color can't say both. */
function groupName({ label, homes }: Pin): string {
  const similar = homes.filter((home) => home.similar).length;
  const matches = homes.length - similar;
  return [
    label,
    ...(matches > 0 ? [`${matches} good ${matches === 1 ? "match" : "matches"}`] : []),
    ...(similar > 0 ? [`${similar} similar`] : []),
  ].join(", ");
}

// The list's width in pixels, a label's height with its pointer, and the gap kept to the map's edges.
const LIST = { width: 128, label: 38, gap: 8 };

/** The full price of each Home in a group, over the map beside its pin: on the side with more room, scrolling if short. */
function GroupList({
  pin,
  button,
  width,
  onClose,
}: {
  pin: Pin;
  button: HTMLElement;
  width: number;
  onClose: () => void;
}) {
  const ref = useRef<HTMLUListElement>(null);
  // The latest close, so a new one never resubscribes the listeners.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const pressed = ({ target }: Event) => {
      // The group's own button closes the list by its click.
      if (![ref.current, button].some((part) => part?.contains(target as Node))) close.current();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close.current();
      button.focus();
    };
    // A press in the chat around the widget reaches it only as a lost focus.
    const left = () => close.current();
    document.addEventListener("pointerdown", pressed);
    document.addEventListener("keydown", key);
    window.addEventListener("blur", left);
    return () => {
      document.removeEventListener("pointerdown", pressed);
      document.removeEventListener("keydown", key);
      window.removeEventListener("blur", left);
    };
  }, [button]);

  const height = (width * MAP_SIZE.height) / MAP_SIZE.width;
  const below = height - pin.y - 2 * LIST.gap;
  const above = pin.y - LIST.label - LIST.gap;
  const place =
    below >= above
      ? { top: pin.y + LIST.gap, maxHeight: below }
      : { bottom: height - pin.y + LIST.label, maxHeight: above };
  const left = Math.max(LIST.gap, Math.min(pin.x - LIST.width / 2, width - LIST.width - LIST.gap));
  return (
    <ul ref={ref} className="group-list" aria-label={pin.label} style={{ ...place, left, width: LIST.width }}>
      {pin.homes.map((home) => {
        const kind = kindOf([home]);
        return (
          <li key={home.id} className={kind}>
            {priceText(home)}
            <span className="unseen">, {kindName[kind]}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** The width an element is really drawn at, which its pins are placed by, kept up to date as the chat is resized. */
function useWidth(initial: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // 0 before the browser has laid the widget out.
    const measure = () => setWidth(element.clientWidth || initial);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [initial]);
  return { ref, width };
}
