import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { WidgetMap } from "../homes/home.ts";
import { MAP_SIZE, placePins, type ResultsMap } from "../maps/results-map.ts";
import { count } from "./card-parts.tsx";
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
    const unsubscribe = [
      channel.listen((received) => {
        const message = messageIn(received);
        if (message?.kind === "show" && message.searchedAt === searchedAt) setView({ kind: "shown", map: message.map });
      }),
      host.onToolResult(({ isError, _meta }) => {
        // Our own server built it from parsed values, so it needs no second parse here.
        const answer = _meta as WidgetMap | undefined;
        if (isError || !answer) return setView({ kind: "failed" });
        searchedAt = answer.searchedAt;
        setView({ kind: "shown", map: answer.map });
        // The panel may have moved on while ChatGPT was calling the tool.
        if (searchedAt !== undefined) channel.send({ kind: "ask", searchedAt });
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

function PinnedMap({ map }: { map: ResultsMap }) {
  const { ref, width } = useWidth(MAP_SIZE.width);
  const pins = useMemo(() => placePins(map.homes, map.view, width), [map, width]);
  const last = map.first + map.homes.length - 1;
  const range = map.first === last ? `Home ${last}` : `Homes ${map.first}–${last}`;
  return (
    <section className="results-map" aria-label="Results map">
      <p className="range">
        {range} of {count.format(map.total)}
      </p>
      <div ref={ref} className="map-area">
        <ul aria-label="Homes on the map">
          {pins.map(({ x, y, label, homes }) => (
            <li key={homes[0]?.id} className="map-pin" style={{ left: x, top: y }}>
              {label}
            </li>
          ))}
        </ul>
      </div>
    </section>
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
