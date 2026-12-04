const store = new Map();

export const cache = {
  set(key, value, minutes = 5) {
    store.set(key, { value, expires: Date.now() + minutes * 60_000 });
  },
  get(key) {
    const e = store.get(key);
    if (!e) return null;
    if (e.expires < Date.now()) { store.delete(key); return null; }
    return e.value;
  },
  delete(key) { store.delete(key); },
  clear() { store.clear(); },
};