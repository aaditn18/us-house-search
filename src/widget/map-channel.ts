import { z } from "zod";
import type { Dollars, HomeId } from "../homes/home.ts";
import type { ResultsMap } from "../maps/results-map.ts";
import type { Unsubscribe } from "./host.ts";

// What the Results Panel and the Results Map tell each other. Each message names its search by the time search_homes
// answered it, so an earlier search's map never follows a newer panel.

/** "show": the panel now shows these Homes, null for none. "ask": a map that just started asks for them. */
export type MapMessage =
  { kind: "show"; searchedAt: number; map: ResultsMap | null } | { kind: "ask"; searchedAt: number };

/** The way between the two widgets, so a test can stand in for the browser's. */
export type MapChannel = {
  send: (message: MapMessage) => void;
  /** Calls the listener with each message another widget sends, unchecked: parse it with messageIn. */
  listen: (listener: (message: unknown) => void) => Unsubscribe;
};

const pinnedHome = z.object({
  id: z.string().transform((id) => id as HomeId),
  price: z.object({ dollars: z.number().transform((dollars) => dollars as Dollars), per: z.enum(["total", "month"]) }),
  similar: z.boolean(),
  location: z.object({ lat: z.number(), lng: z.number() }),
});
const resultsMap: z.ZodType<ResultsMap> = z.object({
  first: z.number().int().positive(),
  total: z.number().int().positive(),
  homes: z.array(pinnedHome).min(1),
  view: z.object({ lat: z.number(), lng: z.number(), zoom: z.number() }),
  pictureUrl: z.string().nullable(),
});
const mapMessage: z.ZodType<MapMessage> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("show"), searchedAt: z.number(), map: resultsMap.nullable() }),
  z.object({ kind: z.literal("ask"), searchedAt: z.number() }),
]);

/** A channel's message once checked, since any page on the widgets' origin can send one; null when it isn't one of ours. */
export function messageIn(received: unknown): MapMessage | null {
  return mapMessage.safeParse(received).data ?? null;
}

/** A channel nobody else is on, for where the browser offers none: the map then keeps the Homes it started with. */
export const noChannel: MapChannel = { send: () => {}, listen: () => () => {} };

/** The browser's own channel between widgets of one origin, which reached the map in 1 to 2 ms in ChatGPT (#89). */
export function browserChannel(): MapChannel {
  try {
    const channel = new BroadcastChannel("us-house-search");
    return {
      send: (message) => channel.postMessage(message),
      listen: (listener) => {
        const heard = ({ data }: MessageEvent) => listener(data);
        channel.addEventListener("message", heard);
        return () => channel.removeEventListener("message", heard);
      },
    };
  } catch (error) {
    console.error("The browser offers no channel between widgets:", error);
    return noChannel;
  }
}
