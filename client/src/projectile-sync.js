// Bookkeeping for the fireballs in a snapshot, kept free of engine imports so
// it can be unit tested: which ids are new, which stay, which the server
// dropped. Entity work is done by the two callbacks.

// Ids present in the snapshot being applied. Reused across snapshots so the
// 60Hz apply path allocates nothing while no fireball spawns or dies.
const liveIds = new Set();

// store:  Map of projectile id -> per-fireball data, updated in place.
// create(ctx, proj) returns the data to store for a fireball seen for the
//   first time.
// remove(ctx, id, data) is called once for each stored fireball missing from
//   the snapshot, before its entry is deleted.
// ctx is passed through untouched, so callers can use module-level callbacks
// instead of allocating closures per snapshot.
export function syncProjectiles(store, projectiles, ctx, create, remove) {
  liveIds.clear();

  for (let i = 0; i < projectiles.length; i++) {
    const proj = projectiles[i];
    liveIds.add(proj.id);
    if (!store.has(proj.id)) store.set(proj.id, create(ctx, proj));
  }

  // Deleting the current entry while iterating a Map is well defined, so the
  // dropped fireballs are removed in the same pass.
  for (const [id, data] of store) {
    if (liveIds.has(id)) continue;
    remove(ctx, id, data);
    store.delete(id);
  }
}
