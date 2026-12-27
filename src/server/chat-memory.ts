import { createHash } from "node:crypto";
import type { Criteria, RefinedSearch } from "../homes/criteria.ts";
import type { ResultsMap } from "../maps/results-map.ts";

/** How long a chat's memory lasts after its last search. */
export const CHAT_MEMORY_HOURS = 24;

/** ChatGPT's anonymized ids for one person and one of their chats, null when a call doesn't send one. */
export type ChatIds = { user: string | null; conversation: string | null };

/** One search as the memory compares them: the request and its Criteria, whatever mismatchReason came with it. */
export type Search = { query: string; criteria: Criteria };

/** One chat's memory, as one call sees it. */
export type Chat = {
  /** Whether the chat had searched before, within the memory's lifetime. */
  known: boolean;
  /** The chat's latest accepted Criteria, or null before its first. */
  last: Criteria | null;
  /** Whether this exact search was rejected before in this chat. */
  rejectedBefore: (search: Search) => boolean;
  /** Remembers this search as rejected, so its exact repeat is accepted. */
  reject: (search: Search) => void;
  /** Remembers the Criteria as the chat's latest accepted. */
  accept: (criteria: Criteria) => void;
  /** Remembers that search_homes answered at this time, so an older answer is no longer the newest (ADR 0004). */
  answered: (searchedAt: number) => void;
  /**
   * Remembers what the panel now shows of the search answered at this time: its Results Map, and the Refinement that led
   * there, if any. Does nothing once a newer answer has replaced that search.
   */
  shows: (searchedAt: number, shown: Omit<NewestAnswer, "searchedAt">) => void;
};

/**
 * A chat's newest search_homes answer: when it was made, in milliseconds since the epoch, its Results Map, if it has
 * Homes, and the panel's latest Refinement of it, if any.
 */
export type NewestAnswer = { searchedAt: number; map: ResultsMap | null; refinement: RefinedSearch | null };

export type ChatMemory = {
  /**
   * The chat these ids name, which lasts another 24 hours from now: null without both ids, so a call that lacks one
   * gets no memory. Ids and rejected searches are kept only as hashes, and nothing leaves the process.
   */
  chat: (ids: ChatIds) => Chat | null;
  /**
   * The chat's newest search_homes answer: null without both ids, or when the memory holds no answer of the chat. Only
   * reads, so it never keeps a chat alive.
   */
  newestAnswer: (ids: ChatIds) => NewestAnswer | null;
};

type Stored = {
  last: Criteria | null;
  rejected: Set<string>;
  lastSearchAt: number;
  newestAnswer: NewestAnswer | null;
};

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Per-chat memory, keyed by ChatGPT's anonymized user and conversation ids, so no two people or chats share it. */
export function createChatMemory(now: () => number = Date.now): ChatMemory {
  // shortcut: one process's memory, lost on restart and not shared between servers; move it to a shared store with
  // the same expiry when the app runs on more than one server.
  const chats = new Map<string, Stored>();
  const lifetime = CHAT_MEMORY_HOURS * 60 * 60 * 1000;
  const expired = (stored: Stored, time: number) => time - stored.lastSearchAt >= lifetime;
  return {
    chat: ({ user, conversation }) => {
      if (!user || !conversation) return null;
      const time = now();
      // shortcut: sweeps every chat on each search, fine for the chats of a few people; keep them in expiry order
      // when the server holds thousands.
      for (const [key, stored] of chats) if (expired(stored, time)) chats.delete(key);
      const key = hash([user, conversation]);
      const known = chats.get(key);
      const stored = known ?? { last: null, rejected: new Set<string>(), lastSearchAt: time, newestAnswer: null };
      stored.lastSearchAt = time;
      chats.set(key, stored);
      return {
        known: known !== undefined,
        last: stored.last,
        rejectedBefore: (search) => stored.rejected.has(hash(search)),
        reject: (search) => stored.rejected.add(hash(search)),
        accept: (criteria) => {
          stored.last = criteria;
        },
        answered: (searchedAt) => {
          if (searchedAt >= (stored.newestAnswer?.searchedAt ?? 0))
            stored.newestAnswer = { searchedAt, map: null, refinement: null };
        },
        shows: (searchedAt, shown) => {
          if (stored.newestAnswer?.searchedAt === searchedAt) stored.newestAnswer = { searchedAt, ...shown };
        },
      };
    },
    newestAnswer: ({ user, conversation }) => {
      if (!user || !conversation) return null;
      const stored = chats.get(hash([user, conversation]));
      return stored && !expired(stored, now()) ? stored.newestAnswer : null;
    },
  };
}
