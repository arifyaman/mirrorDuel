// A free list for objects that are costly to build and short-lived, such as
// effect entities with their own material. `acquire()` hands back a released
// object if there is one and builds a new one otherwise; the caller resets
// whatever state it cares about. The pool keeps at most `max` idle objects, so
// one busy moment cannot pin memory for the rest of the session.
export function createPool(create, max) {
  const free = [];
  return {
    acquire() {
      return free.length > 0 ? free.pop() : create();
    },
    // Returns false when the pool is full: the caller still owns the object
    // and must dispose of it.
    release(item) {
      if (free.length >= max) return false;
      free.push(item);
      return true;
    },
    // Hands every idle object to `dispose` and empties the pool.
    drain(dispose) {
      for (const item of free) dispose(item);
      free.length = 0;
    },
    get idle() {
      return free.length;
    },
  };
}
