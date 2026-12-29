// Small JSON store on top of localStorage. Never throws: a phone in private
// mode or out of space must not stop the count.
const PREFIX = 'popis.';

export function createStore(storage) {
  return {
    get(key, fallback = null) {
      try {
        const raw = storage.getItem(PREFIX + key);
        return raw === null || raw === undefined ? fallback : JSON.parse(raw);
      } catch (err) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        storage.setItem(PREFIX + key, JSON.stringify(value));
        return true;
      } catch (err) {
        return false;
      }
    },
    remove(key) {
      try { storage.removeItem(PREFIX + key); } catch (err) { /* nothing to do */ }
    },
  };
}
