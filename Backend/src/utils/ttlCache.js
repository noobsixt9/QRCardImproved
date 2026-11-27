/*
 * A tiny in-memory cache with a time-to-live and a hard entry cap. No dependency, no timers:
 * an entry is dropped the first time it is read after it expires, and the oldest entry is
 * evicted once the cap is reached (the Map keeps insertion order, and every write re-inserts,
 * so the first key is the least-recently written — a good-enough LRU for a short-TTL cache).
 *
 * It holds whatever value it is given and never reasons about it, so a caller must only store
 * values that are the same for every viewer it will serve them to (see publicProfileCache use).
 */
function createTtlCache({ ttlMs, max = 1000 }) {
  const store = new Map()

  const get = (key) => {
    const entry = store.get(key)
    if (!entry) return undefined
    if (entry.expires <= Date.now()) {
      store.delete(key)
      return undefined
    }
    // Touch: move to the newest position so a hot key is not evicted as "oldest".
    store.delete(key)
    store.set(key, entry)
    return entry.value
  }

  const set = (key, value) => {
    store.delete(key)
    store.set(key, { value, expires: Date.now() + ttlMs })
    if (store.size > max) store.delete(store.keys().next().value)
    return value
  }

  return {
    get,
    set,
    delete: (key) => store.delete(key),
    clear: () => store.clear(),
    get size() {
      return store.size
    },
  }
}

module.exports = { createTtlCache }
