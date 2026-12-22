'use strict';
/* ZerowClient friends network: runs in a hidden window. Chromium's WebRTC does the
   peer-to-peer part (DTLS-encrypted data channels, NAT traversal with STUN); PeerJS only
   handles signalling through the broker. Everything is relayed to the main process. */
(function socialNet() {
  const post = (m) => window.socialNet.post(m);
  const conns = new Map();            // connId -> PeerJS DataConnection
  const paused = new Set();
  let peer = null, cfg = null, retry = 0, retryTimer = null, stopped = true;
  // connection offers waiting for the main process to approve them (checkId -> signalling message)
  const held = new Map();
  let nextCheck = 1;
  let handle = () => {};

  const HIGH = 4 * 1024 * 1024, LOW = 1 * 1024 * 1024;

  function fingerprint(sdp) {
    const m = /a=fingerprint:(\S+) ([0-9A-Fa-f:]+)/.exec(sdp || '');
    return m ? `${m[1].toLowerCase()} ${m[2].toUpperCase()}` : '';
  }

  function track(conn, inbound) {
    const id = conn.connectionId;
    const md = conn.metadata || {};
    let lastSeen = Date.now(), pinger = null;
    conn.on('open', () => {
      conns.set(id, conn);
      const pc = conn.peerConnection;
      post({
        type: 'open', connId: id, peerId: conn.peer, inbound, metadata: md,
        fingerprints: { local: fingerprint(pc && pc.localDescription && pc.localDescription.sdp), remote: fingerprint(pc && pc.remoteDescription && pc.remoteDescription.sdp) },
      });
      if (md.kind !== 'tunnel') {
        // keep-alive on control connections: notices a vanished friend within ~45 s
        pinger = setInterval(() => {
          if (Date.now() - lastSeen > 45000) { conn.close(); return; }
          try { conn.send({ t: 'ping' }); } catch { /* closing */ }
        }, 15000);
      }
    });
    conn.on('data', (d) => {
      lastSeen = Date.now();
      if (md.kind === 'tunnel') {
        const u8 = d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : null;
        if (u8) post({ type: 'binary', connId: id, buf: u8 });
      } else if (d && d.t !== 'ping') post({ type: 'data', connId: id, data: d });
    });
    const gone = () => {
      clearInterval(pinger);
      if (conns.get(id) === conn || !conns.has(id)) post({ type: 'close', connId: id });
      conns.delete(id); paused.delete(id);
    };
    conn.on('close', gone);
    conn.on('error', gone);
    conn.on('iceStateChanged', (s) => { if (s === 'failed' || s === 'closed') { try { conn.close(); } catch { /* */ } gone(); } });
  }

  function start(m) {
    stop();
    stopped = false;
    cfg = m;
    const b = m.broker;
    peer = new Peer(m.id, { host: b.host, port: b.port, path: b.path, secure: b.secure, key: b.key, debug: 0, config: { iceServers: m.ice } });
    // Privacy gate. Answering an offer starts WebRTC, which tells the other side your IP address.
    // So nothing is answered until the main process has checked who is asking (a friend, or someone
    // you sent a request to, proven with a key or with Mojang). Friend requests from anyone else
    // arrive as signed notes through the broker and are never answered at all.
    handle = peer._handleMessage.bind(peer);
    peer._handleMessage = (msg) => {
      if (msg && msg.type === 'OFFER' && msg.src) {
        const p = msg.payload || {};
        if (p.zerowNote) { if (typeof p.zerowNote === 'object') post({ type: 'note', peerId: msg.src, note: p.zerowNote }); return; }
        if (p.type !== 'data') return;                    // no calls, only data channels
        const checkId = nextCheck++;
        held.set(checkId, { msg, at: Date.now() });
        post({ type: 'offer-check', checkId, peerId: msg.src, metadata: p.metadata || {} });
        return;
      }
      handle(msg);                                        // candidates for held offers are stored by PeerJS until then
    };
    peer.on('open', () => { retry = 0; post({ type: 'ready' }); });
    peer.on('connection', (conn) => track(conn, true));
    peer.on('disconnected', () => { if (!stopped) schedule(() => { try { peer.reconnect(); } catch { start(cfg); } }); });
    peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') {
        const pid = (/(zerow-[0-9a-f]{32})/.exec(e.message || '') || [])[1];
        if (pid) post({ type: 'unavailable', peerId: pid });
        return;
      }
      post({ type: 'broker-error', errType: e.type, message: e.message });
      if (['network', 'server-error', 'socket-error', 'socket-closed', 'unavailable-id'].includes(e.type) && !stopped) {
        schedule(() => start(cfg), e.type === 'unavailable-id' ? 30000 : undefined);
      }
    });
  }

  function schedule(fn, ms) {
    clearTimeout(retryTimer);
    retry = Math.min(retry + 1, 6);
    retryTimer = setTimeout(fn, ms || Math.min(60000, 1500 * 2 ** retry));
  }

  function stop() {
    stopped = true;
    held.clear();
    clearTimeout(retryTimer);
    for (const c of conns.values()) { try { c.close(); } catch { /* */ } }
    conns.clear(); paused.clear();
    if (peer) { try { peer.destroy(); } catch { /* */ } peer = null; }
  }

  // tunnels: tell the main process to pause reading when the channel's buffer is full
  setInterval(() => {
    for (const id of paused) {
      const c = conns.get(id);
      if (!c) { paused.delete(id); continue; }
      const queued = (c.dataChannel ? c.dataChannel.bufferedAmount : 0) + (c.bufferSize || 0) * 65536;
      if (queued < LOW) { paused.delete(id); post({ type: 'pressure', connId: id, high: false }); }
    }
  }, 30);

  window.socialNet.on((m) => {
    switch (m.type) {
      case 'start': start(m); break;
      case 'stop': stop(); break;
      case 'offer-reply': {
        const h = held.get(m.checkId);
        held.delete(m.checkId);
        if (h && m.ok && peer && !peer.destroyed && Date.now() - h.at < 60000) handle(h.msg);
        break;
      }
      case 'note':
        // a small signed message passed on by the broker: no connection, so no IP addresses exchanged
        if (peer && peer.socket && !peer.disconnected) peer.socket.send({ type: 'OFFER', dst: m.peerId, payload: { zerowNote: m.note } });
        break;
      case 'connect':
        if (!peer || peer.disconnected) { post({ type: 'unavailable', peerId: m.peerId }); break; }
        track(peer.connect(m.peerId, { reliable: true, serialization: m.metadata && m.metadata.kind === 'tunnel' ? 'raw' : 'json', metadata: m.metadata || {} }), false);
        break;
      case 'send': { const c = conns.get(m.connId); if (c) try { c.send(m.data); } catch { /* closing */ } break; }
      case 'binary': {
        const c = conns.get(m.connId);
        if (!c) break;
        try { c.send(m.buf); } catch { break; }
        const queued = (c.dataChannel ? c.dataChannel.bufferedAmount : 0) + (c.bufferSize || 0) * 65536;
        if (queued > HIGH && !paused.has(m.connId)) { paused.add(m.connId); post({ type: 'pressure', connId: m.connId, high: true }); }
        break;
      }
      case 'close': { const c = conns.get(m.connId); if (c) try { c.close(); } catch { /* */ } break; }
      default: break;
    }
  });
})();
