/** A US city and its two-letter state, as "City, ST": any city, checked only for a real state. */
export type City = `${string}, ${string}`;

// The 50 states and DC, as USPS abbreviates them, which is how RentCast and Geoapify take a state.
const states = new Set(
  (
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR " +
    "PA RI SC SD TN TX UT VT VA WA WV WI WY"
  ).split(" "),
);

/** The text as a City, with its spaces tidied and its state in capitals, or null when it isn't "City, ST". */
export function cityOf(text: string): City | null {
  const at = text.lastIndexOf(",");
  const name = text.slice(0, at).replaceAll(/\s+/g, " ").trim();
  const state = text
    .slice(at + 1)
    .trim()
    .toUpperCase();
  return at > 0 && name !== "" && states.has(state) ? (`${name}, ${state}` as City) : null;
}

/** A City's name and state apart, as RentCast takes them. */
export function partsOf(city: City): { city: string; state: string } {
  const at = city.lastIndexOf(",");
  return { city: city.slice(0, at), state: city.slice(at + 2) };
}
