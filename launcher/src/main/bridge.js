'use strict';
// Local link between the launcher and the running game (Zerow mod).
// TCP on 127.0.0.1 only, one JSON object per line, guarded by a random token.
const net = require('net');
const crypto = require('crypto');
const { EventEmitter } = require('events');

class Bridge extends EventEmitter {
  constructor() {
    super();
    this.token = crypto.randomBytes(24).toString('hex');
    this.socket = null;
    this.server = null;
    this.port = 0;
  }

  start() {
    return new Promise((resolve, reject) => {
      this.server = net.createServer((sock) => this._accept(sock));
      this.server.on('error', reject);
      this.server.listen(0, '127.0.0.1', () => { this.port = this.server.address().port; resolve(this.port); });
    });
  }

  _accept(sock) {
    let buf = '';
    let authed = false;
    sock.setEncoding('utf8');
    sock.setNoDelay(true);
    const timer = setTimeout(() => { if (!authed) sock.destroy(); }, 5000);
    sock.on('data', (chunk) => {
      buf += chunk;
      if (buf.length > (authed ? 4 * 1024 * 1024 : 8192)) { sock.destroy(); return; }   // nothing big before the token
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (!authed) {
          if (msg.type !== 'hello' || typeof msg.token !== 'string' || msg.token.length !== this.token.length ||
              !crypto.timingSafeEqual(Buffer.from(msg.token), Buffer.from(this.token))) { sock.destroy(); return; }
          authed = true; clearTimeout(timer);
          if (this.socket) this.socket.destroy();
          this.socket = sock;
          this.emit('connected', msg);
          continue;
        }
        this.emit('message', msg);
        this.emit(msg.type, msg);
      }
    });
    sock.on('close', () => { if (this.socket === sock) { this.socket = null; this.emit('disconnected'); } });
    sock.on('error', () => {});
  }

  get connected() { return !!this.socket; }

  send(obj) {
    if (!this.socket) return false;
    this.socket.write(JSON.stringify(obj) + '\n');
    return true;
  }

  stop() {
    if (this.socket) this.socket.destroy();
    if (this.server) this.server.close();
    this.socket = null; this.server = null;
  }
}

module.exports = { Bridge };
