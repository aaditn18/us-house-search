import type { Home } from "../homes/home.ts";
import { PLACES } from "../homes/match-homes.ts";

// The Results Map's geometry (GLOSSARY.md: Results Map), pure and shared: the server fits the area, and the widget
// places the pins at the width the chat really gives it.

/** The street picture's size in CSS pixels, which the spike proved readable; a narrower chat scales it down. */
export const MAP_SIZE = { width: 700, height: 420 };

/** What a pin needs of its Home. */
export type PinnedHome = Pick<Home, "id" | "price" | "similar" | "location">;

/** The area a map shows: its center, and its zoom at MAP_SIZE. */
export type MapView = { lat: number; lng: number; zoom: number };

/** One map of up to PLACES of the grid's Homes, in the grid's order. */
export type ResultsMap = {
  /** The first pinned Home's place in the grid, from 1, of the total the grid can page through. */
  first: number;
  total: number;
  homes: PinnedHome[];
  view: MapView;
  /** Where the widget loads the street picture of the view from, or null when maps are off. */
  pictureUrl: string | null;
};

/** One pin: a Home, or several too close to read apart, pointing at x, y in pixels from the map's top left. */
export type Pin = { x: number; y: number; label: string; homes: PinnedHome[] };

// Pixels kept clear at the edges, at MAP_SIZE: they shrink with the map while the labels don't, so there is room for
// a "$2,400/mo" label above its point even in a 320px chat.
const MARGIN = { x: 100, y: 80 };
// Street level: closer shows no more of where a Home is.
const CLOSEST_ZOOM = 15;
// Geoapify's zoom counts from a world 512px wide.
const WORLD = 512;
// A label's box in pixels: its height with the pointer and a gap, and its width by its length in the pin's 13px font.
export const LABEL_HEIGHT = 38;
const labelWidth = (label: string) => 8 * label.length + 20;

// Web Mercator: where a point sits in the world's square, each axis from 0 to 1, y downwards.
function project({ lat, lng }: Home["location"]): { x: number; y: number } {
  return { x: (lng + 180) / 360, y: 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI) };
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

/** The closest area that holds every Home with room for its label. Needs at least one Home. */
export function fitView(homes: PinnedHome[]): MapView {
  const points = homes.map(({ location }) => project(location));
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Homes at one spot have no span, so the scale is Infinity and the closest zoom wins.
  const scale = Math.min(
    (MAP_SIZE.width - 2 * MARGIN.x) / (right - left),
    (MAP_SIZE.height - 2 * MARGIN.y) / (bottom - top),
  );
  const middle = (top + bottom) / 2;
  return {
    lat: round((Math.atan(Math.sinh(Math.PI * (1 - 2 * middle))) * 180) / Math.PI, 5),
    lng: round(((left + right) / 2) * 360 - 180, 5),
    // Rounded down, so rounding never pushes a Home into the margin.
    zoom: Math.floor(100 * Math.min(CLOSEST_ZOOM, Math.log2(scale / WORLD))) / 100,
  };
}

/** The pins on a map drawn at this width, top to bottom, so a lower one is drawn over a higher one. */
export function placePins(homes: PinnedHome[], view: MapView, width: number): Pin[] {
  const drawn = width / MAP_SIZE.width;
  const pixels = WORLD * 2 ** view.zoom * drawn;
  const center = project(view);
  let pins = homes.map((home): Pin => {
    const { x, y } = project(home.location);
    return {
      x: width / 2 + (x - center.x) * pixels,
      y: (MAP_SIZE.height * drawn) / 2 + (y - center.y) * pixels,
      label: shortPrice(home.price),
      homes: [home],
    };
  });
  // Merging moves a pin and changes its label, so it can touch another: repeat until none do.
  for (let pair = touching(pins); pair; pair = touching(pins)) {
    const [a, b] = pair;
    const together = homes.filter((home) => a.homes.includes(home) || b.homes.includes(home));
    const share = b.homes.length / together.length;
    const merged = {
      x: a.x + (b.x - a.x) * share,
      y: a.y + (b.y - a.y) * share,
      label: `${together.length} homes`,
      homes: together,
    };
    pins = [...pins.filter((pin) => pin !== a && pin !== b), merged];
  }
  return pins.sort((a, b) => a.y - b.y || a.x - b.x);
}

function touching(pins: Pin[]): [Pin, Pin] | null {
  for (const [index, a] of pins.entries()) {
    for (const b of pins.slice(index + 1)) {
      const apart = (labelWidth(a.label) + labelWidth(b.label)) / 2;
      if (Math.abs(a.x - b.x) < apart && Math.abs(a.y - b.y) < LABEL_HEIGHT) return [a, b];
    }
  }
  return null;
}

const compact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumSignificantDigits: 3,
});
const whole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** A pin's price: "$395K" or "$1.25M", and a rent in full, such as "$2,400/mo". */
export function shortPrice({ dollars, per }: Home["price"]): string {
  return per === "month" ? `${whole.format(dollars)}/mo` : compact.format(dollars);
}

/** One map per page of the grid, so "Show more" needs no server call; none for no Homes. */
export function resultsMaps(
  homes: PinnedHome[],
  pictureUrl: (view: MapView) => string | null,
  // The Homes before these in the search's order, when the panel loads more, and how many the search found in all.
  { before = 0, total = homes.length }: { before?: number; total?: number } = {},
): ResultsMap[] {
  return Array.from({ length: Math.ceil(homes.length / PLACES) }, (_, page) => {
    const first = page * PLACES;
    const pinned = homes
      .slice(first, first + PLACES)
      .map(({ id, price, similar, location }) => ({ id, price, similar, location }));
    const view = fitView(pinned);
    return { first: before + first + 1, total, homes: pinned, view, pictureUrl: pictureUrl(view) };
  });
}
