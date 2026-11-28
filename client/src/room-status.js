// The status line at the top of the screen (cosmetic only): the connection state,
// and while connected, whether there is an opponent in the room. Without the room
// part an arena that is empty because the opponent left (or has not arrived yet)
// reads as "Connected" and looks like a bug. Kept free of the DOM so the rules can
// be unit tested.

export const OPPONENT_UNKNOWN = 'unknown'; // no snapshot seen yet in this room
export const OPPONENT_WAITING = 'waiting'; // alone, nobody has been here yet
export const OPPONENT_PRESENT = 'present';
export const OPPONENT_LEFT = 'left'; // was here, now gone, no replacement yet

const COLOR_OK = '#0f0';
const COLOR_PENDING = '#ff0';
const COLOR_DOWN = '#f00';

const CONNECTION_LINES = {
  disconnected: { text: 'Disconnected', color: COLOR_DOWN },
  connecting: { text: 'Connecting...', color: COLOR_PENDING },
  reconnecting: { text: 'Reconnecting...', color: COLOR_PENDING },
  connected: { text: 'Connected', color: COLOR_OK },
};

const ROOM_LINES = {
  [OPPONENT_WAITING]: { text: 'Waiting for opponent...', color: COLOR_PENDING },
  [OPPONENT_LEFT]: { text: 'Opponent left - waiting...', color: COLOR_PENDING },
};

// True when the snapshot holds a player other than the local one. Before the
// local id is known (0) nobody counts as an opponent.
export function hasOpponent(players, myId) {
  if (!myId) return false;
  for (let i = 0; i < players.length; i++) {
    if (players[i].id !== myId) return true;
  }
  return false;
}

// The opponent state after a snapshot, given the state before it.
export function nextOpponentState(prev, opponentInSnapshot) {
  if (opponentInSnapshot) return OPPONENT_PRESENT;
  if (prev === OPPONENT_PRESENT || prev === OPPONENT_LEFT) return OPPONENT_LEFT;
  return OPPONENT_WAITING;
}

// True on the one snapshot where an opponent who was in the room is first missing.
// The caller forgets their name then, so a replacement who shows up in a snapshot
// before the ROOM_CREATED carrying their own name is not labelled with the old one.
export function opponentJustLeft(prev, next) {
  return prev === OPPONENT_PRESENT && next === OPPONENT_LEFT;
}

// True when the opponent ping readout may show a number. The server only reports
// "no opponent" in its next PONG (about once per second), so without this the
// readout keeps the previous opponent's ping for up to a second after they left.
export function opponentPingVisible(connection, opponent) {
  return connection === 'connected' && opponent === OPPONENT_PRESENT;
}

// The { text, color } to show. The room part only applies while connected; an
// unknown connection state is shown as is, in the "down" colour.
export function statusLine(connection, opponent) {
  if (connection === 'connected' && ROOM_LINES[opponent]) return ROOM_LINES[opponent];
  return CONNECTION_LINES[connection] || { text: String(connection), color: COLOR_DOWN };
}
