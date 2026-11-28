// What the game remembers about each player between snapshots (last health, last
// cooldowns) lives in plain records keyed by player id. These helpers drop the
// entries of players who are no longer in the room, so a replacement opponent who
// takes the same id is always seeded fresh instead of being compared against the
// player who left. Both loop in place and allocate nothing.

function isPresent(players, id) {
  for (let i = 0; i < players.length; i++) {
    if (String(players[i].id) === id) return true;
  }
  return false;
}

// Deletes every entry of `record` whose id is not in `players`.
export function forgetAbsentPlayers(record, players) {
  for (const id in record) {
    if (!isPresent(players, id)) delete record[id];
  }
}

// True when a remembered player who was dead (health <= 0) is missing from `players`,
// that is: the loser of the round has left the room.
export function deadPlayerLeft(prevHealth, players) {
  for (const id in prevHealth) {
    if (prevHealth[id] <= 0 && !isPresent(players, id)) return true;
  }
  return false;
}
