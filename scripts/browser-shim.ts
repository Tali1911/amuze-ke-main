// The page hooks import the browser database client, which expects localStorage.
// Scripts and tests only use the pure merge rules, so an empty stand-in is enough.
const store = globalThis as { localStorage?: unknown };
store.localStorage ??= { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
