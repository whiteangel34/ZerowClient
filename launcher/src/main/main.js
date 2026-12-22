'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { P, ensure } = require('./paths');
const secure = require('./secure-store');
const privacy = require('./privacy');
const proxy = require('./proxy');
const config = require('./config');
const mc = require('./minecraft');
const net = require('./net');
const loaders = require('./loaders');
const auth = require('./auth');
const perf = require('./perf');
const content = require('./content');
const doctor = require('./doctor');
const { GameSession } = require('./launch');
const { MediaWatcher } = require('./media');
const { createFriends } = require('./social-glue');

// Chromium: no GPU vsync throttle on our own window, keep it light while the game runs
app.commandLine.appendSwitch('disable-renderer-backgrounding');
// a second start only brings the open window to the front ('second-instance' below): it must not
// start its own media watcher, friends connection or power-plan restore before quitting
// privacy: Chromium keeps no disk cache of pages and images (skins etc.) in the launcher's app data
app.commandLine.appendSwitch('disable-http-cache');
const primary = app.requestSingleInstanceLock();
if (!primary) app.exit(0);

let win = null;
const session = new GameSession();
const samples = [];          // live stats from the game (1/s)
let loadedModsAtLaunch = new Set();
let runningVersion = '';
let pendingLogin = null;
let cachedGpus = null;

const media = new MediaWatcher((buf) => nativeImage.createFromBuffer(buf).resize({ width: 64, height: 64, quality: 'best' }).toPNG());

function send(ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }

// Last line of defence: a background error is written to launcher-logs/main.log and shown
// as a normal message instead of Electron's "JavaScript error in the main process" box.
function logMainError(kind, err) {
  const text = `[${new Date().toISOString()}] ${kind}: ${(err && err.stack) || err}\n`;
  try { fs.appendFileSync(path.join(ensure(P.logs), 'main.log'), text); } catch { /* nowhere to write */ }
  try { send('toast', { kind: 'error', text: `Something went wrong in the background: ${(err && err.message) || err}` }); } catch { /* window gone */ }
}
process.on('uncaughtException', (e) => logMainError('uncaught', e));
process.on('unhandledRejection', (e) => logMainError('unhandled promise', e));

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 780, minWidth: 1040, minHeight: 660,
    frame: false, backgroundColor: '#04060c', show: false, title: 'ZerowClient',
    icon: path.join(__dirname, '..', 'renderer', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // the hidden friends-network window must not keep the app alive
  win.on('closed', () => { win = null; try { social.stop(); socialTransport.destroy(); } catch { /* */ } });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

app.whenReady().then(() => {
  if (!primary) return;
  // a power plan left on High performance by a session the launcher did not see end
  perf.restorePowerPlan().catch(() => {});
  if (config.load().settings.cleanOldLogs !== false) setTimeout(() => privacy.cleanupLogs(), 15000);
  ensure(P.root);
  createWindow();
  media.start();
  social.start().catch(() => {});
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => { media.stop(); app.quit(); });

// ---------------------------------------------------------------- friends
const friends = createFriends({
  BrowserWindow, ipcMain, send, session, config, auth, P,
  doLaunch: (o) => doLaunch(o), runningVersion: () => runningVersion,
});
const social = friends.social;
const socialTransport = friends.transport;

// ---------------------------------------------------------------- media -> UI + game
media.on('update', (state, { coverChanged }) => {
  send('media', state);
  if (session.bridge && session.bridge.connected) {
    const msg = { type: 'media', title: state.title, artist: state.artist, source: state.source, playing: state.playing, posMs: state.posMs, durMs: state.durMs };
    if (coverChanged) msg.cover = state.cover || '';
    session.bridge.send(msg);
  }
});

// ---------------------------------------------------------------- game session events
session.on('log', (line) => send('game-log', line));
session.on('notice', (text) => send('toast', { kind: 'info', text }));
session.on('engine', (e) => send('engine', e));
let steppedBack = [];
session.on('started', (info) => {
  send('game-state', { running: true, ...info });
  const s = config.load().settings;
  if (s.afterLaunch === 'minimize' && win) win.minimize();
  if (s.afterLaunch === 'hide' && win) win.hide();
  // GPU focus: the launcher steps back so the game gets the CPU and GPU first
  if (s.gpuFocus !== false) {
    // only the launcher's own page and its GPU process: the main and network processes carry
    // friends' connections to your world, which must keep full speed
    const page = win && !win.isDestroyed() ? win.webContents.getOSProcessId() : 0;
    steppedBack = app.getAppMetrics().filter((m) => m.pid === page || m.type === 'GPU').map((m) => m.pid);
    perf.stepBack(steppedBack, true);
  }
});
session.on('bridge-connected', () => {
  const s = config.load().settings;
  session.bridge.send({ type: 'config', settings: pick(s, Object.keys(GAME_OWNED)) });
  // proxy login for the game: over the local link only, never on the command line
  try { const pr = proxy.fromSettings(s); if (pr) session.bridge.send({ type: 'proxy', user: pr.user, pass: pr.pass }); } catch { /* checked at launch */ }
  if (media.state) session.bridge.send({ type: 'media', ...pick(media.state, ['title', 'artist', 'source', 'playing', 'posMs', 'durMs']), cover: media.state.cover || '' });
  send('game-state', { running: true, bridge: true });
  friends.onBridgeConnected();
});
// Settings the player changed in game: the launcher keeps them (otherwise the next start would undo them)
const GAME_OWNED = { occlusionCulling: 'boolean', entityDistance: 'number', blockEntityDistance: 'number', particleLimit: 'number',
  unfocusedFps: 'number', musicWidget: 'boolean', clockWidget: 'boolean', profileWidget: 'boolean', clock24h: 'boolean',
  fxGlass: 'boolean', fxBlur: 'boolean', fxBloom: 'boolean', fxHolo: 'boolean', guardPacks: 'boolean', guardTransfers: 'boolean', guardLinks: 'boolean' };
session.on('bridge', (m) => {
  if (m.type === 'settings' && m.settings && typeof m.settings === 'object') {
    const patch = {};
    for (const [k, t] of Object.entries(GAME_OWNED)) if (typeof m.settings[k] === t) patch[k] = m.settings[k];
    const cur = config.load().settings;
    if (Object.keys(patch).some((k) => cur[k] !== patch[k])) { config.setSettings(patch); send('settings-changed', patch); }
    return;
  }
  if (m.type === 'stats') {
    samples.push({ ...m, t: Date.now() });
    if (samples.length > 600) samples.shift();
    send('stats', m);
  } else if (m.type === 'openLauncher') {
    if (win) { win.show(); win.restore(); win.focus(); send('navigate', m.page || 'play'); }
  } else if (m.type === 'mediaControl') {
    media.control(String(m.action || ''));
  } else if (friends.onBridge(m)) {
    // friends: presence, hosting, socialAction
  } else if (m.type === 'requestRelaunch') {
    send('toast', { kind: 'info', text: 'Relaunching with your new mods...' });
  }
});
session.on('exit', async (info) => {
  runningVersion = '';
  if (steppedBack.length) { perf.stepBack(steppedBack, false); steppedBack = []; }
  friends.onExit();
  // keep what the player changed in game (render distance, FPS cap, FOV, ...) for the next launch
  try {
    const inst = config.instance(info.instanceId);
    const back = perf.optionsFromFile(info.gameDir);
    const effective = { ...(inst.preset && perf.PRESETS[inst.preset] ? perf.PRESETS[inst.preset] : {}), ...(inst.options || {}) };
    const changed = Object.keys(back).filter((k) => k in effective && effective[k] !== back[k]);
    if (changed.length) {
      const options = { ...(inst.options || {}) };
      for (const k of changed) options[k] = back[k];
      config.upsertInstance({ id: inst.id, options, preset: null });
    }
  } catch { /* options.txt missing or unreadable: keep the profile as it is */ }
  const pend = content.applyPending(info.instanceId);
  send('game-state', { running: false, code: info.code });
  if (win && !win.isVisible()) win.show();
  if (info.relaunch) {
    try { await doLaunch({ instanceId: info.instanceId, quickPlay: info.target }); } catch (e) { send('toast', { kind: 'error', text: e.message }); }
    return;
  }
  // Auto engine: remember how many FPS this engine did in real gameplay on this PC
  try {
    const inst = config.instance(info.instanceId);
    const cap = +((inst.options || {}).maxFps || 0);
    const measured = loaders.measureSession(inst, info.engine, samples, cap >= 260 ? 0 : cap);
    if (measured && !inst.shaders) config.upsertInstance({ id: inst.id, engineFps: measured });
  } catch { /* measuring is best-effort */ }
  // Windows reports crashes as exit codes, Linux/macOS native crashes as signals
  const crashed = !info.userStopped && ((info.code !== 0 && info.code !== null) || (!!info.signal && info.signal !== 'SIGTERM'));
  if (crashed) {
    const result = doctor.analyzeCrash({ gameDir: info.gameDir, exitCode: info.code, log: info.log, since: Date.now() - info.ms - 5000 });
    lastCrash = result;
    // Vulkan engine failed on this PC: Auto falls back to OpenGL from now on
    if (info.engine === 'vulkan' && result.findings && result.findings.some((f) => f.id === 'vulkan')) {
      config.upsertInstance({ id: info.instanceId, vulkanFailed: true });
      send('toast', { kind: 'error', text: 'Vulkan did not start on this PC. The next launch uses the OpenGL engine.' });
    }
    send('crash', strip(result));
    if (win) { win.show(); win.restore(); win.focus(); }
  }
  if (pend.errors.length) send('toast', { kind: 'error', text: pend.errors.join('\n') });
});
let lastCrash = null;

function pick(o, keys) { const r = {}; for (const k of keys) r[k] = o[k]; return r; }
function strip(result) { const { context, ...rest } = result; return { ...rest, hasContext: !!context }; }

async function doLaunch({ instanceId, quickPlay }) {
  if (session.busy) throw new Error(session.running ? 'The game is already running.' : 'The game is already starting.');
  const s = config.load().settings;
  const account = await auth.activeSession(s.msClientId);
  if (!account) throw new Error('Add an account first (top right).');
  loadedModsAtLaunch = new Set(content.list(instanceId, 'mods').filter((m) => m.enabled).map((m) => m.file));
  samples.length = 0;
  runningVersion = (config.instance(instanceId) || {}).version || '';
  friends.onLaunch(runningVersion);
  try {
    return await session.launch({ instanceId, account, quickPlay }, (p) => send('progress', p));
  } catch (e) {
    // never got to start: friends should not keep seeing "in game"
    if (!session.running) { runningVersion = ''; friends.onExit(); }
    throw e;
  }
}

// ---------------------------------------------------------------- IPC
const handle = (ch, fn) => ipcMain.handle(ch, async (_e, ...args) => {
  try { return { ok: true, data: await fn(...args) }; } catch (e) { return { ok: false, error: e.message || String(e) }; }
});
friends.registerIpc(handle);


handle('win', (action) => {
  if (!win) return;
  if (action === 'min') win.minimize();
  else if (action === 'max') (win.isMaximized() ? win.unmaximize() : win.maximize());
  else if (action === 'close') win.close();
});

handle('state', async () => {
  const cfg = config.load();
  return { settings: { ...cfg.settings, anthropicKey: undefined, hasAiKey: !!readAiKey(), hasProxyPass: !!proxy.getPassword() }, instances: cfg.instances, selected: cfg.selected,
    accounts: auth.listAccounts(), running: session.running, system: { ramMB: Math.floor(os.totalmem() / 1048576), cpus: os.cpus().length, cpu: (os.cpus()[0] || {}).model, platform: process.platform },
    zerowVersions: config.ZEROW_MOD_VERSIONS, media: media.state };
});

handle('versions', async (force) => {
  const m = await mc.getManifest(force);
  let fabric = new Set();
  try { fabric = await loaders.fabricGameVersions(); } catch { /* offline */ }
  const installed = new Set(fs.existsSync(P.versions) ? fs.readdirSync(P.versions) : []);
  return { latest: m.latest, versions: m.versions.map((v) => ({ id: v.id, type: v.type, releaseTime: v.releaseTime, fabric: fabric.has(v.id), installed: installed.has(v.id), zerow: config.ZEROW_MOD_VERSIONS.includes(v.id) })) };
});

handle('settings:set', (patch) => {
  const s = config.setSettings(patch);
  if ('friendsBroker' in patch || 'friendsIce' in patch) social.start().catch(() => {});
  if (session.bridge && session.bridge.connected) session.bridge.send({ type: 'config', settings: patch });
  return s;
});
handle('instance:save', (inst) => config.upsertInstance(inst));
handle('instance:remove', (id) => config.removeInstance(id));
handle('instance:select', (id) => config.select(id));
handle('privacy:wipeLogs', () => {
  const id = session.running ? session.runningInstance : '';
  const keep = id ? [path.join(P.logs, `game-${id}.log`), path.join(P.instanceDir(id), 'logs', 'latest.log')] : [];
  return privacy.cleanupLogs({ all: true, keep });
});
handle('privacy:wipeChats', () => social.clearChats());
handle('proxy:setPassword', (pass) => { proxy.setPassword(pass); return !!pass; });
handle('proxy:hasPassword', () => !!proxy.getPassword());
handle('proxy:test', async () => {
  const s = config.load().settings;
  const pr = proxy.fromSettings({ ...s, privateConnection: true });
  try { return await proxy.test(pr); } catch (e) { return { ok: false, error: e.message }; }
});
handle('data:openFolder', () => shell.openPath(ensure(P.root)));
const OPEN_FOLDERS = new Set(['', 'mods', 'resourcepacks', 'shaderpacks', 'saves', 'screenshots', 'logs', 'config', 'crash-reports']);
handle('instance:openFolder', (id, sub) => {
  if (!OPEN_FOLDERS.has(sub || '')) throw new Error('Unknown folder.');
  return shell.openPath(ensure(path.join(P.instanceDir(id), sub || '')));
});

handle('launch', (instanceId) => doLaunch({ instanceId }));
handle('kill', () => session.kill());
handle('install', async (versionId) => mc.install(versionId, (p) => send('progress', p)).then(() => true));

handle('ram:recommend', (opts) => perf.recommendRam(opts));
// One click: every boost that does not change what you see.
handle('perf:max', (id) => {
  const inst = config.instance(id);
  const changes = [];
  const s = config.load().settings;
  const want = { gpuRouting: true, powerBoost: true, gpuFocus: true, priority: s.priority === 'high' ? 'high' : 'above', ramMode: 'auto' };
  const label = { gpuRouting: 'dedicated GPU', powerBoost: 'High performance power plan', gpuFocus: 'GPU focus', priority: 'higher CPU priority', ramMode: 'auto RAM' };
  for (const [k, v] of Object.entries(want)) if (s[k] !== v) changes.push(label[k]);
  config.setSettings(want);
  const o = { ...(inst.options || {}) };
  if (o.enableVsync !== false) { o.enableVsync = false; changes.push('VSync off'); }
  if ((o.maxFps || 0) < 260) { o.maxFps = 260; changes.push('no FPS limit'); }
  const patch = { id: inst.id, options: o };
  if (inst.boost === false) { patch.boost = true; changes.push('boost mods'); }
  if (inst.engine === 'opengl' && !inst.shaders) { patch.engine = 'auto'; changes.push('Auto engine'); }
  config.upsertInstance(patch);
  return { changes };
});
handle('engine:preview', (id) => {
  const inst = config.instance(id);
  const pick = loaders.pickEngine(inst, P.instanceDir(inst.id));
  const boost = inst.boost !== false;
  const mods = pick.engine === 'vulkan' ? ['VulkanMod'] : pick.engine === 'opengl' ? ['Sodium', ...(inst.shaders ? ['Iris'] : [])] : [];
  if (boost && (pick.engine === 'vulkan' || pick.engine === 'opengl')) mods.push(...loaders.ENGINE_SETS.boost.map((m) => m.name), ...(pick.engine === 'opengl' ? loaders.ENGINE_SETS.boostGl.map((m) => m.name) : []));
  return { ...pick, mods, vulkan: loaders.vulkanAvailable(), vulkanFailed: !!inst.vulkanFailed, measured: inst.engineFps || null, mode: inst.engine || 'auto' };
});
handle('perf:gpus', async () => (cachedGpus = cachedGpus || await perf.listGpus()));
handle('perf:power', () => perf.getPowerPlan());

// accounts
handle('account:offline', (name) => { const r = auth.addOffline(name); social.start().catch(() => {}); return r; });
handle('account:list', () => auth.listAccounts());
handle('account:select', (uuid) => { const r = auth.setActive(uuid); social.start().catch(() => {}); return r; });
handle('account:remove', (uuid) => { const r = auth.remove(uuid); social.start().catch(() => {}); return r; });
handle('account:msStart', async () => {
  const id = config.load().settings.msClientId;
  const dc = await auth.startDeviceLogin(id);
  const token = { cancelled: false };
  pendingLogin = token;
  auth.finishDeviceLogin(id, dc, () => token.cancelled)
    .then((acc) => { send('login', { ok: true, account: acc }); social.start().catch(() => {}); })
    .catch((e) => send('login', { ok: false, error: e.message }));
  return { code: dc.user_code, url: dc.verification_uri };
});
handle('account:msCancel', () => { if (pendingLogin) pendingLogin.cancelled = true; });
handle('open', (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

// content
handle('content:list', (id, kind) => content.list(id, kind));
handle('content:pick', async (id, kind) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: kind, extensions: kind === 'mods' ? ['jar'] : ['zip'] }] });
  if (r.canceled) return [];
  return importAndReload(id, r.filePaths, kind);
});
handle('content:import', (id, files) => importAndReload(id, files));
handle('content:toggle', (id, kind, file, enabled) => {
  const r = content.setEnabled(id, kind, file, enabled, session.running);
  if (session.running) liveReload(kind, enabled ? file.replace(/\.disabled$/, '') : null);
  return r;
});
handle('content:remove', (id, kind, file) => content.remove(id, kind, file, session.running));
handle('content:reload', (kind) => liveReload(kind));
handle('content:relaunch', () => {
  if (!session.bridge || !session.bridge.connected) throw new Error('The game is not connected.');
  session.relaunchRequested = true;
  session.bridge.send({ type: 'relaunch' });
});

function importAndReload(id, files, kind) {
  const added = content.importFiles(id, files, kind);
  if (session.running) {
    for (const a of added) if (a.kind && a.kind !== 'mods') liveReload(a.kind, a.file);
    const staged = content.stagedCount(id, loadedModsAtLaunch);
    if (session.bridge) session.bridge.send({ type: 'modsStaged', count: staged });
  }
  return added;
}

function liveReload(kind, file) {
  if (!session.bridge || !session.bridge.connected) return false;
  if (kind === 'resourcepacks') return session.bridge.send({ type: 'reloadPacks', enable: file || null });
  if (kind === 'shaderpacks') return session.bridge.send({ type: 'reloadShaders', pack: file || null });
  if (kind === 'mods') return session.bridge.send({ type: 'modsStaged', count: content.stagedCount(config.load().selected, loadedModsAtLaunch) });
  return false;
}

// AI doctor
let aiKeyMem = '';   // used when Windows encryption is unavailable: the key is never written as plain text there
function readAiKey() {
  if (aiKeyMem) return aiKeyMem;
  const f = path.join(P.root, 'ai.key');
  const r = secure.read(f);
  if (r.text && !r.encrypted && secure.available()) { secure.shred(f); secure.write(f, r.text.trim()); }   // old plain file
  return (r.text || '').trim();
}
handle('ai:setKey', (key) => {
  const f = path.join(P.root, 'ai.key');
  if (!key) { aiKeyMem = ''; secure.shred(f); return false; }
  const k = String(key).trim();
  aiKeyMem = secure.write(f, k) ? '' : k;
  return true;
});
handle('doctor:lastCrash', () => (lastCrash ? strip(lastCrash) : null));
handle('doctor:scanLatest', (id) => {
  const gameDir = P.instanceDir(id);
  lastCrash = doctor.analyzeCrash({ gameDir, exitCode: null, since: 0 });
  return strip(lastCrash);
});
handle('doctor:performance', async (id) => {
  const inst = config.instance(id);
  const s = config.load().settings;
  const opts = perf.readOptions(path.join(P.instanceDir(id), 'options.txt'));
  const env = { gpus: cachedGpus || await perf.listGpus(), ram: s.ramMB, shaders: inst.shaders, maxFps: +opts.get('maxFps') || 0, vsync: opts.get('enableVsync') === 'true', powerPlan: await perf.getPowerPlan() };
  return doctor.analyzePerformance(samples.slice(-120), env);
});
handle('doctor:ask', async ({ kind, question, instanceId }) => {
  const s = config.load().settings;
  const local = kind === 'crash' && lastCrash ? lastCrash
    : { findings: (doctor.analyzePerformance(samples.slice(-120), {}).findings), samples: samples.slice(-60), context: { logTail: session.log.slice(-300).join('\n'), mods: content.list(instanceId, 'mods').map((m) => `${m.name} ${m.version || ''}`) } };
  return doctor.askClaude({ apiKey: readAiKey(), model: s.aiModel, kind, question, local,
    system: { os: `${os.type()} ${os.release()}`, cpu: (os.cpus()[0] || {}).model, ramMB: Math.floor(os.totalmem() / 1048576), gpus: cachedGpus, gameRamMB: s.ramMB } });
});
handle('doctor:action', async (a, instanceId) => {
  const s = config.load().settings;
  const inst = config.instance(instanceId);
  switch (a.type) {
    case 'ramPlus': return config.setSettings({ ramMode: 'manual', ramMB: Math.min((s.ramMode === 'auto' ? perf.recommendRam({}) : s.ramMB) + 1024, Math.floor(os.totalmem() / 1048576 * 0.75)) });
    case 'ramAuto': return config.setSettings({ ramMode: 'auto' });
    case 'gpuRoute': return config.setSettings({ gpuRouting: true });
    case 'disableShaders': return config.upsertInstance({ id: instanceId, shaders: false });
    case 'engine': return config.upsertInstance({ id: instanceId, engine: a.value, ...(a.value === 'opengl' ? {} : { vulkanFailed: false }) });
    case 'renderDown': return config.upsertInstance({ id: instanceId, preset: null, options: { ...inst.options, renderDistance: Math.max(2, (inst.options.renderDistance || 12) - 2), simulationDistance: Math.max(5, (inst.options.simulationDistance || 8) - 2) } });
    case 'disableFile': return content.setEnabled(instanceId, 'mods', a.file, false, session.running);
    case 'disableMod': {
      const m = content.list(instanceId, 'mods').find((x) => x.id === a.modId);
      if (!m) throw new Error(`${a.modId} is not in your mods folder.`);
      return content.setEnabled(instanceId, 'mods', m.file, false, session.running);
    }
    case 'set':
      if (a.key in s) return config.setSettings({ [a.key]: a.value });
      return config.upsertInstance({ id: instanceId, preset: null, options: { ...inst.options, [a.key]: a.value } });
    case 'verify': {
      net.setVerifyMode('full');
      try { await mc.install(inst.loader === 'fabric' ? await loaders.installFabric(inst.version) : inst.version, (p) => send('progress', p)); }
      finally { net.setVerifyMode('fast'); }
      return true;
    }
    default: throw new Error('Unknown action.');
  }
});
