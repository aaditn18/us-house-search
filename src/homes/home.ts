import type { ResultsMap } from "../maps/results-map.ts";
import type { CheaperMax } from "./cheaper-max.ts";
import type { Change, Chip, Criteria } from "./criteria.ts";
import type { Headline } from "./headline.ts";

/** Where a Home stands on the market (GLOSSARY.md: Status); sold and off-market arrive with roadmap #9. */
export type Status = "forSale" | "forRent";

/** What kind of building, or land, a Home is. */
export const propertyTypes = [
  "singleFamily",
  "condo",
  "townhouse",
  "multiFamily",
  "apartment",
  "manufactured",
  "land",
] as const;
export type PropertyType = (typeof propertyTypes)[number];

/** The kinds of Everyday Place (GLOSSARY.md) a search can ask to be near. */
export const placeKinds = ["gym", "grocery", "school", "laundry"] as const;
export type PlaceKind = (typeof placeKinds)[number];

// A brand keeps two values of one primitive type apart, so a price can never be passed where square feet belong.
declare const brand: unique symbol;
type Branded<T, Name extends string> = T & { readonly [brand]: Name };

/** A Home's provider id, such as RentCast's "4217-Berkman-Dr,-Austin,-TX-78723". */
export type HomeId = Branded<string, "HomeId">;
/** An amount in US dollars. */
export type Dollars = Branded<number, "Dollars">;
/** An area in square feet. */
export type SquareFeet = Branded<number, "SquareFeet">;
/** A distance by road in miles. */
export type Miles = Branded<number, "Miles">;
/** A drive in whole minutes. */
export type Minutes = Branded<number, "Minutes">;
/** A date and time in ISO 8601 form, such as "2026-11-02T00:00:00.000Z". */
export type IsoDateTime = Branded<string, "IsoDateTime">;

/** The one place of a kind closest to a Home by road; its name is null when the data has none. */
export type ClosestPlace = { miles: Miles; name: string | null };

/** One property the app shows in results (GLOSSARY.md: Home). A null fact is unknown, never guessed. */
export type Home = {
  id: HomeId;
  status: Status;
  propertyType: PropertyType | null;
  /** When the Listing was first listed. */
  listedDate: IsoDateTime | null;
  /** A sale price in total, or a rent per month. */
  price: { dollars: Dollars; per: "total" | "month" };
  beds: number | null;
  baths: number | null;
  squareFeet: SquareFeet | null;
  address: { line: string; city: string; state: string; zip: string };
  location: { lat: number; lng: number };
  /** The closest Everyday Place of each kind worked out for this search; null when no road leads to any. */
  nearby?: Partial<Record<PlaceKind, ClosestPlace | null>>;
  /**
   * The drive to each Commute Location worked out for this search, by the name commuteKey gives it; null when no road
   * leads there.
   */
  commutes?: Record<string, Minutes | null>;
  /** The Home's first listing photo, once the widget has opened it and found one (ADR 0006); the server sends null. */
  photoUrl: string | null;
  /** Where the card loads a map of the Home's location, or null when maps are off. */
  mapUrl: string | null;
  /** The link its Handoff opens: the Home's own page on its Handoff Target (GLOSSARY.md), never a list. */
  detailsUrl: string;
  matchReasons: string[];
  /** Whether it's shown as a Similar Home rather than a Match (GLOSSARY.md). */
  similar: boolean;
};

/** One event in a Listing's history on RentCast, such as a sale listing and when it came off the market. */
export type ListingEvent = {
  /** The day it was listed, such as "2025-08-31". */
  date: string;
  /** RentCast's name for it, such as "Sale Listing" or "Rental Listing". */
  event: string;
  price: Dollars | null;
  removedDate: IsoDateTime | null;
};

/**
 * The RentCast facts of one Home that its card doesn't carry, which the Quick Look's fact grid shows. A null fact is
 * unknown, never guessed.
 */
export type HomeFacts = {
  yearBuilt: number | null;
  lotSize: SquareFeet | null;
  /** The HOA's fee per month. */
  hoaFee: Dollars | null;
  /** The price over the square feet, to the cent: a sale's in total, a rent's per month. */
  pricePerSquareFoot: Dollars | null;
  daysOnMarket: number | null;
  mlsName: string | null;
  mlsNumber: string | null;
  county: string | null;
  /** Newest first; null when RentCast has none. */
  history: ListingEvent[] | null;
};

/** What open_home answers for one Home: its facts, and its map at the Quick Look's size, or null when maps are off. */
export type OpenHome = { facts: HomeFacts; mapUrl: string | null };

/**
 * What zillow_listing answers for one Home, from one SerpApi lookup (ADR 0006): its listing photos on Zillow's image
 * servers, and Zillow's description of it; empty and null when photos are off or Zillow found nothing.
 */
export type ZillowListing = { photos: string[]; description: string | null };

/**
 * The short reference to one shown Home that the model gets, so it can answer "tell me about the second one" without
 * the data to re-list or map the Homes the cards already show.
 */
export type HomeRef = {
  /** Where the Home sits among those shown, from 1. */
  position: number;
  status: Status;
  id: HomeId;
  /** The address on one line, such as "4217 Berkman Dr, Austin, TX 78723". */
  address: string;
  price: Home["price"];
  beds: number | null;
  baths: number | null;
  squareFeet: SquareFeet | null;
  matchReasons: string[];
  /** Whether it's a Similar Home, which misses some must-haves, rather than a Match. */
  similar: boolean;
};

/**
 * What search_homes gives only the widget, in the result's _meta: the full Homes it shows, the full address each
 * Commute Location matched, by the name commuteKey gives it, which the editor shows, and the Results Map of each page
 * of the grid, which an answer from before #94 lacks.
 */
export type WidgetHomes = { homes: Home[]; addresses?: Record<string, string>; mapPages?: ResultsMap[] };

/** What show_results_map gives only its widget, in _meta: the map, or null with nothing to map, and its search's time. */
export type WidgetMap = { map: ResultsMap | null } & Partial<Searched>;

/**
 * The time search_homes answered, in milliseconds since the epoch, in every answer's _meta: a widget asks for the side
 * panel only for a new answer, so one ChatGPT restarts with its old answer never takes the panel back (ADR 0004).
 */
export type Searched = { searchedAt: number };

/**
 * What search_homes returns as structured content, and what the widget renders. The summary is the line the model
 * also gets, such as "37 matches in Austin, TX, from 1,000 of the city's 9,612 listings.", so both say the same thing.
 */
export type SearchResult = {
  query: string;
  city: string | null;
  /** The Criteria applied, which a refinement edits (ADR 0003), or null when no covered city was named. */
  criteria: Criteria | null;
  /** What the person asked for that no Criterion can check yet (GLOSSARY.md: Unchecked Request). */
  uncheckedRequests: string[];
  /** The Criteria and Unchecked Requests as the card's chips show them. */
  chips: Chip[];
  /**
   * The Results Panel's title, written by code from the must-have Property Types, the Status and the city, such as
   * "Townhouses for sale in Austin, TX"; null when no covered city was named.
   */
  title: string | null;
  summary: string;
  /**
   * The note under the Results Panel's grid: how much of the city was checked, and the stale notice when prices are
   * past their expiry, such as "From 1,000 of Austin's 9,612 listings."; null when no Homes were checked.
   */
  note: string | null;
  homes: HomeRef[];
  /** Every Match, of which homes are the first shown. */
  matches: number;
  /** The Similar Homes shown after the Matches, filling the places they leave. */
  similar: number;
  /** How many of the city's Homes were checked. */
  checked: number;
  /** Whether those are only part of the city's Listings (GLOSSARY.md: Sample). */
  sample: boolean;
  /** The age in days of prices served past their expiry, or null when they are fresh. */
  staleDays: number | null;
  /** What changed since the chat's last search, or null when the chat has none or ChatGPT sent no chat ids. */
  change: Change | null;
  /** The max price for "cheaper", for each Status a Match shows: 10% below the Matches' median price, rounded down. */
  cheaperMax: CheaperMax;
  /** The one fact ChatGPT's reply adds to the cards; null when no search ran (no city, or no Snapshot). */
  headline: Headline | null;
  /** The data's age in days when it is a day old or more and not already dated by the stale notice; otherwise null. */
  updatedDaysAgo: number | null;
};
