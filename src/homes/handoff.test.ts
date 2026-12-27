import { expect, test } from "vitest";
import { handoffUrl } from "./handoff.ts";

// The six test Homes of spec #68, as the cached Austin Snapshots hold their addresses, and the links that opened each
// one's own page on Zillow in Chrome (docs/spikes/open-one-home-research.md, Hand tests, P2).
test.each([
  [{ line: "2006 De Verne St", zip: "78704" }, "https://www.zillow.com/homes/2006-De-Verne-St-Austin-TX-78704_rb/"],
  [{ line: "6301 Windslow Ct", zip: "78723" }, "https://www.zillow.com/homes/6301-Windslow-Ct-Austin-TX-78723_rb/"],
  [
    { line: "222 West Ave, Unit 2304", zip: "78701" },
    "https://www.zillow.com/homes/222-West-Ave-Unit-2304-Austin-TX-78701_rb/",
  ],
  [
    { line: "11716 Norwegian Wood Dr", zip: "78758" },
    "https://www.zillow.com/homes/11716-Norwegian-Wood-Dr-Austin-TX-78758_rb/",
  ],
  [{ line: "4909 Duval St", zip: "78751" }, "https://www.zillow.com/homes/4909-Duval-St-Austin-TX-78751_rb/"],
  [
    { line: "3000 Duval St, Apt 303", zip: "78705" },
    "https://www.zillow.com/homes/3000-Duval-St-Apt-303-Austin-TX-78705_rb/",
  ],
])("the Handoff opens %o's own Zillow page, unit included", (address, link) => {
  expect(handoffUrl({ ...address, city: "Austin", state: "TX" })).toBe(link);
});

// Cached Austin Homes such as these have a slash, which an address route can't hold even encoded, as %2F.
test.each([
  ["1203 W 22nd 1/2 St", "78705", "https://www.zillow.com/homes/1203-W-22nd-1-2-St-Austin-TX-78705_rb/"],
  ["2824 Rio Grande St, # 3/2", "78705", "https://www.zillow.com/homes/2824-Rio-Grande-St-3-2-Austin-TX-78705_rb/"],
])("a slash in %s becomes a word break in its link", (line, zip, link) => {
  expect(handoffUrl({ line, city: "Austin", state: "TX", zip })).toBe(link);
});

test("an address can never leave the Handoff's one path on zillow.com", () => {
  expect(handoffUrl({ line: "12 Oak St #4 ../?x=1", city: "Austin", state: "TX", zip: "78704" })).toBe(
    "https://www.zillow.com/homes/12-Oak-St-4-..-%3Fx%3D1-Austin-TX-78704_rb/",
  );
});
