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

  onDisconnect() {
    this.game.resetSnapshotTracking();
    this.game.physics.cleanupPlayerEntities();
    this.game.ui.clearDeathLabels();
    this.game.recreateHUD();
  }
}
