'use strict';
/**
 * Two-player network test (run with Electron): two ZerowClient friend services, each with
 * its own hidden WebRTC window, a local signalling broker, and test identities.
 * Covers: friend request + accept, live status, chat with delivery receipts, invite,
 * join request -> tunnel -> 24 MB both ways through the encrypted data channel, offline.
 *   npx electron test/social-e2e.electron.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const os = require('os'), fs = require('fs'), path = require('path'), net = require('net'), crypto = require('crypto');
const { spawn } = require('child_process');
const { Social, testVerifier, peerIdOf } = require('../src/main/social');
const { SocialTransport } = require('../src/main/social-transport');
const { offlineUuid } = require('../src/main/auth');

const PORT = 9177;
const LOG = process.env.E2E_LOG || '/tmp/social-e2e.log';
const log = (...a) => { const l = '[e2e] ' + a.map(String).join(' '); console.log(l); try { fs.appendFileSync(LOG, l + '\n'); } catch { /* */ } };
const until = (fn, ms = 20000, what = 'condition') => new Promise((res, rej) => {
  const t0 = Date.now();
  const iv = setInterval(() => { let v; try { v = fn(); } catch { v = false; } if (v) { clearInterval(iv); res(v); } else if (Date.now() - t0 > ms) { clearInterval(iv); rej(new Error('timeout: ' + what)); } }, 100);
});

function player(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `zs-${name}-`));
  const transport = new SocialTransport({ BrowserWindow, ipcMain });
  const s = new Social({
    dir, transport, test: true, verifier: testVerifier(offlineUuid),
    getAccount: async () => ({ type: 'offline', uuid: offlineUuid(name), name, accessToken: '0' }),
    brokerConfig: () => ({ broker: { host: '127.0.0.1', port: PORT, path: '/zerow', secure: false, key: 'peerjs' }, ice: [] }),
  });
  s.notes = [];
  s.on('notify', (n) => s.notes.push(n));
  s.on('log', (l) => log(name, l));
  return s;
}

app.whenReady().then(async () => {
  log('app ready');
  setInterval(() => log('heartbeat', 'A', !!(global.__A && global.__A.ready), 'B', !!(global.__B && global.__B.ready)), 3000); // heartbeat
  // the broker runs as its own Node process, exactly like the self-hosted friends-server
  const server = spawn(process.env.NODE_BIN || 'node', [path.join(__dirname, '..', '..', 'friends-server', 'index.js')], {
    env: { ...process.env, NODE_OPTIONS: '', NODE_PATH: path.join(__dirname, '..', 'node_modules'), PORT: String(PORT), QUIET: '1' }, stdio: 'ignore',
  });
  await new Promise((r) => setTimeout(r, 1500));
  let ok = false;
  try {
    const A = player('Zerow_Host'), B = player('Zerow_Guest');
    global.__A = A; global.__B = B;
    for (const [n, p] of [['A', A], ['B', B]]) for (const ev of ['ready', 'broker-error', 'open', 'close', 'unavailable']) p.transport.on(ev, (e) => log(n, 'transport', ev, JSON.stringify(e).slice(0, 160)));
    log('starting players');
    await A.start(); await B.start();
    log('players started');
    await until(() => A.ready && B.ready, 20000, 'both on the broker');
    log('both connected to the broker');

    await A.addFriend('Zerow_Guest');
    await until(() => B.snapshot().incoming.length === 1, 30000, 'request arrives');
    log('friend request arrived:', B.snapshot().incoming[0].name);
    // privacy: a request is a signed note through the broker - no peer-to-peer connection, so no IPs exchanged
    if (A.conns.size || B.conns.size) throw new Error('a connection was opened before the request was accepted');
    log('request arrived without any connection (no IP addresses exchanged)');
    B.accept(B.snapshot().incoming[0].uuid);
    await until(() => A.snapshot().friends.length === 1 && A.snapshot().friends[0].online && B.snapshot().friends[0].online, 30000, 'friends + online');
    log('friends and online on both sides');
    await until(() => { const ka = A.store.data.friends[B.me.uuid].key; return ka && ka === B.store.data.friends[A.me.uuid].key; }, 10000, 'shared friend key');
    log('friends share a connection key');

    A.setMyStatus({ app: 'game', where: 'singleplayer', world: 'Castle', version: '1.21.11' });
    await until(() => { const f = B.snapshot().friends[0]; return f.status && f.status.world === 'Castle' && f.status.joinable; }, 10000, 'status');
    log('B sees A playing:', JSON.stringify(B.snapshot().friends[0].status));
    A.setShareActivity(false);
    await until(() => { const f = B.snapshot().friends[0]; return f.status && !f.status.world && !f.status.joinable; }, 10000, 'activity hidden');
    log('activity hidden: B only sees that A is in game');
    A.setShareActivity(true);
    await until(() => { const f = B.snapshot().friends[0]; return f.status && f.status.world === 'Castle'; }, 10000, 'activity shown again');

    const bu = B.snapshot().me.uuid, au = A.snapshot().me.uuid;
    A.sendMessage(bu, 'hey, come join');
    await until(() => B.chat(au).some((m) => m.text === 'hey, come join'), 10000, 'message');
    await until(() => A.chat(bu).some((m) => m.delivered), 10000, 'delivery receipt');
    log('chat delivered with receipt');

    A.on('need-host', () => {
      // stand-in for Minecraft's "open to LAN": a server that echoes bytes back
      const echo = net.createServer((s) => s.pipe(s));
      echo.listen(0, '127.0.0.1', () => A.setHosting(echo.address().port));
    });
    A.invite(bu);
    await until(() => B.snapshot().friends[0].invite, 10000, 'invite');
    log('invite arrived:', B.notes.find((n) => n.kind === 'invite').text);

    const j = await B.joinFriend(au);
    log('join accepted; local tunnel port', j.port, 'world', j.world, 'version', j.version);

    const size = 24 * 1024 * 1024;
    const payload = crypto.randomBytes(size);
    const t0 = Date.now();
    const got = await new Promise((res, rej) => {
      const sock = net.connect(j.port, '127.0.0.1', () => { sock.write(payload); });
      const parts = []; let n = 0;
      sock.on('data', (b) => { parts.push(b); n += b.length; if (n >= size) { sock.end(); res(Buffer.concat(parts)); } });
      sock.on('error', rej);
      setTimeout(() => rej(new Error(`tunnel stalled at ${n} bytes`)), 120000);
    });
    const secs = (Date.now() - t0) / 1000;
    if (!got.subarray(0, size).equals(payload)) throw new Error('tunnel corrupted data');
    log(`tunnel round trip OK: ${(size * 2 / 1048576).toFixed(0)} MB in ${secs.toFixed(1)} s (${(size * 2 / 1048576 / secs).toFixed(1)} MB/s)`);

    // a stranger without a token gets nothing
    const C = player('Zerow_Stranger');
    await C.start();
    await until(() => C.ready, 20000, 'C on broker');
    let hostTunnels = 0;
    const origOpen = A._onTunnelOpen.bind(A);
    A._onTunnelOpen = (...args) => { origOpen(...args); hostTunnels = [...A.tunnels.values()].filter((t) => t.side === 'host').length; };
    let cOpened = false;
    C.transport.on('open', () => { cOpened = true; });
    C.transport.connect(peerIdOf(au), { kind: 'tunnel', token: 'forged', tid: 'x' });
    await new Promise((r) => setTimeout(r, 6000));
    if (cOpened || hostTunnels !== 0) throw new Error('forged tunnel got a connection');
    log('forged tunnel never answered (no connection, no IP)');

    // a friend cannot approve their own join request ("answered" belongs to the host's click)
    A.sentInvites.clear();
    A.store.data.settings.openToFriends = false;
    const tokensBefore = A.tokens.size;
    B.transport.send(B.byUuid.get(au), { t: 'join-req', rid: 'forged-yes', answered: 'yes' });
    await until(() => A.joinReqs.has(bu), 10000, 'host asked instead of letting B in');
    if (A.tokens.size !== tokensBefore) throw new Error('self-approved join request was accepted');
    log('self-approved join request held for the host');

    // a stranger can neither connect (and learn A's IP) nor fake being a friend
    let strangerOpened = false;
    C.transport.on('open', () => { strangerOpened = true; });
    A.transport.on('open', (e) => { if (e.peerId === peerIdOf(C.me.uuid)) strangerOpened = true; });
    const now = Date.now();
    C.transport.connect(peerIdOf(au), { kind: 'control', auth: { ts: now, nonce: crypto.randomBytes(16).toString('hex'), name: 'Zerow_Guest' } });
    C.transport.connect(peerIdOf(au), { kind: 'control' });
    await new Promise((r) => setTimeout(r, 8000));
    if (strangerOpened) throw new Error('a stranger got a connection (and with it the IP address)');
    log('stranger connection attempts never answered');
    await C.addFriend('Zerow_Host');
    await until(() => A.snapshot().incoming.some((r) => r.name === 'Zerow_Stranger'), 20000, 'stranger request as a note');
    if (strangerOpened || [...A.conns.values()].some((c) => c.peerId === peerIdOf(C.me.uuid))) throw new Error('request from a stranger opened a connection');
    log('stranger friend request arrived as a note, still no connection');
    A.decline(A.snapshot().incoming.find((r) => r.name === 'Zerow_Stranger').uuid);
    A.setAllowRequests(false);
    C.noteSentAt.clear();
    await C._sendRequestNote(A.me.uuid, true);
    await new Promise((r) => setTimeout(r, 3000));
    if (A.snapshot().incoming.length) throw new Error('request arrived although requests are off / declined');
    log('declined and requests-off are respected');
    C.stop();

    B.stop();
    await until(() => !A.snapshot().friends[0].online, 60000, 'offline detection');
    log('A sees B go offline');
    ok = true;
  } catch (e) {
    log('FAIL', e.stack || e.message);
  }
  log(ok ? 'ALL PASSED' : 'FAILED');
  server.kill();
  app.exit(ok ? 0 : 1);
});
