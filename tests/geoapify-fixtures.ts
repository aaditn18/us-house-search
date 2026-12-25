/** A tiny stand-in for a map, made here: a JPEG's start and end markers around a few bytes. Never a real map. */
export const mapImage = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);

/**
 * A fake of Geoapify's static map endpoint, as its docs describe it: the image in the body on success, a JSON error
 * otherwise. Records every request it receives.
 */
export function fakeGeoapify(serve: { status?: number; contentType?: string; unreachable?: boolean } = {}) {
  const requests: URL[] = [];
  const status = serve.status ?? 200;
  const fetch = async (input: string | URL | Request) => {
    requests.push(new URL(input instanceof Request ? input.url : input));
    // Node's fetch rejects like this when the host can't be resolved.
    if (serve.unreachable) throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
    return status === 200
      ? new Response(mapImage, { headers: { "Content-Type": serve.contentType ?? "image/jpeg" } })
      : new Response(JSON.stringify({ statusCode: status, message: "Invalid apiKey" }), {
          status,
          headers: { "Content-Type": "application/json" },
        });
  };
  return { fetch, requests };
}
