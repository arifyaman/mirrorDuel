// Random particle directions, shared by the death explosion, the fireball
// embers and the impact burst.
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
