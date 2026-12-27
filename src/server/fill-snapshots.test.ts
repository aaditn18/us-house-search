import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { emptyCacheDir } from "../../tests/rentcast-fixtures.ts";

// The command as `npm run fill-snapshots` runs it, with no key in its environment, so it can never reach a provider.
async function fill(city: string): Promise<{ code: number; stderr: string }> {
  const env = { PATH: process.env.PATH ?? "", CACHE_DIR: await emptyCacheDir() };
  const script = fileURLToPath(new URL("./fill-snapshots.ts", import.meta.url));
  return promisify(execFile)(process.execPath, [script, city], { env }).then(
    ({ stderr }) => ({ code: 0, stderr }),
    (error: { code: number; stderr: string }) => ({ code: error.code, stderr: error.stderr }),
  );
}

test.each(["Austin", "Texas", "Springfield, XX"])(
  "fill-snapshots refuses %s, which isn't a city and its state",
  async (city) => {
    const { code, stderr } = await fill(city);

    expect(code).toBe(1);
    expect(stderr).toContain('Name one US city and its two-letter state, as "City, ST".');
  },
);

test("fill-snapshots takes any city with its state, and asks for the RentCast key before any request", async () => {
  const { code, stderr } = await fill("Boise, ID");

  expect(code).toBe(1);
  expect(stderr).toContain("Set RENTCAST_API_KEY");
});
