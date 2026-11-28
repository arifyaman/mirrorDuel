// Random particle directions, offsets, ranges and colour picks, shared by the death explosion, the
// fireball trail, embers and impact burst, and the dash ghosts.
//
// The direction is a unit vector from two uniform angles (theta around the
// axis, phi from the pole). That clusters slightly toward the Z poles, which
// is the look these effects have always had, so it is kept on purpose.

// Scratch result, overwritten by every call: read x/y/z before calling again.
const dir = { x: 0, y: 0, z: 1 };

// Returns the shared scratch vector holding a random unit direction.
// `rand` is injectable for tests and is called twice (theta, then phi).
export function randomDirection(rand = Math.random) {
  const theta = rand() * Math.PI * 2;
  const phi = rand() * Math.PI;
  const sinPhi = Math.sin(phi);
  dir.x = sinPhi * Math.cos(theta);
  dir.y = sinPhi * Math.sin(theta);
  dir.z = Math.cos(phi);
  return dir;
}

// Returns a random offset centred on zero, uniform in [-spread / 2, spread / 2).
// Used for spawn jitter and sideways drift: `spread` is the full width of the
// range, not its half width. `rand` is injectable for tests and is called once.
export function randomSpread(spread, rand = Math.random) {
  return (rand() - 0.5) * spread;
}

// Returns a random value uniform in [min, min + range).
// Used for particle sizes, speeds and lifetimes: `range` is the width of the
// range, not its upper end. `rand` is injectable for tests and is called once.
export function randomRange(min, range, rand = Math.random) {
  return min + rand() * range;
}

// Returns a random element of a non-empty list, each equally likely.
// Used to pick a spark or trail tone. The index is clamped so a `rand` that
// returns exactly 1 still picks the last element instead of `undefined`.
// `rand` is injectable for tests and is called once.
export function randomPick(list, rand = Math.random) {
  const last = list.length - 1;
  const i = Math.floor(rand() * list.length);
  return list[i > last ? last : i];
}
