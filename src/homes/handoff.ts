import type { Home } from "./home.ts";

// The Handoff Target (GLOSSARY.md), in this one place so it can change without touching the rest of the app.

/** The words on every Home Card's Handoff button. */
export const HANDOFF_LABEL = "See property on Zillow";

/** The site a Handoff opens, which the widget declares to ChatGPT so it opens there with no safety dialog. */
export const HANDOFF_ORIGIN = "https://www.zillow.com";

/**
 * The link that opens one Home's own page on Zillow, never a list: Zillow's address route, which redirects to the
 * Home's page, unit included (spike #69), such as `/homes/222-West-Ave-Unit-2304-Austin-TX-78701_rb/`.
 */
export function handoffUrl({ line, city, state, zip }: Home["address"]): string {
  // A slash, as in "22nd 1/2 St", breaks words too: a path segment can't hold one, even encoded.
  const words = `${line} ${city} ${state} ${zip}`.replace(/[,#/]/g, " ").trim().split(/\s+/);
  return `${HANDOFF_ORIGIN}/homes/${words.map(encodeURIComponent).join("-")}_rb/`;
}
