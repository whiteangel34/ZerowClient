'use strict';
/**
 * Peer-to-peer transport for friends: a hidden Electron window runs Chromium's WebRTC
 * (through PeerJS for signalling) and talks to the main process over IPC.
 *
 * Events: ready, broker-error, unavailable {peerId}, open {connId, peerId, inbound, metadata,
 * fingerprints}, data {connId, data}, binary {connId, buf}, pressure {connId, high}, close {connId}
 */
const { EventEmitter } = require('events');
const path = require('path');

/** Free public defaults: PeerJS's broker only introduces peers; STUN finds the public address. */
const DEFAULT_BROKER = { host: '0.peerjs.com', port: 443, path: '/', secure: true, key: 'peerjs' };
const DEFAULT_ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

class SocialTransport extends EventEmitter {
  constructor({ BrowserWindow, ipcMain }) {
    super();
    this.BW = BrowserWindow;
    this.ipcMain = ipcMain;
    this.win = null;
    this.queue = [];
    this.loaded = false;
    ipcMain.on('social-net', (e, ev) => {
      if (!this.win || e.sender !== this.win.webContents || !ev || typeof ev.type !== 'string') return;
      if (ev.type === 'binary') ev.buf = Buffer.from(ev.buf.buffer, ev.buf.byteOffset, ev.buf.byteLength);
      this.emit(ev.type, ev);
    });
  }

  _ensureWindow() {
    if (this.win && !this.win.isDestroyed()) return;
    this.loaded = false;
    this.win = new this.BW({
      show: false, width: 200, height: 200, skipTaskbar: true, title: 'ZerowClient friends network',
      webPreferences: {
        preload: path.join(__dirname, 'social-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true,
        backgroundThrottling: false,        // keeps timers and data channels at full speed while hidden
      },
    });
    this.win.webContents.on('will-navigate', (e) => e.preventDefault());
    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.win.webContents.once('did-finish-load', () => {
      this.loaded = true;
      for (const m of this.queue) this.win.webContents.send('social-net', m);
      this.queue.length = 0;
    });
    this.win.on('closed', () => { this.win = null; this.loaded = false; });
    this.win.loadFile(path.join(__dirname, '..', 'renderer', 'social-net.html'));
  }

  _post(m) {
    this._ensureWindow();
    if (this.loaded) this.win.webContents.send('social-net', m);
    else this.queue.push(m);
  }

  start({ id, broker, ice }) {
    this._post({ type: 'start', id, broker: { ...DEFAULT_BROKER, ...(broker || {}) }, ice: Array.isArray(ice) ? ice : DEFAULT_ICE });
  }
  stop() { if (this.win && !this.win.isDestroyed()) this._post({ type: 'stop' }); }
  connect(peerId, metadata) { this._post({ type: 'connect', peerId, metadata }); }
  send(connId, data) { this._post({ type: 'send', connId, data }); }
  sendBinary(connId, buf) { this._post({ type: 'binary', connId, buf }); }
  close(connId) { this._post({ type: 'close', connId }); }
  /** Answer a held connection offer (see the privacy gate in social-net.js). */
  replyOffer(checkId, ok) { this._post({ type: 'offer-reply', checkId, ok: !!ok }); }
  /** Signed note through the broker, without a peer-to-peer connection. */
  note(peerId, note) { this._post({ type: 'note', peerId, note }); }
  destroy() { if (this.win && !this.win.isDestroyed()) this.win.destroy(); }
}

module.exports = { SocialTransport, DEFAULT_BROKER, DEFAULT_ICE };
