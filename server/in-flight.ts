// Instances belong to one app/router and one kind of read. Authorization
// middleware provides an opaque scope. No settled value or TTL cache.
export function inFlight<T>(joined = () => {}) {
  const scopes = new WeakMap<object, Map<string, Promise<T>>>();
  return {
    forget(scope: object, key: string) {
      scopes.get(scope)?.delete(key);
    },
    read(scope: object, key: string, load: () => Promise<T>) {
      let pending = scopes.get(scope);
      if (!pending) {
        pending = new Map();
        scopes.set(scope, pending);
      }
      const current = pending.get(key);
      if (current) {
        joined();
        return current;
      }
      const result = load().finally(() => {
        if (pending.get(key) === result) pending.delete(key);
      });
      pending.set(key, result);
      return result;
    },
  };
}
