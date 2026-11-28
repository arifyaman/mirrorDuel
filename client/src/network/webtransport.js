import { encodeJoinRoom, encodePlayerInput, encodePing, decodePong, MSG_JOIN_ROOM, MSG_PLAYER_INPUT, MSG_PING, MSG_STATE_SNAPSHOT, MSG_ROOM_CREATED, MSG_PONG, MSG_DISCONNECT, decodeStateSnapshot, decodeRoomCreated } from './protocol.js';
import { createDropWarner } from './drop-warning.js';
import { FRAME_HEADER_BYTES, joinPending, frameSizeAt, restAfter } from './frame-reader.js';

export const RECONNECT_DELAY_MS = 2000;

export class NetworkClient {
  constructor(serverUrl = 'localhost:4433') {
    this.serverUrl = serverUrl;
    this.wt = null;
    this.stream = null;
    this.reader = null;
    this.writer = null;
    this.state = 'disconnected';
    this.tick = 0;
    this.snapHandler = null;
    this.joinHandler = null;
    this.disconnectHandler = null;
    this.statusHandler = null;
    this.reconnectTimer = null;
    // Only the newest input of a send interval is sent, so one reused record
    // holds it instead of a queue of per-frame objects.
    this._latestInput = { moveX: 0, moveZ: 0, mouseX: 0, mouseY: 0, flags: 0 };
    this._hasInput = false;
    this.sendTimer = 0;
    this.ping = null;
    this.pingTimer = 0;
    this.opponentPing = null;
    // Remembers the resolved nickname (user-typed or random fallback) so
    // reconnect() reuses the same name instead of generating a new one.
    this._nickname = null;
    // Read buffer for length-prefixed framing
    this._readBuf = new Uint8Array();
    // Malformed frames are dropped; these make that visible in the console
    // (rate-limited, so a broken 60 Hz snapshot stream does not flood it).
    this._noteSnapshotDrop = createDropWarner('STATE_SNAPSHOT', console.warn);
    this._noteRoomCreatedDrop = createDropWarner('ROOM_CREATED', console.warn);
    // True from connect() until disconnect(): while set, a lost or failed
    // connection is retried every RECONNECT_DELAY_MS.
    this._wanted = false;
  }

  setStatus(state) {
    this.state = state;
    if (state !== 'connected') {
      this.ping = null;
      this.opponentPing = null;
    }
    if (this.statusHandler) this.statusHandler(state);
  }

  onSnap(cb) { this.snapHandler = cb; }
  onJoin(cb) { this.joinHandler = cb; }
  onDisconnect(cb) { this.disconnectHandler = cb; }
  onStatus(cb) { this.statusHandler = cb; }

  // Pins the server cert via serverCertificateHashes so the connection works
  // even when the browser doesn't trust the local CA. Only enabled when
  // VITE_HTTP_PORT is configured (local dev); left unset in production where
  // the cert is trusted and an HTTP fetch would be blocked as mixed content.
  // Falls back to normal trust-store validation if the fetch fails.
  async buildWtOptions(host) {
    const httpPort = import.meta.env.VITE_HTTP_PORT;
    if (!httpPort) return {};
    try {
      const hash = await this.fetchCertHash(host, httpPort);
      return { serverCertificateHashes: [hash] };
    } catch (err) {
      console.warn('[WT] cert hash fetch failed, falling back to trust store:', err.message);
      return {};
    }
  }

  // Returns a WebTransportHash for the leaf cert, computed from the cert the
  // server serves at http://<host>:<httpPort>/cert-pem.
  async fetchCertHash(host, httpPort) {
    const hostname = host.split(':')[0];
    const res = await fetch(`http://${hostname}:${httpPort}/cert-pem`);
    if (!res.ok) throw new Error(`cert-pem HTTP ${res.status}`);
    const pem = await res.text();
    const match = pem.match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/);
    if (!match) throw new Error('no certificate in cert-pem response');
    const der = Uint8Array.from(atob(match[1].replace(/\s/g, '')), c => c.charCodeAt(0));
    const digest = await crypto.subtle.digest('SHA-256', der);
    return { algorithm: 'sha-256', value: new Uint8Array(digest) };
  }

  async connect(nickname = null) {
    if (this.state === 'connected' || this.state === 'connecting') return;
    this._wanted = true;
    this.setStatus('connecting');
    // A frame cut short by the previous connection must not prefix the new stream.
    this._readBuf = new Uint8Array();
    this._hasInput = false;

    const host = this.serverUrl.includes(':') ? this.serverUrl : `${this.serverUrl}:4433`;

    try {
      const options = await this.buildWtOptions(host);
      this.wt = new WebTransport(`https://${host}/wt`, options);
      await this.wt.ready;

      this.stream = await this.wt.createBidirectionalStream();
      this.reader = this.stream.readable.getReader();
      this.writer = this.stream.writable.getWriter();

      this.readLoop(this.reader);
      const name = nickname || this._nickname || 'Player' + Math.floor(Math.random() * 1000);
      this._nickname = name;
      await this.sendJoin(name);
      this.setStatus('connected');
      this.pingTimer = 0;
      this.sendPing();
    } catch (err) {
      console.error('[WT] Connection error:', err.message);
      this.dropTransport();
      this.retryOrGiveUp();
    }
  }

  // Closes and forgets the current transport, if any. Safe to call twice.
  dropTransport() {
    const { wt, writer } = this;
    this.wt = null;
    this.stream = null;
    this.reader = null;
    this.writer = null;
    if (writer) writer.close().catch(() => {});
    // WebTransport.close() returns nothing and throws on a failed session.
    if (wt) { try { wt.close(); } catch { /* already closed */ } }
  }

  // After a failed or lost connection: retry while the caller still wants one.
  retryOrGiveUp() {
    if (this._wanted) {
      this.setStatus('reconnecting');
      this.reconnect();
    } else {
      this.setStatus('disconnected');
    }
  }

  // The stream behind `reader` ended, errored or was closed by the server.
  // Ignored when that reader is no longer the current one (disconnect() or a
  // newer connection already replaced it), so a late end cannot tear down a
  // fresh connection.
  connectionLost(reader, reason) {
    if (!reader || reader !== this.reader) return;
    this.dropTransport();
    if (this.disconnectHandler) this.disconnectHandler(reason);
    this.retryOrGiveUp();
  }

  async readLoop(reader) {
    let reason = 'Connection closed';
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        // Frames are read in place (see frame-reader.js): a payload is a view
        // into `buf`, valid only while its handler runs. The decoders read
        // everything they need out of it before they return.
        const buf = joinPending(this._readBuf, value);
        let off = 0;
        for (let size = frameSizeAt(buf, off); size > 0; size = frameSizeAt(buf, off)) {
          const msgType = buf[off + 4];
          const payload = buf.subarray(off + FRAME_HEADER_BYTES, off + size);
          off += size;
          switch (msgType) {
            case MSG_STATE_SNAPSHOT:
              this.handleSnapshot(payload);
              break;
            case MSG_ROOM_CREATED:
              this.handleRoomCreated(payload);
              break;
            case MSG_PONG:
              this.handlePong(payload);
              break;
            case MSG_DISCONNECT:
              this.connectionLost(reader, 'Server disconnected');
              return;
          }
          // A handler that dropped this connection ends the loop: the rest of
          // the chunk belongs to a stream nobody listens to any more, and a
          // newer connection may already own the read buffer.
          if (reader !== this.reader) return;
        }
        // Nothing consumed: keep the bytes as they are (the chunk is ours).
        this._readBuf = off === 0 ? buf : restAfter(buf, off);
      }
    } catch (err) {
      console.error('[WT] Read error:', err);
      reason = 'Connection error';
    }
    this.connectionLost(reader, reason);
  }

  disconnect() {
    this._wanted = false;
    this.dropTransport();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.setStatus('disconnected');
  }

  reconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      await this.connect(this._nickname);
    }, RECONNECT_DELAY_MS);
  }

  async wrapAndWrite(msgType, data) {
    const msg = new Uint8Array(5 + data.length);
    const fullLen = 1 + data.length;
    msg[0] = (fullLen >> 24) & 0xff;
    msg[1] = (fullLen >> 16) & 0xff;
    msg[2] = (fullLen >> 8) & 0xff;
    msg[3] = fullLen & 0xff;
    msg[4] = msgType;
    msg.set(data, 5);
    await this.writer.write(msg);
  }

  async sendJoin(name) {
    if (!this.writer) return;
    await this.wrapAndWrite(MSG_JOIN_ROOM, encodeJoinRoom(name));
  }

  async sendPing() {
    if (!this.writer || this.state !== 'connected') return;
    try {
      await this.wrapAndWrite(MSG_PING, encodePing(performance.now(), this.ping === null ? -1 : this.ping));
    } catch (err) {
      console.error('[WT] Ping write error:', err);
    }
  }

  handlePong(payload) {
    const result = decodePong(payload);
    if (!result) return;
    this.ping = performance.now() - result.sentAt;
    // opponentPing is null if the server didn't include it (older payload);
    // -1 means "included but not yet known" - either way, treat as unknown.
    if (result.opponentPing !== null) {
      this.opponentPing = result.opponentPing >= 0 ? result.opponentPing : null;
    }
  }

  // The opponent left the room: their last reported ping is no longer about
  // anyone. Our own ping is untouched. The server's next PONG fills it in again
  // (-1, so still unknown, until a replacement has reported a ping of its own).
  forgetOpponentPing() {
    this.opponentPing = null;
  }

  handleSnapshot(payload) {
    const snapshot = decodeStateSnapshot(payload);
    if (!snapshot) {
      this._noteSnapshotDrop(performance.now());
      return;
    }
    if (this.snapHandler) {
      this.snapHandler(snapshot.tick, snapshot.players, snapshot.projectiles, snapshot.events);
    }
  }

  handleRoomCreated(payload) {
    const result = decodeRoomCreated(payload);
    if (!result) {
      this._noteRoomCreatedDrop(performance.now());
      return;
    }
    if (this.joinHandler) {
      this.joinHandler(result.roomId, result.myPlayerId, result.opponentName, result.obstacleGrid, result.gridWidth, result.gridHeight);
    }
  }

  update(dt, moveX, moveZ, mouseX, mouseY, flags) {
    if (this.state !== 'connected' || !this.writer) return;
    this.tick++;
    const latest = this._latestInput;
    latest.moveX = moveX;
    latest.moveZ = moveZ;
    latest.mouseX = mouseX;
    latest.mouseY = mouseY;
    latest.flags = flags;
    this._hasInput = true;
    this.sendTimer += dt;
    if (this.sendTimer >= 0.016) {
      this.sendTimer = 0;
      this.flushInputs();
    }
    this.pingTimer += dt;
    if (this.pingTimer >= 1.0) {
      this.pingTimer = 0;
      this.sendPing();
    }
  }

  async flushInputs() {
    if (!this.writer || this.state !== 'connected') return;
    if (!this._hasInput) return;
    const latest = this._latestInput;
    this._hasInput = false;
    const data = encodePlayerInput(this.tick, latest.moveX, latest.moveZ, latest.mouseX, latest.mouseY, latest.flags);
    // Captured before the await: a write that fails late must not tear down a newer connection.
    const reader = this.reader;
    try {
      await this.wrapAndWrite(MSG_PLAYER_INPUT, data);
    } catch (err) {
      console.error('[WT] Write error:', err);
      this.connectionLost(reader, 'Connection error');
    }
  }
}
