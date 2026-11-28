// Distance a fireball has flown along its path, in world units.
//
// Pure module (no PlayCanvas, no DOM) so it can be unit tested with plain node.
//
// The client clock can run slightly ahead of or behind the server (network
// jitter), so the answer is clamped to the path: a fireball whose spawn tick is
// still in the future waits at its start, and one that has flown its full reach
// waits at the end of the path until the server's next snapshot removes it.
export function projectileTravel(elapsed, speed, maxReach) {
  const traveled = elapsed * speed;
  if (!(traveled > 0)) return 0;
  return traveled < maxReach ? traveled : maxReach;
}
