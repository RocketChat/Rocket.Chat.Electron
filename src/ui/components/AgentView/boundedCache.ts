// shortcut: a cache past 300 entries drops its oldest entry, not its least used one; count uses if a cache thrashes.
const MAX_ENTRIES = 300;

/** Stores the value in a cache that keeps only its newest entries, so a long session does not hold every result. */
export const remember = <K, V>(cache: Map<K, V>, key: K, value: V) => {
  cache.delete(key);
  cache.set(key, value);
  // A Map iterates in insertion order, so the first key is the oldest.
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as K);
  return value;
};
