/** The cities search_homes covers, as RentCast spells them. */
export const coveredCities = {
  "Austin, TX": { city: "Austin", state: "TX" },
  "San Francisco, CA": { city: "San Francisco", state: "CA" },
} as const;

export type CoveredCity = keyof typeof coveredCities;

export const cityNames = Object.keys(coveredCities) as CoveredCity[];

/** Whether the text is exactly one covered city's name, such as "Austin, TX". */
export function isCoveredCity(text: string): text is CoveredCity {
  return Object.hasOwn(coveredCities, text);
}

// Each covered city's name as a whole word, in any case, so "Austin", "austin tx" and "Austin, TX" all name Austin, TX.
const cityPatterns = cityNames.map((name) => ({ name, pattern: new RegExp(`\\b${coveredCities[name].city}\\b`, "i") }));

/** The one covered city the text names, or undefined when it names none or several. */
export function coveredCityIn(text: string): CoveredCity | undefined {
  const named = cityPatterns.filter(({ pattern }) => pattern.test(text));
  return named.length === 1 ? named[0]?.name : undefined;
}
