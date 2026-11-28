// The list of timed effects, kept as one table so an effect cannot be updated
// every frame but forgotten when the room is left (or the other way round).
// Each entry is { name, update(physics, tick, dt), clear(physics) }; the table
// order is the per-frame update order.

export function defineEffects(entries) {
  const seen = new Set();
  for (const e of entries) {
    if (!e || typeof e.name !== 'string' || e.name === '') {
      throw new Error('effect entry needs a name');
    }
    if (seen.has(e.name)) throw new Error(`duplicate effect "${e.name}"`);
    seen.add(e.name);
    if (typeof e.update !== 'function') throw new Error(`effect "${e.name}" has no update`);
    if (typeof e.clear !== 'function') throw new Error(`effect "${e.name}" has no clear`);
  }
  return Object.freeze(entries.slice());
}

// `tick` is the shared effectTick of the frame (milliseconds), `dt` the raw
// frame time in seconds; each effect reads the one its clock uses.
export function updateEffectTable(table, physics, tick, dt) {
  for (let i = 0; i < table.length; i++) table[i].update(physics, tick, dt);
}

export function clearEffectTable(table, physics) {
  for (let i = 0; i < table.length; i++) table[i].clear(physics);
}
