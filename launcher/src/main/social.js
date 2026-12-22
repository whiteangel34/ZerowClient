'use strict';
/**
 * ZerowClient friends: friend list, live status, chat, invites, and joining a friend's
 * singleplayer world.
 *
 * Network model (like Essential): players connect directly to each other over encrypted
 * WebRTC data channels (see social-transport.js). A broker only introduces the two PCs.
 *
 * Identity: every connection is verified with Mojang's session server the same way a
 * Minecraft server verifies a joining player (join / hasJoined). The proof is bound to
 * both sides' DTLS certificate fingerprints, so a broker or anyone in the middle can
 * neither fake an account nor take over a verified connection.
 *
 * World joining: the host's game opens its world to LAN on a local port. The guest's
 * launcher listens on 127.0.0.1 and tunnels every TCP connection over its own data
 * channel, authorised by a one-time token sent over the verified control connection.
 */
const { EventEmitter } = require('events');
const crypto = require('crypto');
const secure = require('./secure-store');
const net = require('net');
const fs = require('fs');
const path = require('path');

const PROTO = 1;
const AUTH_TIMEOUT = 25000;
const POLL_MS = 20000;
const NOTE_RESEND = 5 * 60 * 1000;           // how often an unanswered friend request is sent again
const PROOF_WINDOW = 2 * 60 * 1000;          // a signed request / connection offer is valid this long
const DECLINE_TTL = 30 * 24 * 3600 * 1000;   // declined: their requests are ignored for 30 days
const TOKEN_TTL = 10 * 60 * 1000;
const INVITE_TTL = 15 * 60 * 1000;
const JOIN_REQ_TTL = 90 * 1000;
const MAX_CHAT = 300;
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;

const dashless = (u) => String(u || '').replace(/-/g, '').toLowerCase();
// Broker id: a one-way hash of the Minecraft UUID, so the broker (a third party by default) never
// sees which accounts are online or who contacts whom. Friends compute it from the UUID they know.
const peerIdOf = (uuid) => 'zerow-' + crypto.createHash('sha256').update('zerow-peer-v2|' + dashless(uuid)).digest('hex').slice(0, 32);
const rid = () => crypto.randomBytes(9).toString('base64url');

/** Minecraft's server-id hash: SHA-1 as a signed two's-complement hex number. */
function mcHash(str) {
  const h = crypto.createHash('sha1').update(str).digest();
  const neg = (h[0] & 0x80) !== 0;
  if (neg) {
    for (let i = 0; i < h.length; i++) h[i] = ~h[i] & 0xff;
    for (let i = h.length - 1; i >= 0; i--) { h[i] = (h[i] + 1) & 0xff; if (h[i] !== 0) break; }
  }
  const hex = h.toString('hex').replace(/^0+/, '') || '0';
  return (neg ? '-' : '') + hex;
}

/** Binds a proof to this exact connection: both nonces and both certificate fingerprints. */
function serverIdFor(nonceA, nonceB, fpA, fpB) {
  return mcHash(['zerow-friends-v1', ...[nonceA, nonceB].sort(), ...[fpA, fpB].sort()].join('|'));
}
/** Mojang proof for a friend request note (no connection involved). */
const noteServerId = (from, to, ts, nonce) => mcHash(['zerow-note-v1', from, to, ts, nonce].join('|'));
/** Mojang proof for a connection offer, used until two friends share a key. */
const connServerId = (from, to, ts, nonce) => mcHash(['zerow-conn-v1', from, to, ts, nonce].join('|'));
/** Connection offer signed with the key two friends share. */
const connMac = (key, from, to, ts, nonce) => crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(['zerow-conn-v1', from, to, ts, nonce].join('|')).digest('hex');

// ------------------------------------------------------------------ Mojang (production)
const SESSION = 'https://sessionserver.mojang.com/session/minecraft';
const T = () => AbortSignal.timeout(10000);   // never let a stalled Mojang request hang a friend action
const mojang = {
  async join(account, serverId) {
    const r = await fetch(`${SESSION}/join`, {
      signal: T(), method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: account.accessToken, selectedProfile: dashless(account.uuid), serverId }),
    });
    if (r.status !== 204 && r.status !== 200) throw new Error(`Mojang refused the login check (${r.status})`);
  },
  async hasJoined(name, serverId) {
    const r = await fetch(`${SESSION}/hasJoined?username=${encodeURIComponent(name)}&serverId=${encodeURIComponent(serverId)}`, { signal: T() });
    if (r.status !== 200) return null;
    const j = await r.json();
    return { uuid: dashless(j.id), name: j.name };
  },
  async lookup(name) {
    const r = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`, { signal: T() });
    if (r.status === 404 || r.status === 204) return null;   // no such account
    if (r.status !== 200) throw new Error(`Mojang's name lookup is busy right now (${r.status}). Try again in a minute.`);
    const j = await r.json();
    return { uuid: dashless(j.id), name: j.name };
  },
  async skin(uuid) {
    const r = await fetch(`${SESSION}/profile/${dashless(uuid)}`, { signal: T() });
    if (r.status !== 200) return null;
    const j = await r.json();
    const tex = (j.properties || []).find((p) => p.name === 'textures');
    if (!tex) return null;
    const t = JSON.parse(Buffer.from(tex.value, 'base64').toString('utf8'));
    const url = t.textures && t.textures.SKIN && t.textures.SKIN.url;
    if (!url || !/^https?:\/\/textures\.minecraft\.net\//.test(url)) return null;
    const png = Buffer.from(await (await fetch(url.replace(/^http:/, 'https:'))).arrayBuffer());
    return { png, slim: !!(t.textures.SKIN.metadata && t.textures.SKIN.metadata.model === 'slim') };
  },
};

/**
 * Test identity provider (ZEROW_SOCIAL_TEST=1 only): offline-mode identities, no Mojang.
 * Used by the automated two-player tests; never enabled by the app itself.
 */
function testVerifier(offlineUuid) {
  return {
    async join() {},
    async hasJoined(name) { return { uuid: dashless(offlineUuid(name)), name }; },
    async lookup(name) { return NAME_RE.test(name) ? { uuid: dashless(offlineUuid(name)), name } : null; },
    async skin() { return null; },
  };
}

// ------------------------------------------------------------------ store
/**
 * Friends, requests, chat history and friend keys: encrypted on disk (secure-store.js).
 * If the file is encrypted but the key is not available right now, nothing is written, so it
 * can never be replaced by an empty list.
 */
class Store {
  constructor(file) {
    this.file = file;
    this.data = { friends: {}, incoming: {}, outgoing: {}, chats: {}, declined: {}, settings: { openToFriends: false, requests: 'everyone' } };
    const r = secure.readJson(file);
    this.locked = r.locked;
    if (r.data && typeof r.data === 'object') Object.assign(this.data, r.data);
    else if (r.damaged) { try { fs.copyFileSync(file, `${file}.damaged-${Date.now()}`); } catch { /* ignore */ } }
    for (const k of ['friends', 'incoming', 'outgoing', 'chats', 'declined']) this.data[k] = this.data[k] || {};
    this.data.settings = { openToFriends: false, requests: 'everyone', ...(this.data.settings || {}) };
    if (r.data && !r.encrypted && secure.available()) { secure.shred(file); this._write(); }   // old plain file: encrypt it now
  }
  _write() {
    if (this.locked) return;
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); secure.writeJson(this.file, this.data); } catch { /* best effort */ }
  }
  save() {
    clearTimeout(this._t);
    this._t = setTimeout(() => this._write(), 150);
  }
  flush() { clearTimeout(this._t); this._write(); }
}

// ------------------------------------------------------------------ service
class Social extends EventEmitter {
  /**
   * opts: { dir, transport, verifier, getAccount: async () => account|null, brokerConfig: () => cfg }
   */
  constructor(opts) {
    super();
    this.opts = opts;
    this.transport = opts.transport;
    this.v = opts.verifier || mojang;
    this.dir = opts.dir;
    this.me = null;
    this.account = null;
    this.enabled = false;
    this.reason = 'Starting';
    this.ready = false;
    this.conns = new Map();          // connId -> conn state
    this.byUuid = new Map();         // uuid -> connId (verified control connection)
    this.status = new Map();         // uuid -> status
    this.connecting = new Set();     // uuids with a pending outgoing control connection
    this.tokens = new Map();         // host: token -> { uuid, expires }
    this.tunnels = new Map();        // connId -> { socket, side }
    this.invites = new Map();        // received: uuid -> invite
    this.sentInvites = new Map();    // host: uuid -> expires
    this.joinReqs = new Map();       // host: uuid -> { rid, at }
    this.pendingJoins = new Map();   // guest: rid -> { resolve, reject, timer }
    this.noteSentAt = new Map();     // uuid -> when a request note was last sent
    this.seen = new Map();           // nonces already used (no replays)
    this.verifyPer = new Map();      // uuid -> last Mojang check (rate limit)
    this.myStatus = { app: 'launcher' };
    this.hosting = { open: false, port: 0 };
    this.skins = new Map();
    this.unread = new Map();
    this._bindTransport();
  }

  // ---------------------------------------------------------------- lifecycle
  async start() {
    this.stop();
    const acc = await this.opts.getAccount();
    this.account = acc;
    if (!acc) { this.enabled = false; this.reason = 'Add an account to use friends.'; return this._changed(); }
    if (acc.type !== 'msa' && !this.opts.test) {
      this.enabled = false;
      this.reason = 'Friends need a Microsoft account: that is how ZerowClient proves who you are.';
      return this._changed();
    }
    this.me = { uuid: dashless(acc.uuid), name: acc.name };
    this.store = new Store(path.join(this.dir, `friends-${this.me.uuid}.json`));
    fs.rmSync(path.join(this.dir, 'skins'), { recursive: true, force: true });   // skin cache of older versions
    this.enabled = true;
    this.reason = 'Connecting';
    this.transport.start({ id: peerIdOf(this.me.uuid), ...this.opts.brokerConfig() });
    this._poll = setInterval(() => this._pollFriends(), POLL_MS);
    this._sweep = setInterval(() => this._sweepExpired(), 15000);
    this._changed();
  }

  stop() {
    clearInterval(this._poll); clearInterval(this._sweep);
    for (const id of [...this.conns.keys()]) this.transport.close(id);
    for (const t of this.tunnels.values()) t.socket && t.socket.destroy();
    for (const s of this._guestServers || []) s.close();
    this._guestServers = [];
    this.conns.clear(); this.byUuid.clear(); this.status.clear(); this.connecting.clear(); this.tunnels.clear();
    if (this.store) this.store.flush();
    this.ready = false;
    this.transport.stop();
  }

  // ---------------------------------------------------------------- transport events
  _bindTransport() {
    const t = this.transport;
    t.on('ready', () => { this.ready = true; this.reason = ''; this._changed(); this._pollFriends(); });
    t.on('broker-error', (e) => {
      this.ready = false;
      this.reason = e.errType === 'unavailable-id'
        ? 'Friends are already active in ZerowClient on another PC with this account.'
        : `Cannot reach the friends network (${e.message || e.errType}). Retrying...`;
      this._changed();
    });
    t.on('unavailable', ({ peerId }) => {
      const u = this._uuidFor(peerId);
      if (u) { this.connecting.delete(u); this._setOffline(u); }
    });
    t.on('open', (c) => this._onOpen(c));
    t.on('note', ({ peerId, note }) => { this._onNote(peerId, note).catch(() => {}); });
    t.on('offer-check', ({ checkId, peerId, metadata }) => {
      this._checkOffer(peerId, metadata).then((ok) => t.replyOffer(checkId, ok), () => t.replyOffer(checkId, false));
    });
    t.on('data', ({ connId, data }) => this._onData(connId, data));
    t.on('binary', ({ connId, buf }) => {
      const tun = this.tunnels.get(connId);
      if (tun && tun.socket && !tun.socket.destroyed) tun.socket.write(buf);
    });
    t.on('pressure', ({ connId, high }) => {
      const tun = this.tunnels.get(connId);
      if (tun && tun.socket) high ? tun.socket.pause() : tun.socket.resume();
    });
    t.on('close', ({ connId }) => this._onClose(connId));
  }

  _onOpen({ connId, peerId, inbound, metadata, fingerprints }) {
    if (!this.enabled || !this.me) return this.transport.close(connId);
    const md = metadata || {};
    if (md.kind === 'tunnel') return this._onTunnelOpen(connId, peerId, inbound, md);
    const c = {
      id: connId, peerId, inbound, fp: fingerprints || {}, state: 'hello',
      nonce: crypto.randomBytes(16).toString('hex'), theirs: null, provedMe: false, provedThem: false,
    };
    this.conns.set(connId, c);
    c.timer = setTimeout(() => { if (c.state !== 'auth') this.transport.close(connId); }, AUTH_TIMEOUT);
    this.transport.send(connId, { t: 'hello', v: PROTO, uuid: this.me.uuid, name: this.me.name, nonce: c.nonce, client: 'zerow' });
  }

  async _onData(connId, m) {
    const c = this.conns.get(connId);
    if (!c || !m || typeof m !== 'object' || typeof m.t !== 'string') return;
    if (c.state !== 'auth') return this._handshake(c, m);
    const u = c.uuid;
    const friend = !!this.store.data.friends[u];
    switch (m.t) {
      case 'status':
        if (friend) { this.status.set(u, sanitizeStatus(m.status)); this._changed(); }
        break;
      case 'friend-req':
        if (friend) { this.transport.send(connId, { t: 'friend-accept' }); this._shareKey(c); break; }
        if (this.store.data.outgoing[u]) { this._makeFriends(u, c.name); this.transport.send(connId, { t: 'friend-accept' }); this._shareKey(c); break; }
        if (!this.store.data.incoming[u] && Object.keys(this.store.data.incoming).length < 200) {
          this.store.data.incoming[u] = { uuid: u, name: c.name, at: Date.now() };
          this.store.save();
          this._notify({ kind: 'request', uuid: u, name: c.name, text: `${c.name} wants to be your friend` });
          this._changed();
        }
        break;
      case 'friend-accept':
        if (this.store.data.outgoing[u] || friend) {
          if (!friend) this._notify({ kind: 'friend', uuid: u, name: c.name, text: `${c.name} accepted your friend request` });
          this._makeFriends(u, c.name);
          this._shareKey(c);
        }
        break;
      case 'key':
        // the key both friends sign connection offers with, chosen by the one with the lower id
        if (friend && u < this.me.uuid && typeof m.k === 'string' && /^[0-9a-f]{64}$/.test(m.k) && this.store.data.friends[u].key !== m.k) {
          this.store.data.friends[u].key = m.k;
          this.store.save();
        }
        break;
      case 'friend-decline':
        if (this.store.data.outgoing[u]) { delete this.store.data.outgoing[u]; this.store.save(); this._changed(); }
        break;
      case 'friend-remove':
        if (friend) { delete this.store.data.friends[u]; this.status.delete(u); this.store.save(); this._changed(); }
        break;
      case 'msg': {
        if (!friend || typeof m.text !== 'string' || !m.id) break;
        const text = m.text.slice(0, 500);
        const id = String(m.id).slice(0, 40);
        const log = this._chat(u);
        if (!log.some((x) => x.id === id)) {
          log.push({ id, from: u, text, at: Date.now() });
          this._trimChat(u);
          this.unread.set(u, (this.unread.get(u) || 0) + 1);
          this.store.save();
          this._notify({ kind: 'msg', uuid: u, name: c.name, text });
          this.emit('chat', u);
        }
        this.transport.send(connId, { t: 'ack', id });
        this._changed();
        break;
      }
      case 'ack': {
        const x = this._chat(u).find((y) => y.id === m.id && y.from === this.me.uuid);
        if (x && !x.delivered) { x.delivered = true; this.store.save(); this._changed(); this.emit('chat', u); }
        break;
      }
      case 'invite':
        if (!friend) break;
        this.invites.set(u, { uuid: u, name: c.name, world: String(m.world || 'their world').slice(0, 80), version: String(m.version || '').slice(0, 24), at: Date.now() });
        this._notify({ kind: 'invite', uuid: u, name: c.name, text: `${c.name} invited you to ${m.world ? `"${String(m.world).slice(0, 80)}"` : 'their world'}` });
        this._changed();
        break;
      case 'join-req':
        // only the request id comes from the network; "answered" is set by this player's own Allow/Deny click
        if (friend && typeof m.rid === 'string') await this._onJoinRequest(c, { rid: m.rid.slice(0, 24) });
        break;
      case 'join-ok': case 'join-no': {
        const p = this.pendingJoins.get(m.rid);
        if (!p || p.uuid !== u) break;              // a reply only counts from the friend that was asked
        clearTimeout(p.timer); this.pendingJoins.delete(m.rid);
        m.t === 'join-ok' ? p.resolve(m) : p.reject(new Error(typeof m.reason === 'string' && m.reason ? m.reason.slice(0, 160) : `${c.name} declined`));
        break;
      }
      default: break;
    }
  }

  async _handshake(c, m) {
    try {
      if (m.t === 'hello' && c.state === 'hello') {
        const u = dashless(m.uuid);
        if (m.v !== PROTO || !/^[0-9a-f]{32}$/.test(u) || !NAME_RE.test(String(m.name || '')) || typeof m.nonce !== 'string' || m.nonce.length < 16) return this.transport.close(c.id);
        if (peerIdOf(u) !== c.peerId || u === this.me.uuid) return this.transport.close(c.id);   // must match the broker id it connected as
        c.claim = { uuid: u, name: m.name };
        c.theirs = m.nonce.slice(0, 64);
        c.state = 'proving';
        const fpMine = c.fp.local || '', fpTheirs = c.fp.remote || '';
        c.serverId = serverIdFor(c.nonce, c.theirs, fpMine, fpTheirs);
        await this.v.join(this.account, c.serverId);
        c.provedMe = true;
        this.transport.send(c.id, { t: 'proof' });
        if (c.earlyProof) await this._checkProof(c);
      } else if (m.t === 'proof') {
        if (c.state !== 'proving' || !c.provedMe) { c.earlyProof = true; return; }
        await this._checkProof(c);
      }
    } catch (e) {
      this.transport.close(c.id);
      if (c.state === 'proving') this.emit('log', `friend handshake failed: ${e.message}`);
    }
  }

  async _checkProof(c) {
    const who = await this.v.hasJoined(c.claim.name, c.serverId);
    if (!who || who.uuid !== c.claim.uuid) { this.transport.close(c.id); return; }
    clearTimeout(c.timer);
    c.state = 'auth'; c.uuid = who.uuid; c.name = who.name;
    this.connecting.delete(c.uuid);
    // one verified connection per friend; both sides keep the one started by the lower id
    const prevId = this.byUuid.get(c.uuid);
    if (prevId && prevId !== c.id && this.conns.has(prevId)) {
      const prev = this.conns.get(prevId);
      const starter = (x) => (x.inbound ? peerIdOf(x.uuid) : peerIdOf(this.me.uuid));
      // connection ids are shared by both ends, so both pick the same survivor
      const keepNew = starter(c) < starter(prev) || (starter(c) === starter(prev) && c.id < prev.id);
      if (!keepNew) { this.transport.close(c.id); return; }
      this.byUuid.set(c.uuid, c.id);
      this.transport.close(prevId);
    } else this.byUuid.set(c.uuid, c.id);
    this._onVerified(c);
  }

  _onVerified(c) {
    const u = c.uuid, d = this.store.data;
    if (d.friends[u]) {
      if (d.friends[u].name !== c.name) { d.friends[u].name = c.name; this.store.save(); }
      this.transport.send(c.id, { t: 'status', status: this._publicStatus() });
      // deliver chat messages written while they were offline
      for (const x of this._chat(u)) if (x.from === this.me.uuid && !x.delivered) this.transport.send(c.id, { t: 'msg', id: x.id, text: x.text });
      if (!this.status.has(u)) this.status.set(u, { app: 'launcher' });
      this._shareKey(c);
      this._loadSkin(u);
      this._notify({ kind: 'online', uuid: u, name: c.name, text: `${c.name} is online`, quiet: true });
    } else if (d.outgoing[u]) {
      this.transport.send(c.id, { t: 'friend-req', name: this.me.name });
    }
    this._changed();
  }

  _onClose(connId) {
    const tun = this.tunnels.get(connId);
    if (tun) { this.tunnels.delete(connId); if (tun.socket && !tun.socket.destroyed) tun.socket.destroy(); return; }
    const c = this.conns.get(connId);
    if (!c) return;
    clearTimeout(c.timer);
    this.conns.delete(connId);
    if (c.uuid && this.byUuid.get(c.uuid) === connId) {
      this.byUuid.delete(c.uuid);
      this._setOffline(c.uuid);
    }
    if (c.claim) this.connecting.delete(c.claim.uuid);
  }

  _setOffline(u) {
    if (this.byUuid.has(u)) return;
    const had = this.status.has(u);
    this.status.delete(u);
    if (had) this._changed();
  }

  _pollFriends() {
    if (!this.enabled || !this.ready) return;
    const d = this.store.data;
    for (const u of Object.keys(d.friends)) {
      if (this.byUuid.has(u) || this.connecting.has(u)) continue;
      this.connecting.add(u);
      this._connectTo(u, { kind: 'control' }).catch(() => this.connecting.delete(u));
      setTimeout(() => this.connecting.delete(u), AUTH_TIMEOUT + 5000);
    }
    // people you asked: a signed note now and then, never a connection (that would show them your IP)
    for (const u of Object.keys(d.outgoing)) if (!d.friends[u]) this._sendRequestNote(u, false).catch(() => {});
  }

  _sweepExpired() {
    const now = Date.now();
    for (const [k, v] of this.tokens) if (v.expires < now) this.tokens.delete(k);
    for (const [k, v] of this.invites) if (now - v.at > INVITE_TTL) this.invites.delete(k);
    for (const [k, v] of this.sentInvites) if (v < now) this.sentInvites.delete(k);
    let changed = false;
    for (const [k, v] of this.joinReqs) if (now - v.at > JOIN_REQ_TTL) { this.joinReqs.delete(k); changed = true; }
    if (changed) this._changed();
  }

  // ---------------------------------------------------------------- user actions
  async addFriend(name) {
    this._need();
    name = String(name || '').trim();
    if (!NAME_RE.test(name)) throw new Error('That is not a valid Minecraft name.');
    if (name.toLowerCase() === this.me.name.toLowerCase()) throw new Error('That is you.');
    const who = await this.v.lookup(name);
    if (!who) throw new Error(`No Minecraft account is called "${name}".`);
    const d = this.store.data;
    if (d.friends[who.uuid]) throw new Error(`${who.name} is already your friend.`);
    if (d.incoming[who.uuid]) return this.accept(who.uuid);
    d.outgoing[who.uuid] = { uuid: who.uuid, name: who.name, at: Date.now() };
    if (d.declined) delete d.declined[who.uuid];
    this.store.save();
    const cid = this.byUuid.get(who.uuid);
    if (cid) this.transport.send(cid, { t: 'friend-req', name: this.me.name });
    else await this._sendRequestNote(who.uuid, true).catch(() => {});
    this._changed();
    return { name: who.name };
  }

  accept(uuid) {
    this._need();
    const u = dashless(uuid), r = this.store.data.incoming[u];
    if (!r) throw new Error('That request is gone.');
    this._makeFriends(u, r.name);
    const cid = this.byUuid.get(u);
    if (cid) { this.transport.send(cid, { t: 'friend-accept' }); this._onVerified(this.conns.get(cid)); }
    else this._pollFriends();      // you accepted: now you connect to them (they asked, so they expect you)
    return { name: r.name };
  }

  decline(uuid) {
    this._need();
    const u = dashless(uuid), d = this.store.data;
    const r = d.incoming[u] || d.outgoing[u];
    if (d.incoming[u]) { d.declined = d.declined || {}; d.declined[u] = Date.now(); }   // quietly: they are not told
    delete d.incoming[u]; delete d.outgoing[u];
    this.store.save();
    const cid = this.byUuid.get(u);
    if (cid && r) this.transport.send(cid, { t: 'friend-decline' });
    if (cid && !d.friends[u]) this.transport.close(cid);
    this._changed();
  }

  removeFriend(uuid) {
    this._need();
    const u = dashless(uuid), d = this.store.data;
    if (!d.friends[u]) return;
    delete d.friends[u];
    this.store.save();
    const cid = this.byUuid.get(u);
    if (cid) { this.transport.send(cid, { t: 'friend-remove' }); this.transport.close(cid); }
    this.status.delete(u);
    this._changed();
  }

  sendMessage(uuid, text) {
    this._need();
    const u = dashless(uuid);
    text = String(text || '').trim().slice(0, 500);
    if (!text) return;
    if (!this.store.data.friends[u]) throw new Error('You can only message friends.');
    const msg = { id: rid(), from: this.me.uuid, text, at: Date.now(), delivered: false };
    this._chat(u).push(msg);
    this._trimChat(u);
    this.store.save();
    const cid = this.byUuid.get(u);
    if (cid) this.transport.send(cid, { t: 'msg', id: msg.id, text });
    this._changed();
    this.emit('chat', u);
  }

  markRead(uuid) { if (this.unread.delete(dashless(uuid))) this._changed(); }

  chat(uuid) { return this.enabled ? this._chat(dashless(uuid)).slice() : []; }

  /** Host: invite a friend into the singleplayer world you are in. */
  invite(uuid) {
    this._need();
    const u = dashless(uuid);
    if (!this.store.data.friends[u]) throw new Error('You can only invite friends.');
    const st = this.myStatus;
    if (st.where !== 'singleplayer' && st.where !== 'hosting') throw new Error('Open a singleplayer world first, then invite.');
    const cid = this.byUuid.get(u);
    if (!cid) throw new Error(`${this._name(u)} is offline.`);
    this.sentInvites.set(u, Date.now() + INVITE_TTL);
    this.transport.send(cid, { t: 'invite', world: st.world || 'my world', version: st.version || '' });
    return { name: this._name(u) };
  }

  /** Deletes every chat conversation (on disk too). */
  clearChats() {
    if (!this.store) return 0;
    const n = Object.values(this.store.data.chats).reduce((a, l) => a + l.length, 0);
    this.store.data.chats = {};
    this.unread.clear();
    this.store.flush();
    this._changed();
    return n;
  }

  /** Off: friend requests from people you have not added yourself are ignored. */
  setAllowRequests(on) {
    this._need();
    this.store.data.settings.requests = on ? 'everyone' : 'off';
    this.store.save();
    this._changed();
  }

  setOpenToFriends(on) {
    this._need();
    this.store.data.settings.openToFriends = !!on;
    this.store.save();
    this._changed();
  }

  /** Host: answer a join request that needed permission. */
  answerJoin(uuid, allow) {
    const u = dashless(uuid), r = this.joinReqs.get(u);
    if (!r) return;
    this.joinReqs.delete(u);
    if (allow) this.sentInvites.set(u, Date.now() + INVITE_TTL);
    const c = this.conns.get(this.byUuid.get(u));
    if (c) this._onJoinRequest(c, { rid: r.rid, answered: allow ? 'yes' : 'no' });
    this._changed();
  }

  /**
   * Guest: ask a friend to join their world. Resolves with { port, version, world, name }
   * once a local tunnel port is ready for the game to connect to.
   */
  async joinFriend(uuid) {
    this._need();
    const u = dashless(uuid);
    const cid = this.byUuid.get(u);
    if (!cid) throw new Error(`${this._name(u)} is offline.`);
    const r = rid();
    const ok = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pendingJoins.delete(r); reject(new Error(`${this._name(u)} did not answer.`)); }, JOIN_REQ_TTL + 5000);
      this.pendingJoins.set(r, { uuid: u, resolve, reject, timer });
      this.transport.send(cid, { t: 'join-req', rid: r });
      this._notify({ kind: 'info', uuid: u, name: this._name(u), text: `Asking ${this._name(u)} to join...`, quiet: true });
    });
    this.invites.delete(u);
    const port = await this._openGuestTunnel(u, String(ok.token));
    this._changed();
    return { port, version: String(ok.version || '').slice(0, 24), world: String(ok.world || '').slice(0, 80), name: this._name(u) };
  }

  // ---------------------------------------------------------------- hosting
  async _onJoinRequest(c, m) {
    const u = c.uuid;
    const reply = (o) => this.transport.send(c.id, { rid: m.rid, ...o });
    const st = this.myStatus;
    if (st.where !== 'singleplayer' && st.where !== 'hosting') return reply({ t: 'join-no', reason: `${this.me.name} is not in a singleplayer world right now.` });
    const invited = (this.sentInvites.get(u) || 0) > Date.now();
    if (m.answered === 'no') return reply({ t: 'join-no', reason: `${this.me.name} said no.` });
    if (!invited && !this.store.data.settings.openToFriends && m.answered !== 'yes') {
      this.joinReqs.set(u, { rid: m.rid, at: Date.now(), name: c.name });
      this._notify({ kind: 'join-request', uuid: u, name: c.name, text: `${c.name} wants to join your world` });
      return this._changed();
    }
    try {
      const port = await this._ensureHosting();
      const token = crypto.randomBytes(24).toString('base64url');
      this.tokens.set(token, { uuid: u, expires: Date.now() + TOKEN_TTL, port });
      reply({ t: 'join-ok', token, version: st.version || '', world: st.world || '' });
      this._notify({ kind: 'info', uuid: u, name: c.name, text: `${c.name} is joining your world`, quiet: true });
    } catch (e) {
      reply({ t: 'join-no', reason: e.message });
    }
  }

  /** Asks the game to open the world (LAN) once; resolves with its local port. */
  _ensureHosting() {
    if (this.hosting.open && this.hosting.port) return Promise.resolve(this.hosting.port);
    if (!this._hostWait) {
      this._hostWait = new Promise((resolve, reject) => {
        const timer = setTimeout(() => { this._hostWait = null; reject(new Error('The world could not be opened for friends.')); }, 20000);
        this._hostResolve = (port) => { clearTimeout(timer); this._hostWait = null; port ? resolve(port) : reject(new Error('The world could not be opened for friends.')); };
        this.emit('need-host');
      });
    }
    return this._hostWait;
  }

  /** From the game: the world is open on this local port (0 = closed / failed). */
  setHosting(port) {
    this.hosting = { open: port > 0, port: port > 0 ? port : 0 };
    if (this._hostResolve) { const r = this._hostResolve; this._hostResolve = null; r(this.hosting.port); }
    this._changed();
  }

  _onTunnelOpen(connId, peerId, inbound, md) {
    if (!inbound) {                                   // guest side: tunnel we asked for
      const pend = this._pendingTunnels && this._pendingTunnels.get(md.tid);
      if (!pend) return this.transport.close(connId);
      this._pendingTunnels.delete(md.tid);
      this.tunnels.set(connId, { socket: pend.socket, side: 'guest' });
      pend.socket.on('data', (b) => this.transport.sendBinary(connId, b));
      pend.socket.on('close', () => this.transport.close(connId));
      pend.socket.on('error', () => this.transport.close(connId));
      for (const b of pend.queue) this.transport.sendBinary(connId, b);
      pend.queue.length = 0;
      pend.socket.resume();
      return;
    }
    // host side: a friend's tunnel, allowed only with a fresh token from the verified channel
    const tok = this.tokens.get(String(md.token || ''));
    if (!tok || tok.expires < Date.now() || peerIdOf(tok.uuid) !== peerId || !this.hosting.open) return this.transport.close(connId);
    const sock = net.connect({ host: '127.0.0.1', port: this.hosting.port });
    sock.setNoDelay(true);
    this.tunnels.set(connId, { socket: sock, side: 'host' });
    sock.on('data', (b) => this.transport.sendBinary(connId, b));
    sock.on('close', () => this.transport.close(connId));
    sock.on('error', () => this.transport.close(connId));
  }

  _openGuestTunnel(u, token) {
    this._pendingTunnels = this._pendingTunnels || new Map();
    this._guestServers = this._guestServers || [];
    return new Promise((resolve, reject) => {
      const srv = net.createServer((socket) => {
        socket.setNoDelay(true);
        socket.pause();
        const tid = rid();
        const queue = [];
        this._pendingTunnels.set(tid, { socket, queue });
        this._connectTo(u, { kind: 'tunnel', token, tid }).catch(() => { this._pendingTunnels.delete(tid); socket.destroy(); });
        setTimeout(() => { if (this._pendingTunnels.has(tid)) { this._pendingTunnels.delete(tid); socket.destroy(); } }, 30000);
      });
      srv.on('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        this._guestServers.push(srv);
        setTimeout(() => { srv.close(); this._guestServers = this._guestServers.filter((s) => s !== srv); }, TOKEN_TTL);
        resolve(srv.address().port);
      });
    });
  }

  // ---------------------------------------------------------------- my status
  /** From main.js: what this player is doing, shown to friends. */
  setMyStatus(s) {
    const next = sanitizeStatus(s);
    if (next.where !== 'singleplayer' && next.where !== 'hosting' && this.hosting.open) this.hosting = { open: false, port: 0 };
    if (this.hosting.open && next.where === 'singleplayer') next.where = 'hosting';
    if (JSON.stringify(next) === JSON.stringify(this.myStatus)) return;
    this.myStatus = next;
    if (!this.enabled) return;
    const pub = this._publicStatus();
    for (const [u, cid] of this.byUuid) if (this.store.data.friends[u]) this.transport.send(cid, { t: 'status', status: pub });
    this._changed();
  }

  _publicStatus() {
    const s = { ...this.myStatus };
    s.joinable = (s.where === 'singleplayer' || s.where === 'hosting');
    s.open = !!this.store.data.settings.openToFriends;
    if (this.store.data.settings.shareActivity === false) {
      // activity hidden: friends only see "in game" / "in the launcher"
      return { app: s.app === 'game' ? 'game' : 'launcher', where: s.app === 'game' ? 'menu' : 'launcher', joinable: false, open: false };
    }
    return s;
  }

  setShareActivity(on) {
    this._need();
    this.store.data.settings.shareActivity = !!on;
    this.store.save();
    for (const cid of this.byUuid.values()) this.transport.send(cid, { t: 'status', status: this._publicStatus() });
    this._changed();
  }

  // ---------------------------------------------------------------- snapshot for the UIs
  snapshot() {
    if (!this.enabled) return { enabled: false, reason: this.reason, me: this.me };
    const d = this.store.data;
    const friends = Object.values(d.friends).map((f) => {
      const st = this.status.get(f.uuid);
      const log = d.chats[f.uuid] || [];
      const last = log[log.length - 1];
      return {
        uuid: f.uuid, name: f.name, online: this.byUuid.has(f.uuid), status: st || null,
        unread: this.unread.get(f.uuid) || 0, last: last ? { text: last.text, at: last.at, mine: last.from === this.me.uuid } : null,
        invite: this.invites.get(f.uuid) || null, skin: this.skins.get(f.uuid) || null,
      };
    }).sort((a, b) => (b.online - a.online) || (+!!b.invite - +!!a.invite) || a.name.localeCompare(b.name));
    return {
      enabled: true, ready: this.ready, reason: this.reason, me: this.me,
      friends,
      incoming: Object.values(d.incoming), outgoing: Object.values(d.outgoing),
      joinRequests: [...this.joinReqs.entries()].map(([uuid, r]) => ({ uuid, name: r.name, at: r.at })),
      hosting: this.hosting, openToFriends: !!d.settings.openToFriends, allowRequests: d.settings.requests !== 'off', shareActivity: d.settings.shareActivity !== false, myStatus: this._publicStatus(),
      online: friends.filter((f) => f.online).length,
    };
  }

  // ---------------------------------------------------------------- helpers
  _need() { if (!this.enabled) throw new Error(this.reason || 'Friends are off.'); }
  _name(u) { const d = this.store.data; return (d.friends[u] || d.incoming[u] || d.outgoing[u] || {}).name || 'Your friend'; }
  _chat(u) { return (this.store.data.chats[u] = this.store.data.chats[u] || []); }
  _trimChat(u) { const l = this._chat(u); if (l.length > MAX_CHAT) l.splice(0, l.length - MAX_CHAT); }
  // ---------------------------------------------------------------- privacy: who may connect
  /** Signed metadata for a connection offer: the shared key once there is one, Mojang proof before. */
  async _auth(u) {
    const ts = Date.now(), nonce = crypto.randomBytes(16).toString('hex');
    const key = this.store.data.friends[u] && this.store.data.friends[u].key;
    if (key) return { uuid: this.me.uuid, ts, nonce, mac: connMac(key, this.me.uuid, u, ts, nonce) };
    await this.v.join(this.account, connServerId(this.me.uuid, u, ts, nonce));
    return { uuid: this.me.uuid, ts, nonce, name: this.me.name };
  }

  async _connectTo(u, metadata) {
    const auth = await this._auth(u);
    this.transport.connect(peerIdOf(u), { ...metadata, auth });
  }

  /**
   * Decides whether an incoming offer may be answered. Answering starts WebRTC, which shows both
   * sides each other's IP address, so only friends and people you sent a request to are answered,
   * and only when they prove it is really them (anyone can claim a free id on the broker).
   */
  async _checkOffer(peerId, md) {
    if (!this.enabled || !this.me || !this.store) return false;
    const a = md && md.auth;
    if (!a || typeof a !== 'object') return false;
    const u = /^[0-9a-f]{32}$/.test(String(a.uuid || '')) ? a.uuid : null;
    const d = this.store.data;
    if (!u || peerIdOf(u) !== peerId || u === this.me.uuid || !(d.friends[u] || d.outgoing[u])) return false;
    const ts = Number(a.ts), nonce = String(a.nonce || '');
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > PROOF_WINDOW || !/^[0-9a-f]{32}$/.test(nonce)) return false;
    if (!this._fresh(`${u}:${nonce}`)) return false;                  // replayed offer
    if (typeof a.mac === 'string') {
      const key = d.friends[u] && d.friends[u].key;
      if (!key) return false;
      const want = Buffer.from(connMac(key, u, this.me.uuid, ts, nonce));
      const got = Buffer.from(a.mac);
      return got.length === want.length && crypto.timingSafeEqual(got, want);
    }
    if (typeof a.name !== 'string' || !NAME_RE.test(a.name) || !this._mayVerify(u)) return false;
    const who = await this.v.hasJoined(a.name, connServerId(u, this.me.uuid, ts, nonce));
    return !!who && who.uuid === u;
  }

  /** Friend request without a connection: a note the broker passes on, signed through Mojang. */
  async _sendRequestNote(u, force) {
    if (!this.ready || !this.me) return;
    if (!force && Date.now() - (this.noteSentAt.get(u) || 0) < NOTE_RESEND) return;
    this.noteSentAt.set(u, Date.now());
    const ts = Date.now(), nonce = crypto.randomBytes(16).toString('hex');
    await this.v.join(this.account, noteServerId(this.me.uuid, u, ts, nonce));
    this.transport.note(peerIdOf(u), { t: 'friend-req', v: PROTO, uuid: this.me.uuid, name: this.me.name, ts, nonce });
  }

  async _onNote(peerId, note) {
    if (!this.enabled || !this.me || !this.store || !note) return;
    const u = /^[0-9a-f]{32}$/.test(String(note.uuid || '')) ? note.uuid : null;
    const d = this.store.data;
    if (!u || peerIdOf(u) !== peerId || u === this.me.uuid || note.t !== 'friend-req' || !NAME_RE.test(String(note.name || ''))) return;
    if (d.friends[u] || d.incoming[u]) return;
    if (!d.outgoing[u] && (d.settings.requests === 'off' || (d.declined && Date.now() - (d.declined[u] || 0) < DECLINE_TTL))) return;
    if (Object.keys(d.incoming).length >= 200) return;
    const ts = Number(note.ts), nonce = String(note.nonce || '');
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > PROOF_WINDOW || !/^[0-9a-f]{32}$/.test(nonce) || !this._fresh(`${u}:${nonce}`)) return;
    if (!this._mayVerify(u)) return;
    const who = await this.v.hasJoined(note.name, noteServerId(u, this.me.uuid, ts, nonce));
    if (!who || who.uuid !== u) return;
    if (d.outgoing[u]) {                                  // you both asked: friends straight away
      this._makeFriends(u, who.name);
      this._notify({ kind: 'friend', uuid: u, name: who.name, text: `You and ${who.name} are now friends` });
      return this._pollFriends();
    }
    d.incoming[u] = { uuid: u, name: who.name, at: Date.now() };
    this.store.save();
    this._notify({ kind: 'request', uuid: u, name: who.name, text: `${who.name} wants to be your friend` });
    this._changed();
  }

  /** Broker ids are hashes: find the UUID among the people this player knows. */
  _uuidFor(peerId) {
    const d = this.store ? this.store.data : {};
    for (const u of [...Object.keys(d.friends || {}), ...Object.keys(d.outgoing || {}), ...Object.keys(d.incoming || {})]) if (peerIdOf(u) === peerId) return u;
    return null;
  }

  /** Each nonce counts once. */
  _fresh(tag) {
    const now = Date.now();
    for (const [k, t] of this.seen) if (now - t > PROOF_WINDOW * 2) this.seen.delete(k);
    if (this.seen.has(tag)) return false;
    this.seen.set(tag, now);
    return true;
  }

  /** Limits Mojang checks so nobody can flood you (or Mojang in your name) with requests. */
  _mayVerify(u) {
    const now = Date.now();
    this.verifyLog = (this.verifyLog || []).filter((t) => now - t < 60000);
    if (this.verifyLog.length >= 30 || now - (this.verifyPer.get(u) || 0) < 5000) return false;
    this.verifyLog.push(now);
    this.verifyPer.set(u, now);
    return true;
  }

  /** The friend with the lower id picks the key and sends it over the verified, encrypted channel. */
  _shareKey(c) {
    const u = c && c.uuid, f = u && this.store.data.friends[u];
    if (!f || !(this.me.uuid < u)) return;
    if (!f.key) { f.key = crypto.randomBytes(32).toString('hex'); this.store.save(); }
    this.transport.send(c.id, { t: 'key', k: f.key });
  }

  _makeFriends(u, name) {
    const d = this.store.data;
    d.friends[u] = { ...(d.friends[u] || {}), uuid: u, name, addedAt: (d.friends[u] && d.friends[u].addedAt) || Date.now() };
    delete d.incoming[u]; delete d.outgoing[u];
    this.store.save();
    const cid = this.byUuid.get(u);
    if (cid) this.transport.send(cid, { t: 'status', status: this._publicStatus() });
    this._loadSkin(u);
    this._changed();
  }
  async _loadSkin(u) {
    if (this.skins.has(u) || !this.v.skin) return;
    this.skins.set(u, null);
    try {
      // memory only: a folder of skins named after friends' ids would reveal who your friends are
      const s = await this.v.skin(u);
      if (!s) return;
      const png = s.png;
      this.skins.set(u, 'data:image/png;base64,' + png.toString('base64'));
      this._changed();
    } catch { /* default skin */ }
  }
  _notify(n) { this.emit('notify', n); }
  _changed() { clearTimeout(this._ct); this._ct = setTimeout(() => this.emit('changed', this.snapshot()), 40); }
}

function sanitizeStatus(s) {
  s = s && typeof s === 'object' ? s : {};
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const where = ['menu', 'singleplayer', 'hosting', 'server', 'friend', 'launcher'].includes(s.where) ? s.where : (s.app === 'game' ? 'menu' : 'launcher');
  return {
    app: s.app === 'game' ? 'game' : 'launcher', where,
    version: str(s.version, 24), world: str(s.world, 80), server: str(s.server, 80), host: str(s.host, 16),
    since: Number.isFinite(+s.since) ? +s.since : 0, joinable: !!s.joinable, open: !!s.open,
  };
}

module.exports = { Social, mojang, testVerifier, mcHash, serverIdFor, peerIdOf, sanitizeStatus };
