'use strict';
/**
 * Two-player Minecraft test, one process per player (ROLE=host|guest), each with its own
 * ZEROW_HOME. Uses the launcher's real friends wiring (social-glue.js) and real game launch.
 *  host: starts its game in a singleplayer world, accepts the guest's friend request, invites.
 *  guest: adds the host, accepts the invite -> launcher starts Minecraft straight into the
 *         host's world through the encrypted tunnel.
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const ROLE = process.env.ROLE;
const NAME = ROLE === 'host' ? 'Zerow_Host' : 'Zerow_Guest';
const OTHER = ROLE === 'host' ? 'Zerow_Guest' : 'Zerow_Host';
const LOG = `/tmp/fg-${ROLE}.log`;
const log = (...a) => { const l = `[${ROLE} ${new Date().toISOString().slice(11, 19)}] ` + a.map(String).join(' '); fs.appendFileSync(LOG, l + '\n'); };

app.whenReady().then(async () => {
  const L = '../src/main/';
  const { P } = require(L + 'paths');
  const config = require(L + 'config');
  const auth = require(L + 'auth');
  const { GameSession } = require(L + 'launch');
  const { createFriends } = require(L + 'social-glue');
  config.load();
  config.setSettings({ gpuRouting: false, ramMode: 'manual', ramMB: 1400, priority: 'normal', unfocusedFps: 0 });
  config.upsertInstance({ id: 'zerow-main', engine: 'off', shaders: false, boost: false });
  auth.addOffline(NAME);
  const session = new GameSession();
  let runningVersion = '';
  const doLaunch = async ({ instanceId, quickPlay }) => {
    const account = await auth.activeSession('');
    runningVersion = config.instance(instanceId).version;
    friends.onLaunch(runningVersion);
    log('launching game', JSON.stringify(quickPlay));
    return session.launch({ instanceId, account, quickPlay }, () => {});
  };
  const send = (ch, d) => { if (ch === 'toast' || ch === 'social-badge') log('ui', ch, JSON.stringify(d).slice(0, 200)); };
  const friends = createFriends({ BrowserWindow, ipcMain, send, session, config, auth, P, doLaunch, runningVersion: () => runningVersion });
  const social = friends.social;
  session.on('bridge-connected', () => { log('bridge connected'); friends.onBridgeConnected(); });
  session.on('bridge', (m) => { if (m.type !== 'stats') friends.onBridge(m); });
  session.on('log', (l) => { if (/joined the game|left the game|Connecting to|Started serving on|Local game hosted|Exception|Disconnected|lost connection|Joining .* world/i.test(l) && !/yggdrasil|UnknownHost|minecraftservices|sessionserver|realms/i.test(l)) log('game:', l.slice(0, 200)); });
  session.on('exit', (e) => { log('game exited', e.code); friends.onExit(); });
  social.on('notify', (n) => log('notify', n.kind, n.text));
  // once both are in the same world, they chat (shows up as in-game notifications)
  let chatted = false;
  session.on('log', (l) => {
    const cue = ROLE === 'host' ? /Zerow_Guest joined the game/ : /Connecting to 127\.0\.0\.1/;
    if (!chatted && cue.test(l)) {
      chatted = true;
      setTimeout(() => {
        const f = social.snapshot().friends.find((x) => x.name === OTHER);
        if (f) { social.sendMessage(f.uuid, ROLE === 'host' ? 'welcome to my world!' : 'this is so cool'); log('sent chat to', OTHER); }
      }, ROLE === 'host' ? 20000 : 45000);
    }
  });
  await social.start();
  log('friends started as', NAME);

  if (ROLE === 'host') {
    await doLaunch({ instanceId: 'zerow-main', quickPlay: { world: 'Bench' } });
    let invited = false;
    social.on('changed', (snap) => {
      for (const r of snap.incoming) { log('accepting request from', r.name); social.accept(r.uuid); }
      const g = snap.enabled && snap.friends.find((f) => f.name === OTHER && f.online);
      if (g && !invited && (social.myStatus.where === 'singleplayer' || social.myStatus.where === 'hosting')) {
        invited = true;
        try { social.invite(g.uuid); log('invited', OTHER, 'into', social.myStatus.world); } catch (e) { invited = false; log('invite failed', e.message); }
      }
    });
  } else {
    // wait for the host to be in its world, then ask to be friends
    setTimeout(async () => { try { const r = await social.addFriend(OTHER); log('friend request sent to', r.name); } catch (e) { log('add failed', e.message); } }, 5000);
    let joining = false;
    social.on('notify', async (n) => {
      if (n.kind === 'invite' && !joining) {
        joining = true;
        log('got invite, joining');
        try { const r = await friends.joinFriend(n.uuid); log('join started', JSON.stringify(r)); } catch (e) { log('join failed', e.message); joining = false; }
      }
    });
  }
  setTimeout(() => { log('test time over'); session.kill && session.kill(); setTimeout(() => app.exit(0), 3000); }, +(process.env.TEST_MS || 600000));
});
