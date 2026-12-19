// Shared cache for the camp registrations list.
// A list is "fresh" for 30 s; after that, or after a registration write, it is
// re-downloaded, but the last complete list stays readable so screens can show
// rows straight away while the refresh runs. Only successful, non-empty results
// are kept, and loads that hang are dropped, so a blocked or slow request can
// never "stick" and show an empty page.
const listCache = new Map<string, { at: number; promise: Promise<any> }>();
const lastLoaded = new Map<string, unknown>();
const TTL_MS = 30_000;
const LOAD_TIMEOUT_MS = 45_000;

/** True while a list for this key is fresh (loaded or still loading). */
export const hasFreshList = (key: string) => {
  const hit = listCache.get(key);
  return Boolean(hit && Date.now() - hit.at < TTL_MS);
};

export function getCachedList<T>(key: string, load: () => Promise<T>, fresh = false): Promise<T> {
  const hit = listCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.promise as Promise<T>;

  const promise = Promise.race([
    load(),
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('Loading registrations timed out')), LOAD_TIMEOUT_MS)
    ),
  ]);
  const entry = { at: Date.now(), promise };
  listCache.set(key, entry);
  promise.then(
    (result: any) => {
      // A newer request for the same key owns the stored list.
      if (listCache.get(key) !== entry) return;
      // Don't keep empty lists (e.g. returned before access was granted)
      if (Array.isArray(result) && result.length === 0) {
        listCache.delete(key);
        lastLoaded.delete(key);
      } else lastLoaded.set(key, result);
    },
    () => {
      if (listCache.get(key) === entry) listCache.delete(key);
    }
  );
  return promise;
}

/** The last complete list for a key, possibly out of date; never a partial load. */
export const peekCachedList = <T>(key: string): T | undefined => lastLoaded.get(key) as T | undefined;

/** Forces the next read to download again; the previous rows stay readable meanwhile. */
export const clearRegistrationListCache = () => listCache.clear();

/** Forgets everything, including the rows kept for instant display (sign-out, tests). */
export const resetRegistrationListCache = () => {
  listCache.clear();
  lastLoaded.clear();
};

const READ_PREFIX = /^(_?fetch|get|has|find|search|list|count|is|calculate|compute|build|format)/;

/** Wraps every write-style method of a service so it clears the cache afterwards. */
export function invalidateCacheOnWrites(service: Record<string, any>) {
  Object.keys(service).forEach((name) => {
    const fn = service[name];
    if (typeof fn !== 'function' || READ_PREFIX.test(name)) return;
    service[name] = function (...args: any[]) {
      const result = fn.apply(service, args);
      if (result && typeof result.then === 'function') {
        return result.finally(clearRegistrationListCache);
      }
      clearRegistrationListCache();
      return result;
    };
  });
}
