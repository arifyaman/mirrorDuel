import { swapRemove } from './swap-remove.js';
import { lifeLeft } from './effect-clock.js';

// The loop every timed particle effect runs once per frame: age each item by
// the frame's `tick.ageStep`, hand the finished ones to `retire(item, physics)`
// and drop them from the list, and call `update(item, life, tick, extra)` on
// the rest, where `life` is the remaining life from 1 (new) to 0 (done).
//
// Items are { elapsed, duration } in the same unit as `tick.ageStep`. `retire`
// and `update` should be module-level functions: `physics`, `tick` and `extra`
// (a per-frame value such as the drag factor) are passed through so that no
// closure has to be built per frame. The list order is not kept (swapRemove).
export function stepEffects(list, physics, tick, retire, update, extra) {
  for (let i = list.length - 1; i >= 0; i--) {
    const item = list[i];
    item.elapsed += tick.ageStep;
    const life = lifeLeft(item.elapsed, item.duration);
    if (life === 0) {
      retire(item, physics);
      swapRemove(list, i);
      continue;
    }
    update(item, life, tick, extra);
  }
}

// Drops every item of an effect list at once (the room was left): `destroy(item)`
// frees what the item owns, then the list is emptied in place so that anything
// holding the array sees it empty.
export function clearEffects(list, destroy) {
  for (let i = 0; i < list.length; i++) destroy(list[i]);
  list.length = 0;
}
