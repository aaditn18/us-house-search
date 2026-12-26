import { createHash } from "node:crypto";
import type { Criteria } from "../homes/criteria.ts";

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
  /** When the chat's newest search_homes answer was made, in milliseconds since the epoch, or null before its first. */
  newestAnswer: number | null;
  /** Remembers that search_homes answered at this time, so an older answer is no longer the newest (ADR 0004). */
  answered: (searchedAt: number) => void;
};

export type ChatMemory = {
  /**
   * The chat these ids name, which lasts another 24 hours from now: null without both ids, so a call that lacks one
   * gets no memory. Ids and searches are kept only as hashes, and nothing leaves the process.
   */
  chat: (ids: ChatIds) => Chat | null;
};

type Stored = { last: Criteria | null; rejected: Set<string>; searchedAt: number; newestAnswer: number | null };

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Per-chat memory, keyed by ChatGPT's anonymized user and conversation ids, so no two people or chats share it. */
export function createChatMemory(now: () => number = Date.now): ChatMemory {
  // shortcut: one process's memory, lost on restart and not shared between servers; move it to a shared store with
  // the same expiry when the app runs on more than one server.
  const chats = new Map<string, Stored>();
  const lifetime = CHAT_MEMORY_HOURS * 60 * 60 * 1000;
  return {
    chat: ({ user, conversation }) => {
      if (!user || !conversation) return null;
      const time = now();
      // shortcut: sweeps every chat on each search, fine for the chats of a few people; keep them in expiry order
      // when the server holds thousands.
      for (const [key, stored] of chats) if (time - stored.searchedAt >= lifetime) chats.delete(key);
      const key = hash([user, conversation]);
      const known = chats.get(key);
      const stored = known ?? { last: null, rejected: new Set<string>(), searchedAt: time, newestAnswer: null };
      stored.searchedAt = time;
      chats.set(key, stored);
      return {
        known: known !== undefined,
        last: stored.last,
        rejectedBefore: (search) => stored.rejected.has(hash(search)),
        reject: (search) => stored.rejected.add(hash(search)),
        accept: (criteria) => {
          stored.last = criteria;
        },
        newestAnswer: stored.newestAnswer,
        answered: (searchedAt) => {
          stored.newestAnswer = Math.max(stored.newestAnswer ?? searchedAt, searchedAt);
        },
      };
    },
  };
}
