'use strict';
// Builds the exact java command for any Minecraft version and runs it.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { P, ensure } = require('./paths');
const mc = require('./minecraft');
const java = require('./java');
const loaders = require('./loaders');
const perf = require('./perf');
const privacy = require('./privacy');
const proxy = require('./proxy');
const config = require('./config');
const net = require('./net');
const { Bridge } = require('./bridge');

const LAUNCHER_NAME = 'ZerowClient';
const LAUNCHER_VERSION = '1.0.0';

/** Location of the bundled Zerow mod jar (packaged app: resources/mod, dev: ./mod). */
function zerowModJar() {
  const dirs = [process.resourcesPath && path.join(process.resourcesPath, 'mod'), path.join(__dirname, '..', '..', 'mod')].filter(Boolean);
  for (const d of dirs) {
    try {
      const f = fs.readdirSync(d).find((n) => /^zerow-.*\.jar$/.test(n));
      if (f) return path.join(d, f);
    } catch { /* not there */ }
  }
  return null;
}

// ------------------------------------------------------------------ argument building
function substitute(str, vars) {
  return str.replace(/\$\{([a-zA-Z_]+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/**
 * Turns a version's "arguments" (1.13+) or "minecraftArguments" (older) into argv lists.
 * Unknown placeholders in game arguments drop the flag they belong to.
 */
function buildArgs(version, vars, features) {
  const jvm = [];
  const game = [];
  const flatten = (list, out) => {
    for (const a of list || []) {
      if (typeof a === 'string') out.push(a);
      else if (mc.allowed(a.rules, features)) out.push(...(Array.isArray(a.value) ? a.value : [a.value]));
    }
  };
  if (version.arguments) {
    flatten(version.arguments.jvm, jvm);
    flatten(version.arguments.game, game);
  } else {
    // What the official launcher used before 1.13
    if (mc.osName() === 'windows') jvm.push('-XX:HeapDumpPath=MojangTricksIntelDriversForPerformance_javaw.exe_minecraft.exe.heapdump');
    if (mc.osName() === 'osx') jvm.push('-XstartOnFirstThread');
    jvm.push('-Djava.library.path=${natives_directory}', '-Dminecraft.launcher.brand=${launcher_name}', '-Dminecraft.launcher.version=${launcher_version}', '-cp', '${classpath}');
    game.push(...(version.minecraftArguments || '').split(/\s+/).filter(Boolean));
  }
  const outJvm = jvm.map((a) => substitute(a, vars));
  const outGame = [];
  for (let i = 0; i < game.length; i++) {
    const v = substitute(game[i], vars);
    if (/\$\{[a-zA-Z_]+\}/.test(v)) {
      // drop "--flag ${unknown}" pairs and lone unknowns
      if (outGame.length && outGame[outGame.length - 1].startsWith('--')) outGame.pop();
      continue;
    }
    outGame.push(v);
  }
  return { jvm: outJvm, game: outGame };
}

/** Does this version understand --quickPlay* ? (1.20+) */
function hasQuickPlay(version) {
  return JSON.stringify((version.arguments || {}).game || []).includes('is_quick_play_multiplayer');
}

// ------------------------------------------------------------------ the session
/**
 * What may go into the launcher's log file on disk: null drops the line.
 * Chat lines ([CHAT], whispers) never get saved; session tokens and access tokens are masked.
 */
function privateLine(line) {
  if (/\[CHAT\]|\[System\] \[CHAT\]|whispers to you|^\s*<[^>]{1,16}> /.test(line)) return null;
  return line
    .replace(/(--accessToken\s+|--session\s+|accessToken[=:]\s*)\S+/gi, '$1<hidden>')
    .replace(/token:[\w.-]{20,}(:[0-9a-f]{32})?/g, 'token:<hidden>')
    .replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, '<jwt hidden>');
}

class GameSession extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.bridge = null;
    this.log = [];
    this.lastTarget = null; // {server} or {world}
    this.relaunchRequested = false;
    this.restorePowerPlan = null;
  }

  get running() { return !!this.proc; }

  _pushLog(line) {
    this.log.push(line);
    if (this.log.length > 4000) this.log.splice(0, this.log.length - 4000);
    this.emit('log', line);
  }

  /**
   * opts: { instanceId, account (with accessToken), quickPlay: {server}|{world} }
   */
  /** True from the moment Play is pressed until the game has exited. */
  get busy() { return !!this.proc || !!this.preparing; }

  async launch(opts, progress = () => {}) {
    if (this.proc) throw new Error('The game is already running.');
    if (this.preparing) throw new Error('The game is already starting.');
    this.preparing = true;
    try {
      return await this._launch(opts, progress);
    } catch (e) {
      // failed before the game ran: undo the machine-level changes made so far
      if (!this.proc) {
        if (this.bridge) { this.bridge.stop(); this.bridge = null; }
        if (this.restorePowerPlan) { await perf.restorePowerPlan(this.restorePowerPlan); this.restorePowerPlan = null; }
      }
      throw e;
    } finally {
      this.preparing = false;
    }
  }

  async _launch(opts, progress) {
    const cfg = config.load();
    const s = cfg.settings;
    const inst = config.instance(opts.instanceId);
    if (!inst) throw new Error('Profile not found.');
    // private connection: only ZerowClient's own mod can send server connections through the proxy,
    // so other versions are not started at all (a silent direct connection would show the real IP)
    const priv = proxy.fromSettings(s);
    if (priv && !config.zerowModSupported(inst)) throw new Error('Private connection is on, but only ZerowClient on 1.21.11 (Fabric) can hide your IP from servers. Switch to that version, or turn Private connection off in Settings → Privacy to play this one.');
    const acc = opts.account;
    const gameDir = ensure(P.instanceDir(inst.id));

    // 1. Version (+ Fabric profile)
    let versionId = inst.version;
    if (inst.loader === 'fabric') {
      progress({ stage: 'Fabric', done: 0, total: 1 });
      versionId = await loaders.installFabric(inst.version);
    }
    const { version, libs, assets } = await mc.install(versionId, progress);

    // 2. Java
    const runtime = await java.ensureRuntime(version, progress);
    const exe = java.javaExe(runtime.home);

    // 3. Render engine: Vulkan (VulkanMod) or OpenGL (Sodium, + Iris for shaders), plus the boost mods.
    //    Loaded from the launcher's folder; older versions put Sodium/Iris into mods/, which is cleaned up here.
    let engineFiles = [];
    let tuneNote = '';
    this.engine = 'vanilla';
    if (inst.loader === 'fabric') {
      await loaders.syncManaged(gameDir, { files: [], skipped: [] }, () => {});
      progress({ stage: 'Render engine', done: 0, total: 1 });
      const eng = await loaders.resolveEngine(inst, gameDir);
      this.engine = eng.engine;
      engineFiles = await loaders.ensureEngineFiles(eng.files, (p) => progress({ stage: eng.engine === 'vulkan' ? 'Vulkan engine' : 'Render engine', ...p }));
      loaders.prepareEngineConfigs(gameDir, engineFiles);
      const tuned = loaders.tuneEngine(gameDir, eng.engine, (inst.engineFps || {})[eng.engine], !!inst.shaders);
      if (tuned && tuned.changed) tuneNote = `[ZerowClient] ${eng.engine === 'vulkan' ? 'VulkanMod frame queue' : 'Sodium render-ahead'} set to ${tuned.value}`;
      this.emit('engine', { engine: eng.engine, reason: eng.reason, mods: eng.files.map((f) => f.name) });
      if (eng.skipped.length) this.emit('notice', `Skipped: ${eng.skipped.map((x) => `${x.name} (${x.reason})`).join(', ')}`);
    }

    // 4. Natives, legacy assets, options
    progress({ stage: 'Preparing', done: 0, total: 1 });
    const nativesDir = path.join(P.versionDir(versionId), 'natives');
    mc.extractNatives(libs.natives, nativesDir);
    const legacyDir = mc.materializeLegacyAssets(assets.index, assets.id, gameDir);
    const presetValues = inst.preset && perf.PRESETS[inst.preset] ? perf.PRESETS[inst.preset] : {};
    perf.applyOptions(gameDir, { ...presetValues, ...(inst.options || {}) });
    privacy.applyGameOptions(gameDir, s);

    // 5. Machine-level boosts
    if (s.gpuRouting) await perf.routeToDedicatedGpu([java.javaExe(runtime.home, false), java.javaExe(runtime.home, true)]);
    if (s.powerBoost) {
      const plan = await perf.getPowerPlan();
      if (plan && plan.kind !== 'high' && await perf.setPowerPlan('high')) { this.restorePowerPlan = plan.guid; perf.rememberPowerPlan(plan.guid); }
    }

    // 6. Bridge for live reload + stats (Zerow mod only)
    const modJar = config.zerowModSupported(inst) ? zerowModJar() : null;
    if (modJar) {
      this.bridge = new Bridge();
      await this.bridge.start();
      this.bridge.on('session', (m) => { this.lastTarget = m.server ? { server: m.server } : m.world ? { world: m.world } : null; });
      this.bridge.on('requestRelaunch', () => { this.relaunchRequested = true; });
      this.bridge.on('message', (m) => this.emit('bridge', m));
      this.bridge.on('connected', () => this.emit('bridge-connected'));
    }

    // 7. Skin for the in-game profile head
    let skinFile = '';
    if (acc.skinUrl) {
      skinFile = path.join(P.cache, 'skins', acc.uuid + '.png');
      try { await net.download(acc.skinUrl, skinFile); } catch { skinFile = ''; }
    }

    // 8. Arguments
    const ram = s.ramMode === 'auto' ? perf.recommendRam({ modded: inst.loader !== 'vanilla', shaders: inst.shaders, modCount: countMods(gameDir) }) : s.ramMB;
    const classpath = [...new Set([...libs.classpath.map((l) => l.path), P.versionJar(version.jar || version.id)])];
    const qp = opts.quickPlay || null;
    const features = {
      is_demo_user: false,
      has_custom_resolution: !!(s.windowW && s.windowH),
      has_quick_plays_support: false,
      is_quick_play_singleplayer: !!(qp && qp.world && hasQuickPlay(version)),
      is_quick_play_multiplayer: !!(qp && qp.server && hasQuickPlay(version)),
      is_quick_play_realms: false,
    };
    const vars = {
      auth_player_name: acc.name, auth_uuid: acc.uuid, auth_access_token: acc.accessToken, auth_xuid: acc.xuid || '0',
      auth_session: `token:${acc.accessToken}:${acc.uuid}`, clientid: s.msClientId || '0',
      user_type: acc.type === 'msa' ? 'msa' : 'legacy', user_properties: '{}',
      version_name: version.id, version_type: version.type || 'release',
      game_directory: gameDir, assets_root: P.assets, game_assets: legacyDir || P.assets,
      assets_index_name: version.assets || (version.assetIndex && version.assetIndex.id) || 'legacy',
      natives_directory: nativesDir, launcher_name: LAUNCHER_NAME, launcher_version: LAUNCHER_VERSION,
      classpath: classpath.join(path.delimiter), classpath_separator: path.delimiter, library_directory: P.libraries,
      resolution_width: s.windowW, resolution_height: s.windowH,
      quickPlayMultiplayer: qp && qp.server ? qp.server : '', quickPlaySingleplayer: qp && qp.world ? qp.world : '',
      quickPlayPath: path.join(gameDir, 'quickPlay', 'log.json'), quickPlayRealms: '',
    };
    const built = buildArgs(version, vars, features);

    const jvm = [...perf.jvmFlags(runtime.major, ram, s.gc), ...built.jvm];
    if (version.logging && version.logging.client) {
      const f = version.logging.client;
      jvm.push(f.argument.replace('${path}', path.join(P.assets, 'log_configs', f.file.id)));
    }
    const addMods = [...(modJar ? [modJar] : []), ...engineFiles];
    if (addMods.length) jvm.push(`-Dfabric.addMods=${addMods.join(path.delimiter)}`);
    if (modJar) {
      jvm.push(`-Dzerow.bridge=${this.bridge.port}:${this.bridge.token}`, `-Dzerow.engine=${this.engine}`);
      if (process.env.ZEROW_SOCIAL_TEST === '1') jvm.push('-Dzerow.socialTest=true');   // automated tests only: LAN without Mojang
      if (skinFile) jvm.push(`-Dzerow.skin=${skinFile}`);
      jvm.push(`-Dzerow.account=${acc.type}`, `-Dzerow.playtime=${inst.playtimeMs || 0}`);
      if (s.gpuFocus === false) jvm.push('-Dzerow.gpuFocus=false');
      if (priv) jvm.push(`-Dzerow.proxy=${priv.host.includes(':') ? `[${priv.host}]` : priv.host}:${priv.port}`);
      if (priv && process.env.ZEROW_PROXY_TEST === '1') jvm.push('-Dzerow.proxy.all=true');   // automated tests only: local servers too
    }
    const game = [...built.game];
    // Minecraft's own downloads (server resource packs, skins) through the same proxy
    if (priv) game.push('--proxyHost', priv.host, '--proxyPort', String(priv.port));
    if (qp && qp.server && !hasQuickPlay(version)) {
      const [host, port] = qp.server.split(':');
      game.push('--server', host, '--port', port || '25565');
    }
    if (!version.arguments && s.windowW && s.windowH) game.push('--width', String(s.windowW), '--height', String(s.windowH));

    const argv = [...jvm, version.mainClass, ...game];
    this.log = [];
    this._pushLog(`[ZerowClient] ${exe} ${redact(argv).join(' ')}`);
    if (tuneNote) this._pushLog(tuneNote);

    // 9. Run
    const started = Date.now();
    // VulkanMod picks its window system from XDG_SESSION_TYPE on Linux; without it, it fails to open a window.
    const env = { ...process.env };
    // private connection login: in the environment, not on the command line (which ends up in crash reports)
    delete env.ZEROW_PROXY_USER; delete env.ZEROW_PROXY_PASS;
    if (priv) { env.ZEROW_PROXY_USER = priv.user; env.ZEROW_PROXY_PASS = priv.pass; }
    if (process.platform === 'linux' && this.engine === 'vulkan' && !env.XDG_SESSION_TYPE) env.XDG_SESSION_TYPE = env.WAYLAND_DISPLAY && !env.DISPLAY ? 'wayland' : 'x11';
    this.proc = spawn(exe, argv, { cwd: gameDir, env, windowsHide: false, stdio: ['ignore', 'pipe', 'pipe'] });
    this.runningInstance = inst.id;
    if (!this.proc.pid) {
      // Java could not be started at all (missing, or blocked/quarantined by antivirus): undo and explain
      const err = await new Promise((r) => this.proc.once('error', r));
      this.proc = null;
      if (this.bridge) { this.bridge.stop(); this.bridge = null; }
      if (this.restorePowerPlan) { await perf.restorePowerPlan(this.restorePowerPlan); this.restorePowerPlan = null; }
      throw new Error(`Couldn't start Java (${err.code || err.message}). If your antivirus blocked it, allow ZerowClient and press Play again (missing Java files are downloaded again).`);
    }
    this.proc.on('error', (e) => this._pushLog(`[ZerowClient] Java process error: ${e.message}`));
    perf.setPriority(this.proc.pid, s.priority);
    if (s.gpuFocus !== false && process.platform === 'win32') {
      const pid = this.proc.pid;
      perf.focusGame(pid).then((r) => this._pushLog(r.ok
        ? `[ZerowClient] GPU focus: scheduling priority ${r.gpu}, power throttling ${r.noThrottle ? 'off' : 'unchanged'}`
        : `[ZerowClient] GPU focus not applied: ${r.reason || r.error}`));
    }
    const logFile = fs.createWriteStream(path.join(ensure(P.logs), `game-${inst.id}.log`));
    logFile.on('error', () => { /* log file locked or disk full: the game keeps running, the in-app log still works */ });
    const parser = new LogParser((line) => {
      // the saved copy leaves out chat (private messages from servers) and anything token-like
      const priv = privateLine(line);
      if (priv !== null) logFile.write(priv + '\n');
      this._pushLog(line);
    });
    const onData = (d) => parser.push(d.toString('utf8'));
    this.proc.stdout.on('data', onData);
    this.proc.stderr.on('data', onData);
    this.emit('started', { pid: this.proc.pid, version: version.id, ram, java: runtime.version });

    this.proc.on('exit', async (code, signal) => {
      logFile.end();
      const ms = Date.now() - started;
      config.upsertInstance({ id: inst.id, playtimeMs: (inst.playtimeMs || 0) + ms, lastPlayed: Date.now() });
      if (this.bridge) { this.bridge.stop(); this.bridge = null; }
      if (this.restorePowerPlan) { await perf.restorePowerPlan(this.restorePowerPlan); this.restorePowerPlan = null; }
      this.proc = null;
      const relaunch = this.relaunchRequested;
      const userStopped = this.userStopped;
      this.relaunchRequested = false;
      this.userStopped = false;
      this.emit('exit', { code, signal, ms, gameDir, relaunch, userStopped, target: this.lastTarget, instanceId: inst.id, engine: this.engine, log: this.log.slice() });
    });
    return { pid: this.proc.pid };
  }

  kill() { if (this.proc) { this.userStopped = true; this.proc.kill(); } }
}

/**
 * Mojang's log config makes the game print log4j XML events (meant for launchers).
 * This turns them back into normal log lines; plain lines pass through.
 */
class LogParser {
  constructor(onLine) { this.buf = ''; this.onLine = onLine; }
  push(text) {
    this.buf += text;
    for (;;) {
      const start = this.buf.indexOf('<log4j:Event');
      if (start < 0) { this._plain(this.buf, true); this.buf = ''; return; }
      if (start > 0) { this._plain(this.buf.slice(0, start), true); this.buf = this.buf.slice(start); }
      const end = this.buf.indexOf('</log4j:Event>');
      if (end < 0) { if (this.buf.length > 2e6) this.buf = ''; return; }
      const ev = this.buf.slice(0, end); this.buf = this.buf.slice(end + 14);
      const attr = (k) => ((ev.match(new RegExp(k + '="([^"]*)"')) || [])[1] || '');
      const cdata = (tag) => ((ev.match(new RegExp('<log4j:' + tag + '><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></log4j:' + tag + '>')) || [])[1] || '');
      const t = new Date(+attr('timestamp') || Date.now()).toTimeString().slice(0, 8);
      this.onLine(`[${t}] [${attr('thread')}/${attr('level')}] (${attr('logger')}) ${cdata('Message')}`);
      const thr = cdata('Throwable');
      if (thr) for (const l of thr.split(/\r?\n/)) if (l.trim()) this.onLine(l);
    }
  }
  _plain(text) { for (const l of text.split(/\r?\n/)) if (l.trim() && !/^\s*<\/?log4j/.test(l)) this.onLine(l); }
}

function countMods(gameDir) {
  try { return fs.readdirSync(path.join(gameDir, 'mods')).filter((f) => f.endsWith('.jar')).length; } catch { return 0; }
}

function redact(argv) {
  return argv.map((a, i) => (argv[i - 1] === '--accessToken' || /^-Dzerow\.bridge=/.test(a) ? (a.startsWith('-D') ? '-Dzerow.bridge=<hidden>' : '<hidden>') : a));
}

module.exports = { privateLine, GameSession, LogParser, buildArgs, substitute, hasQuickPlay, zerowModJar, redact };
