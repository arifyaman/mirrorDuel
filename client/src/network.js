import { cleanNickname } from './nickname.js';

export class Network {
  constructor(client, game) {
    this.client = client;
    this.game = game;
    this.myPlayerId = 0;
    this.opponentName = null;
  }

  onJoin(myPlayerId, opponentName) {
    this.myPlayerId = myPlayerId;
    // The server already cleans names; this keeps a name from any other server
    // (or a broken UTF-8 one) short and free of control characters in the label.
    this.opponentName = cleanNickname(opponentName) || null;
    this.game.resetSnapshotTracking();
    this.game.ui.clearDeathLabels();
  }

  // The opponent is gone (left the room, or the connection dropped). Their name
  // goes with them; the next ROOM_CREATED brings the name of whoever comes next.
  // Their last reported ping goes too, so a replacement's readout stays blank
  // until the server's next PONG instead of showing the previous player's number.
  forgetOpponent() {
    this.opponentName = null;
    if (this.client) this.client.forgetOpponentPing();
  }

  onDisconnect() {
    this.forgetOpponent();
    this.game.resetSnapshotTracking();
    this.game.physics.cleanupPlayerEntities();
    this.game.ui.clearDeathLabels();
    this.game.recreateHUD();
  }
}
