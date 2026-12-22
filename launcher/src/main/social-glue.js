'use strict';
/**
 * Wires the friends service (social.js) to the launcher: the UI (IPC), the game
 * (bridge messages) and launching / connecting when joining a friend's world.
 * Kept separate from main.js so the two-player tests run exactly this code.
 */
const path = require('path');
const { Social, mojang, testVerifier } = require('./social');
const { SocialTransport, DEFAULT_BROKER } = require('./social-transport');

function createFriends({ BrowserWindow, ipcMain, send, session, config, auth, P, doLaunch, runningVersion }) {
  const SOCIAL_TEST = process.env.ZEROW_SOCIAL_TEST === '1';
  const transport = new SocialTransport({ BrowserWindow, ipcMain });

  /** "wss://host:port/path?key=x" -> broker config; empty = free public broker. */
  function brokerFromSettings() {
    const s = config.load().settings;
    let broker = DEFAULT_BROKER;
    const raw = String(s.friendsBroker || process.env.ZEROW_BROKER || '').trim();
    if (raw) {
      try {
        const u = new URL(raw.includes('://') ? raw : `wss://${raw}`);
        const secure = u.protocol === 'wss:' || u.protocol === 'https:';
        broker = { host: u.hostname, port: +(u.port || (secure ? 443 : 80)), path: u.pathname && u.pathname !== '/' ? u.pathname : '/', secure, key: u.searchParams.get('key') || 'peerjs' };
      } catch { /* keep public */ }
    }
    const ice = String(s.friendsIce || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
      const m = /^(turns?):([^:@]+):([^@]+)@(.+)$/.exec(x);        // turn:user:pass@host:port
      return m ? { urls: `${m[1]}:${m[4]}`, username: m[2], credential: m[3] } : { urls: x };
    });
    return { broker, ice: ice.length ? ice : (process.env.ZEROW_ICE === 'none' ? [] : undefined) };
  }

  const social = new Social({
    dir: path.join(P.root, 'friends'), transport, test: SOCIAL_TEST,
    verifier: SOCIAL_TEST ? testVerifier(auth.offlineUuid) : mojang,
    getAccount: () => auth.activeSession(config.load().settings.msClientId).catch(() => null),
    brokerConfig: brokerFromSettings,
  });
  const sentSkins = new Set();
  let lastJoin = null;            // { target, name }: the game was launched straight into a friend's world

  const gameBridge = () => (session.bridge && session.bridge.connected ? session.bridge : null);

  /** Compact friends state for the in-game UI. */
  function socialForGame(snap) {
    if (!snap.enabled) return { type: 'social', enabled: false, reason: snap.reason || '' };
    const pickStatus = (st) => (st ? { where: st.where, world: st.world, version: st.version, server: st.server, host: st.host, joinable: st.joinable, open: st.open } : null);
    return {
      type: 'social', enabled: true, ready: snap.ready, reason: snap.reason || '', me: snap.me, online: snap.online,
      friends: snap.friends.map((f) => ({ uuid: f.uuid, name: f.name, online: f.online, status: pickStatus(f.status), unread: f.unread, invite: f.invite ? { world: f.invite.world } : null, last: f.last ? { text: f.last.text, mine: f.last.mine } : null })),
      incoming: snap.incoming.map((r) => ({ uuid: r.uuid, name: r.name })), outgoing: snap.outgoing.map((r) => ({ uuid: r.uuid, name: r.name })),
      joinRequests: snap.joinRequests.map((r) => ({ uuid: r.uuid, name: r.name })), hosting: snap.hosting, openToFriends: snap.openToFriends,
    };
  }

  function pushSocialToGame(snap = social.snapshot()) {
    const b = gameBridge();
    if (!b) return;
    b.send(socialForGame(snap));
    for (const f of snap.enabled ? snap.friends : []) {
      if (f.skin && !sentSkins.has(f.uuid)) { sentSkins.add(f.uuid); b.send({ type: 'socialSkin', uuid: f.uuid, png: f.skin.replace(/^data:image\/png;base64,/, '') }); }
    }
  }

  social.on('changed', (snap) => { send('social', snap); pushSocialToGame(snap); });
  social.on('chat', (uuid) => {
    send('social-chat', { uuid, messages: social.chat(uuid) });
    const b = gameBridge();
    if (b) b.send({ type: 'socialChat', uuid, messages: social.chat(uuid).slice(-60) });
  });
  social.on('notify', (n) => {
    const b = gameBridge();
    if (b) b.send({ type: 'socialNotify', kind: n.kind, uuid: n.uuid || '', name: n.name || '', text: n.text, quiet: !!n.quiet });
    if (!n.quiet && !(b && n.kind === 'msg')) {
      send('toast', {
        kind: n.kind === 'invite' || n.kind === 'join-request' ? 'ok' : 'info', text: n.text,
        action: n.kind === 'invite' ? { label: 'Join', call: 'social:join', arg: n.uuid }
          : n.kind === 'join-request' ? [{ label: 'Allow', call: 'social:answer', arg: n.uuid, arg2: true }, { label: 'Deny', call: 'social:answer', arg: n.uuid, arg2: false, ghost: true }]
          : n.kind === 'request' ? [{ label: 'Accept', call: 'social:accept', arg: n.uuid, done: `You and ${n.name} are now friends.` }, { label: 'Deny', call: 'social:decline', arg: n.uuid, ghost: true, done: `Declined ${n.name}'s request.` }]
          : null,
      });
    }
    if (n.kind === 'msg' || n.kind === 'invite' || n.kind === 'request' || n.kind === 'join-request') send('social-badge', n);
  });
  social.on('need-host', () => {
    const b = gameBridge();
    if (b) b.send({ type: 'openToFriends' });
    else social.setHosting(0);
  });

  /** Join a friend's world: tunnel first, then point the game at it (or launch the game). */
  async function joinFriend(uuid) {
    const r = await social.joinFriend(uuid);
    const target = `127.0.0.1:${r.port}`;
    const b = gameBridge();
    const running = runningVersion();
    if (session.running && b) {
      if (r.version && running && running !== r.version) throw new Error(`${r.name} plays ${r.version}, your game runs ${running}. Close your game and click Join again.`);
      b.send({ type: 'connect', host: '127.0.0.1', port: r.port, name: r.name, world: r.world });
      return { joined: true, name: r.name, world: r.world };
    }
    if (session.running) throw new Error('Your game is starting. Try again in a moment.');
    const st = config.load();
    const want = r.version || (config.instance(st.selected) || {}).version;
    const all = [config.instance(st.selected), ...st.instances].filter(Boolean);
    const pick = all.find((i) => i.version === want && i.loader === 'fabric') || all.find((i) => i.version === want);
    if (!pick) throw new Error(`${r.name} plays Minecraft ${want}. Add a ${want} profile under Versions, then join again.`);
    lastJoin = { target, name: r.name };
    doLaunch({ instanceId: pick.id, quickPlay: { server: target } }).catch((e) => send('toast', { kind: 'error', text: e.message }));
    return { launching: true, name: r.name, world: r.world, instance: pick.name };
  }

  async function socialAction(m) {
    const u = String(m.uuid || '');
    const b = gameBridge();
    const ok = (text) => b && b.send({ type: 'socialNotify', kind: 'info', text, quiet: true });
    switch (m.action) {
      case 'add': { const r = await social.addFriend(String(m.name || '')); return ok(`Friend request sent to ${r.name}`); }
      case 'accept': social.accept(u); return null;
      case 'decline': social.decline(u); return null;
      case 'remove': social.removeFriend(u); return null;
      case 'msg': social.sendMessage(u, String(m.text || '')); return null;
      case 'chat': social.markRead(u); if (b) b.send({ type: 'socialChat', uuid: u, messages: social.chat(u).slice(-60) }); return null;
      case 'invite': { const r = social.invite(u); return ok(`Invited ${r.name}`); }
      case 'join': return joinFriend(u);
      case 'open': social.setOpenToFriends(!!m.on); if (m.on && b) b.send({ type: 'openToFriends' }); return null;
      case 'answer': social.answerJoin(u, !!m.allow); return null;
      case 'refresh': return pushSocialToGame();
      default: return null;
    }
  }

  return {
    social, transport, joinFriend,
    /** Bridge message from the game; true if it was a friends message. */
    onBridge(m) {
      if (m.type === 'presence') {
        const viaTunnel = lastJoin && m.where === 'server' && m.server === lastJoin.target;
        social.setMyStatus({ app: 'game', where: viaTunnel ? 'friend' : m.where, world: m.world, server: viaTunnel ? '' : m.server, host: viaTunnel ? lastJoin.name : m.host, version: runningVersion(), since: Date.now() });
      } else if (m.type === 'hosting') {
        social.setHosting(+m.port || 0);
      } else if (m.type === 'socialAction') {
        socialAction(m).catch((e) => { const b = gameBridge(); if (b) b.send({ type: 'socialNotify', kind: 'error', text: e.message }); });
      } else return false;
      return true;
    },
    onBridgeConnected() {
      sentSkins.clear(); pushSocialToGame();
      const b = gameBridge();
      if (b && lastJoin) b.send({ type: 'joinedVia', address: lastJoin.target, name: lastJoin.name });
    },
    onLaunch(version) { social.setMyStatus({ app: 'game', where: 'menu', version, since: Date.now() }); },
    onExit() { lastJoin = null; sentSkins.clear(); social.setMyStatus({ app: 'launcher' }); social.setHosting(0); },
    registerIpc(handle) {
      handle('social:state', () => social.snapshot());
      handle('social:add', (name) => social.addFriend(name));
      handle('social:accept', (uuid) => social.accept(uuid));
      handle('social:decline', (uuid) => social.decline(uuid));
      handle('social:remove', (uuid) => social.removeFriend(uuid));
      handle('social:msg', (uuid, text) => social.sendMessage(uuid, text));
      handle('social:chat', (uuid) => { social.markRead(uuid); return social.chat(uuid); });
      handle('social:invite', (uuid) => social.invite(uuid));
      handle('social:join', (uuid) => joinFriend(uuid));
      handle('social:open', (on) => social.setOpenToFriends(on));
      handle('social:allowRequests', (on) => social.setAllowRequests(!!on));
      handle('social:shareActivity', (on) => social.setShareActivity(!!on));
      handle('social:answer', (uuid, allow) => social.answerJoin(uuid, allow !== false));
      handle('social:restart', () => social.start());
    },
  };
}

module.exports = { createFriends };
