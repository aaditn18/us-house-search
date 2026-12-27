// Loaded with `node --import` into a command under test, so the command can never reach a provider: every network
// call it makes fails, as an unreachable network does.
globalThis.fetch = async () => {
  throw new TypeError("fetch failed: the network is off in tests");
};
