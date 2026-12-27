// Prototype for spike #69 (logic question: what can one opened Home show from SerpApi's recorded answers?).
// Throwaway, on prototype/open-one-home only: it reads the six recorded answers and never sends a request.
import { readFile } from "node:fs/promises";

const RECORDED: Record<string, string> = {
  "2006 De Verne St, Austin, TX 78704": "de-verne",
  "6301 Windslow Ct, Austin, TX 78723": "windslow",
  "222 West Ave, Unit 2304, Austin, TX 78701": "west-ave-unit-2304",
  "11716 Norwegian Wood Dr, Austin, TX 78758": "norwegian-wood",
  "4909 Duval St, Austin, TX 78751": "4909-duval",
  "3000 Duval St, Apt 303, Austin, TX 78705": "3000-duval-apt-303",
};

export type OpenedHome = {
  recorded: boolean;
  photos: string[];
  description: string | null;
  schools: { name: string; rating: number | null; distance: number | null }[];
};

type Answer = {
  property_results?: { images?: string[]; description?: string };
  schools?: { name: string; rating?: number; distance?: number }[];
};

export async function openHomePrototype(address: string): Promise<OpenedHome> {
  const slug = RECORDED[address];
  if (!slug) return { recorded: false, photos: [], description: null, schools: [] };
  const file = new URL(`../../tests/fixtures/serpapi/${slug}.json`, import.meta.url);
  const answer = JSON.parse(await readFile(file, "utf8")) as Answer;
  return {
    recorded: true,
    photos: answer.property_results?.images ?? [],
    description: answer.property_results?.description ?? null,
    schools: (answer.schools ?? []).map(({ name, rating, distance }) => ({
      name,
      rating: rating ?? null,
      distance: distance ?? null,
    })),
  };
}
