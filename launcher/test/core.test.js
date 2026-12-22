'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.ZEROW_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'zerow-test-'));

const mc = require('../src/main/minecraft');
const { buildArgs, hasQuickPlay, redact } = require('../src/main/launch');
const perf = require('../src/main/perf');
const auth = require('../src/main/auth');
const doctor = require('../src/main/doctor');

test('Mojang rule semantics', () => {
  assert.strictEqual(mc.allowed(undefined), true);
  assert.strictEqual(mc.allowed([{ action: 'allow' }]), true);
  assert.strictEqual(mc.allowed([{ action: 'allow', os: { name: 'nope' } }]), false);
  assert.strictEqual(mc.allowed([{ action: 'allow' }, { action: 'disallow', os: { name: mc.osName() } }]), false);
  assert.strictEqual(mc.allowed([{ action: 'allow', features: { is_demo_user: true } }], { is_demo_user: false }), false);
  assert.strictEqual(mc.allowed([{ action: 'allow', features: { has_custom_resolution: true } }], { has_custom_resolution: true }), true);
});

test('maven paths', () => {
  assert.strictEqual(mc.mavenPath('net.fabricmc:fabric-loader:0.20.1'), 'net/fabricmc/fabric-loader/0.20.1/fabric-loader-0.20.1.jar');
  assert.strictEqual(mc.mavenPath('org.lwjgl:lwjgl:3.3.3:natives-windows'), 'org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-windows.jar');
  assert.strictEqual(mc.mavenPath('a.b:c:1@zip'), 'a/b/c/1/c-1.zip');
});

test('legacy minecraftArguments + unknown placeholders dropped', () => {
  const v = { minecraftArguments: '--username ${auth_player_name} --session ${auth_session} --gameDir ${game_directory} --weird ${nope}' };
  const r = buildArgs(v, { auth_player_name: 'Steve', auth_session: 'token:x:y', game_directory: '/g', natives_directory: '/n', classpath: 'a:b', launcher_name: 'Z', launcher_version: '1' }, {});
  assert.deepStrictEqual(r.game, ['--username', 'Steve', '--session', 'token:x:y', '--gameDir', '/g']);
  assert.ok(r.jvm.includes('-Djava.library.path=/n'));
  assert.ok(r.jvm.includes('a:b'));
});

test('modern arguments with features (quick play)', () => {
  const v = { arguments: {
    game: ['--username', '${auth_player_name}',
      { rules: [{ action: 'allow', features: { is_quick_play_multiplayer: true } }], value: ['--quickPlayMultiplayer', '${quickPlayMultiplayer}'] },
      { rules: [{ action: 'allow', features: { is_demo_user: true } }], value: '--demo' }],
    jvm: ['-cp', '${classpath}'] } };
  assert.strictEqual(hasQuickPlay(v), true);
  const r = buildArgs(v, { auth_player_name: 'A', quickPlayMultiplayer: 'play.example.net:25565', classpath: 'cp' }, { is_quick_play_multiplayer: true });
  assert.deepStrictEqual(r.game, ['--username', 'A', '--quickPlayMultiplayer', 'play.example.net:25565']);
  assert.deepStrictEqual(r.jvm, ['-cp', 'cp']);
});

test('access token never shown in the logged command', () => {
  assert.deepStrictEqual(redact(['--accessToken', 'SECRET', '-Dzerow.bridge=1:tok']), ['--accessToken', '<hidden>', '-Dzerow.bridge=<hidden>']);
});

test('offline UUID matches the vanilla server', () => {
  // UUID.nameUUIDFromBytes("OfflinePlayer:Notch")
  assert.strictEqual(auth.offlineUuid('Notch'), 'b50ad385829d3141a2167e7d7539ba7f');
});

test('JVM flags', () => {
  const g1 = perf.jvmFlags(21, 4096, 'g1');
  assert.ok(g1.includes('-Xmx4096m') && g1.includes('-XX:+UseG1GC') && g1.includes('-XX:G1HeapRegionSize=8M'));
  assert.ok(perf.jvmFlags(21, 4096, 'zgc').includes('-XX:+ZGenerational'));
  assert.ok(!perf.jvmFlags(25, 4096, 'zgc').includes('-XX:+ZGenerational'), 'Java 23+ has no ZGenerational flag');
  assert.ok(perf.jvmFlags(8, 2048, 'zgc').includes('-XX:+UseG1GC'), 'ZGC needs Java 21+');
  const r = perf.recommendRam({ modded: true, shaders: true, totalMB: 6144 });
  assert.ok(r <= 3072 && r >= 2048);
});

test('options.txt keeps each version\'s format (1.21.11 preset, quoted clouds, boolean ao)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-'));
  fs.writeFileSync(path.join(dir, 'options.txt'), 'ao:true\ngraphicsPreset:"fancy"\nrenderClouds:"true"\nrenderDistance:12\nlang:de_de\n');
  perf.applyOptions(dir, { ...perf.PRESETS.competitive, fov: 90 });
  const o = perf.readOptions(path.join(dir, 'options.txt'));
  assert.strictEqual(o.get('graphicsPreset'), '"custom"');
  assert.strictEqual(o.get('renderClouds'), '"false"');
  assert.strictEqual(o.get('ao'), 'true');
  assert.strictEqual(o.get('renderDistance'), '8');
  assert.strictEqual(o.get('lang'), 'de_de');
  assert.strictEqual(o.get('fov'), '0.5000');
  // old version: fancyGraphics + numeric ao
  fs.writeFileSync(path.join(dir, 'options.txt'), 'ao:2\nfancyGraphics:true\n');
  perf.applyOptions(dir, perf.PRESETS.potato);
  const o2 = perf.readOptions(path.join(dir, 'options.txt'));
  assert.strictEqual(o2.get('fancyGraphics'), 'false');
  assert.strictEqual(o2.get('ao'), '0');
});

function crashDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crash-'));
  fs.mkdirSync(path.join(dir, 'crash-reports')); fs.mkdirSync(path.join(dir, 'mods'));
  for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), c);
  return dir;
}

test('doctor: out of memory', () => {
  const r = doctor.analyzeCrash({ gameDir: crashDir({}), exitCode: 1, log: ['java.lang.OutOfMemoryError: Java heap space'] });
  assert.strictEqual(r.findings[0].id, 'oom');
});

test('doctor: wrong Java version', () => {
  const r = doctor.analyzeCrash({ gameDir: crashDir({}), exitCode: 1, log: ['java.lang.UnsupportedClassVersionError: x has been compiled by a more recent version of the Java Runtime (class file version 65.0), this version of the Java Runtime only recognizes class file versions up to 61.0'] });
  assert.strictEqual(r.findings[0].title, 'Needs Java 21, ran on Java 17');
});

test('doctor: mixin failure names the mod', () => {
  const r = doctor.analyzeCrash({ gameDir: crashDir({ 'crash-reports/crash-2026-12-17_00.00.00-client.txt': 'Description: Initializing game\n\norg.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError\nCaused by: org.spongepowered.asm.mixin.injection.throwables.InvalidInjectionException: Critical injection failure: @Inject annotation on render could not find any targets matching \'x\' in net/minecraft/class_329. [PREINJECT Applicator Phase -> xaerominimap.mixins.json:MixinGui from mod xaerominimap -> Prepare Injections]' }), exitCode: 1, log: [] });
  const f = r.findings.find((x) => x.id === 'mixin');
  assert.ok(f && f.actions[0].modId === 'xaerominimap', JSON.stringify(r.findings));
  assert.strictEqual(r.description, 'Initializing game');
});

test('doctor: NVIDIA driver native crash', () => {
  const r = doctor.analyzeCrash({ gameDir: crashDir({ 'hs_err_pid1234.log': '# Problematic frame:\n# C  [nvoglv64.dll+0xd2a5b1]\n' }), exitCode: -1073741819, log: [] });
  assert.strictEqual(r.findings[0].title, 'NVIDIA driver crashed');
});

test('doctor: performance finds the wrong GPU and stutter', () => {
  const samples = Array.from({ length: 30 }, () => ({ fps: 200, low1: 40, mem: 1000, memMax: 4000, gpu: 'AMD Radeon(TM) Graphics', entities: 50, focused: true }));
  const r = doctor.analyzePerformance(samples, { gpus: [{ name: 'AMD Radeon(TM) Graphics' }, { name: 'NVIDIA GeForce RTX 4070 Laptop GPU' }] });
  const ids = r.findings.map((f) => f.id);
  assert.ok(ids.includes('wrong-gpu') && ids.includes('stutter'), ids.join());
});

test('doctor: logs are scrubbed before going to the AI', () => {
  const s = doctor.scrub('--accessToken eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop C:\\Users\\Max\\AppData');
  assert.ok(!s.includes('Max') && !s.includes('eyJhbGci'));
});

// ---------------------------------------------------------------- render engines
const loaders = require('../src/main/loaders');
process.env.ZEROW_FORCE_VULKAN = '1';
const fab = (o = {}) => ({ id: 't', loader: 'fabric', version: '1.21.11', shaders: false, ...o });

test('engine: shaders always mean OpenGL (Iris needs Sodium), even if Vulkan was chosen', () => {
  assert.strictEqual(loaders.pickEngine(fab({ shaders: true, engine: 'vulkan' })).engine, 'opengl');
  assert.strictEqual(loaders.pickEngine(fab({ shaders: true })).engine, 'opengl');
});

test('engine: explicit choices, vanilla, and a failed Vulkan start', () => {
  assert.strictEqual(loaders.pickEngine(fab({ engine: 'vulkan' })).engine, 'vulkan');
  assert.strictEqual(loaders.pickEngine(fab({ engine: 'opengl' })).engine, 'opengl');
  assert.strictEqual(loaders.pickEngine({ loader: 'vanilla' }).engine, 'vanilla');
  assert.strictEqual(loaders.pickEngine(fab({ vulkanFailed: true })).engine, 'opengl');
});

test('engine: Auto measures both engines, then keeps the faster one', () => {
  assert.strictEqual(loaders.pickEngine(fab()).engine, 'vulkan');
  assert.strictEqual(loaders.pickEngine(fab({ engineFps: { vulkan: { fps: 600 } } })).engine, 'opengl');
  assert.strictEqual(loaders.pickEngine(fab({ engineFps: { vulkan: { fps: 600 }, opengl: { fps: 450 } } })).engine, 'vulkan');
  const r = loaders.pickEngine(fab({ engineFps: { vulkan: { fps: 380 }, opengl: { fps: 520 } } }));
  assert.strictEqual(r.engine, 'opengl');
  assert.match(r.reason, /Vulkan 380 FPS, OpenGL 520 FPS/);
});

test('engine: a session only counts with 45+ focused in-world seconds', () => {
  const few = Array.from({ length: 30 }, () => ({ fps: 500, inWorld: true, focused: true }));
  assert.strictEqual(loaders.measureSession(fab(), 'vulkan', few, 0), null);
  const menu = Array.from({ length: 60 }, () => ({ fps: 900, inWorld: false, focused: true }));
  assert.strictEqual(loaders.measureSession(fab(), 'vulkan', menu, 0), null);
  const play = Array.from({ length: 60 }, (_, i) => ({ fps: 400 + i, inWorld: true, focused: true }));
  const m = loaders.measureSession(fab(), 'vulkan', play, 0);
  assert.strictEqual(m.vulkan.fps, 430);
  const again = loaders.measureSession(fab({ engineFps: m }), 'vulkan', play.map((x) => ({ ...x, fps: x.fps + 100 })), 0);
  assert.strictEqual(again.vulkan.fps, 480);       // blended with the earlier session
});

test('engine: a renderer in your own mods folder takes over', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zr-'));
  fs.mkdirSync(path.join(dir, 'mods'));
  fs.writeFileSync(path.join(dir, 'mods', 'sodium-fabric-0.8.15+mc1.21.11.jar'), '');
  assert.strictEqual(loaders.pickEngine(fab(), dir).engine, 'own');
});

test('engine: BadOptimizations config keeps vanilla tutorial hints, existing configs untouched', () => {
  const AdmZip = require('adm-zip');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zr-'));
  const jar = path.join(dir, 'badoptimizations-3.0.1.jar');
  const z = new AdmZip();
  z.addFile('bo-config-template.txt', Buffer.from('enable_lightmap_caching: {true}\nenable_remove_tutorial_if_not_demo: {true}\nconfig_version: 6\n'));
  z.writeZip(jar);
  loaders.prepareEngineConfigs(dir, [jar]);
  const cfg = fs.readFileSync(path.join(dir, 'config', 'badoptimizations.txt'), 'utf8');
  assert.match(cfg, /enable_remove_tutorial_if_not_demo: false/);
  assert.match(cfg, /enable_lightmap_caching: true/);
  fs.writeFileSync(path.join(dir, 'config', 'badoptimizations.txt'), 'mine');
  loaders.prepareEngineConfigs(dir, [jar]);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'config', 'badoptimizations.txt'), 'utf8'), 'mine');
});

test('engine: boost set has no alpha mods and nothing that needs Fabric API', () => {
  const slugs = loaders.ENGINE_SETS.boost.map((m) => m.slug);
  assert.deepStrictEqual(slugs, ['lithium', 'ferrite-core', 'badoptimizations', 'krypton', 'moonrise-opt']);
});

// ---------------------------------------------------------------- friends
const socialCore = require('../src/main/social');

test('friends: Minecraft server-id hash matches the known test values', () => {
  assert.strictEqual(socialCore.mcHash('Notch'), '4ed1f46bbe04bc756bcb17c0c7ce3e4632f06a48');
  assert.strictEqual(socialCore.mcHash('jeb_'), '-7c9d5b0044c130109a5d7b5fb5c317c02b4e28c1');
  assert.strictEqual(socialCore.mcHash('simon'), '88e16a1019277b15d58faf0541e11910eb756f6');
});

test('friends: identity proof is bound to both nonces and both certificate fingerprints', () => {
  const a = socialCore.serverIdFor('n1', 'n2', 'fpA', 'fpB');
  assert.strictEqual(a, socialCore.serverIdFor('n2', 'n1', 'fpB', 'fpA'));      // same on both ends
  assert.notStrictEqual(a, socialCore.serverIdFor('n1', 'n2', 'fpA', 'fpEVIL')); // a different connection gets a different proof
  assert.notStrictEqual(a, socialCore.serverIdFor('n1', 'n3', 'fpA', 'fpB'));
});

test('friends: peer ids and status are sanitised', () => {
  // broker ids are one-way hashes: same for dashed and plain UUIDs, never contain the UUID
  const pid = socialCore.peerIdOf('069a79f4-44e9-4726-a5be-fca90e38aaf5');
  assert.match(pid, /^zerow-[0-9a-f]{32}$/);
  assert.strictEqual(pid, socialCore.peerIdOf('069a79f444e94726a5befca90e38aaf5'));
  assert.ok(!pid.includes('069a79f4'));
  const st = socialCore.sanitizeStatus({ where: '<script>', world: 'x'.repeat(500), app: 'game' });
  assert.strictEqual(st.where, 'menu');
  assert.strictEqual(st.world.length, 80);
});

// ---------------------------------------------------------------- now playing: where it comes from
const { sourceOf } = require('../src/main/media');

test('media source: apps are named from their app id', () => {
  assert.equal(sourceOf({ app: 'Spotify.exe', title: 'x' }), 'Spotify');
  assert.equal(sourceOf({ app: 'SoundCloud.SoundCloud_abc!App', title: 'x' }), 'SoundCloud');
  assert.equal(sourceOf({ app: 'AppleInc.AppleMusicWin_nzyj5cx40ttqa!App', title: 'x' }), 'Apple Music');
  assert.equal(sourceOf({ app: 'SomethingElse', title: 'x' }), '');
});

test('media source: a browser playing SoundCloud is recognised from its window title', () => {
  const titles = ['Stream Midnight City by M83 | Listen online for free on SoundCloud - Google Chrome', 'Inbox - Mail'];
  assert.equal(sourceOf({ app: 'Chrome', title: 'Midnight City', titles }), 'SoundCloud');
  assert.equal(sourceOf({ app: 'MSEdge', title: 'Midnight City', titles: titles[0] }), 'SoundCloud');   // single title as a string
  assert.equal(sourceOf({ app: '308046B0AF4A39CB', title: 'Midnight City', titles }), 'SoundCloud'); // Firefox
});

test('media source: the window showing the track decides between several sites', () => {
  const titles = ['lofi beats - YouTube - Google Chrome', 'Stream Midnight City by M83 | Listen online for free on SoundCloud'];
  assert.equal(sourceOf({ app: 'Chrome', title: 'lofi beats', titles }), 'YouTube');
  assert.equal(sourceOf({ app: 'Chrome', title: 'Midnight City', titles }), 'SoundCloud');
  assert.equal(sourceOf({ app: 'Chrome', title: 'Something', titles }), 'Chrome');   // two sites, no match: just the browser
});

test('media source: SoundCloud keeps its name when its tab goes to the background', () => {
  const memory = new Map();
  assert.equal(sourceOf({ app: 'Chrome', title: 'Midnight City', titles: ['Midnight City by M83 | SoundCloud'] }, memory), 'SoundCloud');
  assert.equal(sourceOf({ app: 'Chrome', title: 'Next Song', titles: ['Reddit - Google Chrome'] }, memory), 'SoundCloud');
  assert.equal(sourceOf({ app: 'Chrome', title: 'A video', titles: ['A video - YouTube'] }, memory), 'YouTube');
});

test('media source: the PowerShell reader follows the playing session and lists window titles', () => {
  const { SCRIPT } = require('../src/main/media');
  assert.match(SCRIPT, /function Pick-Session/);
  assert.match(SCRIPT, /PlaybackStatus -eq 4/);
  assert.match(SCRIPT, /\[ZWin\]::Titles\('SoundCloud/);
  assert.ok(!SCRIPT.includes('GetCurrentSession() }\n  if ($s)'), 'no longer reads only the current session');
});

// ---------------------------------------------------------------- GPU focus
test('GPU focus script targets only the game pid and is a valid here-string', () => {
  const perf = require('../src/main/perf');
  const s = perf.focusScript(4321);
  assert.match(s, /\[ZerowFocus\]::Run\(4321\)$/);
  assert.match(s, /\n'@\n/);                                      // here-string closes at line start
  assert.ok(!/powercfg|reg add|HKLM/i.test(s));                   // nothing system-wide
  assert.match(perf.FOCUS_CS, /D3DKMTSetProcessSchedulingPriorityClass\(h, 4\)/);
  assert.equal(perf.focusScript('12; Remove-Item x'), perf.focusScript(12).replace('(12)', '(0)')); // pid is forced to a number
});

test('GPU focus is skipped outside Windows', async () => {
  const perf = require('../src/main/perf');
  if (process.platform === 'win32') return;
  assert.equal((await perf.focusGame(1)).ok, false);
});

test('launcher steps back and comes back', () => {
  const perf = require('../src/main/perf');
  const os = require('os');
  const { spawn } = require('child_process');
  const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 3000)']);
  try {
    assert.equal(perf.stepBack([child.pid, 999999], true), 1);
    assert.equal(os.getPriority(child.pid), os.constants.priority.PRIORITY_BELOW_NORMAL);
    perf.stepBack([child.pid], false);
    // raising priority back may need rights on Linux; on Windows it always works
    if (process.platform === 'win32') assert.equal(os.getPriority(child.pid), os.constants.priority.PRIORITY_NORMAL);
  } finally { child.kill(); }
});

// ---------------------------------------------------------------- engine tuning
test('engine tuning only on fast PCs, reverts when slow or with shaders, respects player changes', () => {
  const loaders = require('../src/main/loaders');
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zt-'));
  fs.mkdirSync(path.join(dir, 'config'));
  const vk = path.join(dir, 'config', 'vulkanmod_settings.json');
  const so = path.join(dir, 'config', 'sodium-options.json');
  const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(loaders.tuneEngine(dir, 'vulkan', { fps: 500 }), null);             // no file yet
  fs.writeFileSync(vk, JSON.stringify({ windowMode: 0, frameQueueSize: 2 }));
  fs.writeFileSync(so, JSON.stringify({ advanced: { cpu_render_ahead_limit: 3, enable_memory_tracing: false } }));
  assert.equal(loaders.tuneEngine(dir, 'vulkan', { fps: 90 }).changed, false);       // slow PC: untouched
  assert.equal(loaders.tuneEngine(dir, 'vulkan', { fps: 540 }).value, 3);
  assert.equal(read(vk).frameQueueSize, 3);
  assert.equal(read(vk).windowMode, 0);                                              // other keys kept
  assert.equal(loaders.tuneEngine(dir, 'opengl', { fps: 300 }).value, 4);
  assert.equal(read(so).advanced.enable_memory_tracing, false);
  assert.equal(loaders.tuneEngine(dir, 'opengl', { fps: 300 }, true).value, 3);      // shaders: back to default
  assert.equal(loaders.tuneEngine(dir, 'vulkan', { fps: 80 }).value, 2);            // got slow: back
  fs.writeFileSync(vk, JSON.stringify({ frameQueueSize: 5 }));                       // player's own value
  assert.equal(loaders.tuneEngine(dir, 'vulkan', { fps: 900 }).changed, false);
  assert.equal(read(vk).frameQueueSize, 5);
  assert.equal(loaders.tuneEngine(dir, 'vanilla', { fps: 900 }), null);
});

test('MoreCulling is in the OpenGL boost set only', () => {
  const { ENGINE_SETS } = require('../src/main/loaders');
  assert.ok(ENGINE_SETS.boostGl.some((m) => m.slug === 'moreculling'));
  assert.ok(!ENGINE_SETS.boost.some((m) => m.slug === 'moreculling'));
});

// ---------------------------------------------------------------- bug hunt regressions
test('file and profile names cannot escape their folder', () => {
  const { safeSegment, P } = require('../src/main/paths');
  for (const bad of ['', '.', '..', '../x', 'a/b', 'a\\b', 'x\0y']) assert.throws(() => safeSegment(bad));
  assert.equal(safeSegment('sodium 0.8.jar'), 'sodium 0.8.jar');
  assert.throws(() => P.instanceDir('../..'));
  const content = require('../src/main/content');
  assert.throws(() => content.remove('zerow-main', 'mods', '', false), /Invalid file name/);
  assert.throws(() => content.remove('zerow-main', 'mods', '..', false), /Invalid file name/);
  assert.throws(() => content.setEnabled('zerow-main', 'mods', '../../zerow.json', false, false), /Invalid file name/);
  assert.throws(() => content.list('zerow-main', 'constructor'), /Unknown content type/);
});

test('downloads: duplicates are fetched once, stalls and dead servers time out', async () => {
  const net = require('../src/main/net');
  const http = require('http');
  const fs = require('fs'), os = require('os'), path = require('path');
  let hits = 0;
  const srv = http.createServer((q, r) => { if (q.url === '/hang') return; hits++; r.end(Buffer.alloc(100, 7)); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
  try {
    const dest = path.join(dir, 'a.bin');
    await net.downloadAll([{ url: base + '/a', dest, size: 100 }, { url: base + '/a', dest, size: 100 }], null, 2);
    assert.equal(hits, 1);
    const t0 = Date.now();
    await assert.rejects(net.fetchRetry(base + '/hang', { timeoutMs: 300 }, 1), /timed out/);
    assert.ok(Date.now() - t0 < 3000);
  } finally { srv.close(); }
});

test('AI Doctor: Minecraft 26.x graphics failure and private data in logs', () => {
  const doctor = require('../src/main/doctor');
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-'));
  const r = doctor.analyzeCrash({ gameDir: dir, exitCode: 1, log: ['Failed to create backend Vulkan', 'com.mojang.renderpearl.api.device.BackendCreationException: No Vulkan capable devices'] });
  assert.deepEqual(r.findings.map((f) => f.id), ['backend']);
  const s = doctor.scrub('file:/C:/Users/Leon/x C:\\Users\\Leon\\y --accessToken abc --session token:abcdefghijklmnopqrstuvwxyz');
  assert.ok(!/Leon|abcdefghij/.test(s), s);
});

test('options changed in game are read back exactly as the profile stores them', () => {
  const perf = require('../src/main/perf');
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-'));
  fs.writeFileSync(path.join(dir, 'options.txt'), 'renderClouds:"true"\nao:true\nfov:0.0\n');
  const s = { renderDistance: 16, simulationDistance: 10, maxFps: 144, enableVsync: true, fov: 95, entityShadows: false, biomeBlendRadius: 0, particles: 2, ao: false, clouds: 'off' };
  perf.applyOptions(dir, s);
  assert.deepEqual(perf.optionsFromFile(dir), { ...s });
});

// ---------------------------------------------------------------- privacy
test('secure store: never plain text on Windows, never overwrites a file it cannot decrypt', () => {
  const secure = require('../src/main/secure-store');
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-'));
  const f = path.join(dir, 'x.bin');
  // encrypted file, key not available (plain Node): locked, and the friends store will not touch it
  fs.writeFileSync(f, Buffer.concat([secure.MAGIC, Buffer.from('ciphertext')]));
  assert.equal(secure.read(f).locked, true);
  const { Social } = require('../src/main/social');
  assert.ok(Social);
  // on Windows without encryption nothing is written at all
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'win32' });
  try {
    assert.equal(secure.plainAllowed(), false);
    assert.equal(secure.write(path.join(dir, 'y.bin'), '{"token":"secret"}'), false);
    assert.equal(fs.existsSync(path.join(dir, 'y.bin')), false);
  } finally { Object.defineProperty(process, 'platform', real); }
  // shred removes the file
  fs.writeFileSync(path.join(dir, 'z'), 'private');
  secure.shred(path.join(dir, 'z'));
  assert.equal(fs.existsSync(path.join(dir, 'z')), false);
});

test('chat never reaches saved logs or the AI Doctor; tokens are masked', () => {
  const { privateLine } = require('../src/main/launch');
  const { scrub } = require('../src/main/doctor');
  assert.equal(privateLine('[12:00] [Render thread/INFO]: [System] [CHAT] <Bob> my home is ...'), null);
  assert.equal(privateLine('Bob whispers to you: hi'), null);
  assert.match(privateLine('--accessToken abcdef123456 --version 1.21.11'), /<hidden>/);
  assert.equal(privateLine('Connecting to play.example.net, 25565'), 'Connecting to play.example.net, 25565');
  assert.equal(scrub('x\n[CHAT] <Bob> secret\ny'), 'x\ny');
});

test('privacy housekeeping: old logs removed, running ones kept, Minecraft privacy options set', () => {
  const fs = require('fs'), path = require('path');
  const { P } = require('../src/main/paths');
  const privacy = require('../src/main/privacy');
  fs.mkdirSync(P.logs, { recursive: true });
  const old = path.join(P.logs, 'game-old.log'), fresh = path.join(P.logs, 'game-new.log'), busy = path.join(P.logs, 'game-busy.log');
  for (const f of [old, fresh, busy]) fs.writeFileSync(f, 'x');
  const past = (Date.now() - 20 * 24 * 3600 * 1000) / 1000;
  fs.utimesSync(old, past, past);
  privacy.cleanupLogs();
  assert.equal(fs.existsSync(old), false);
  assert.equal(fs.existsSync(fresh), true);
  privacy.cleanupLogs({ all: true, keep: [busy] });
  assert.equal(fs.existsSync(fresh), false);
  assert.equal(fs.existsSync(busy), true);
  const g = path.join(P.root, 'privgame');
  fs.mkdirSync(g, { recursive: true });
  fs.writeFileSync(path.join(g, 'options.txt'), 'allowServerListing:true\nfov:0.0\n');
  privacy.applyGameOptions(g, { hideFromServerLists: true });
  const opts = fs.readFileSync(path.join(g, 'options.txt'), 'utf8');
  assert.match(opts, /allowServerListing:false/);
  assert.match(opts, /telemetryOptInExtra:false/);
  assert.match(opts, /fov:0\.0/);
});

test('a locked (encrypted, key not ready) accounts file is never overwritten', () => {
  const fs = require('fs');
  const { P } = require('../src/main/paths');
  const secure = require('../src/main/secure-store');
  const auth = require('../src/main/auth');
  const before = Buffer.concat([secure.MAGIC, Buffer.from('encrypted accounts')]);
  fs.writeFileSync(P.accounts, before);
  auth.addOffline('Somebody');                       // works for this session...
  assert.ok(fs.readFileSync(P.accounts).equals(before));   // ...but the encrypted file stays as it was
  fs.rmSync(P.accounts, { force: true });
});

// ---------------------------------------------------------------- private connection
test('private connection: SOCKS5 login, the IP servers see, kill switch on unsupported versions', async () => {
  const net = require('net'), http = require('http');
  const proxy = require('../src/main/proxy');
  // tiny SOCKS5 proxy with username/password
  const socks = net.createServer((c) => {
    let step = 0, buf = Buffer.alloc(0);
    c.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (step === 0 && buf.length >= 2 + buf[1]) { buf = buf.subarray(2 + buf[1]); c.write(Buffer.from([5, 2])); step = 1; }
      if (step === 1 && buf.length >= 2 && buf.length >= 3 + buf[1] + buf[2 + buf[1]]) {
        const u = buf.subarray(2, 2 + buf[1]).toString(), pl = buf[2 + buf[1]], p = buf.subarray(3 + buf[1], 3 + buf[1] + pl).toString();
        buf = buf.subarray(3 + buf[1] + pl);
        if (u !== 'me' || p !== 'pw') { c.end(Buffer.from([1, 1])); return; }
        c.write(Buffer.from([1, 0])); step = 2;
      }
      if (step === 2 && buf.length >= 5 && buf.length >= 7 + buf[4]) {
        const host = buf.subarray(5, 5 + buf[4]).toString(), port = buf.readUInt16BE(5 + buf[4]);
        buf = Buffer.alloc(0); step = 3;
        const up = net.connect(port, host === 'localhost' ? '127.0.0.1' : host, () => { c.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0])); c.pipe(up); up.pipe(c); });
        up.on('error', () => c.destroy());
      }
    });
    c.on('error', () => {});
  });
  const echo = http.createServer((q, r) => r.end('198.51.100.9'));
  await new Promise((r) => socks.listen(0, '127.0.0.1', r));
  await new Promise((r) => echo.listen(0, '127.0.0.1', r));
  try {
    const at = { host: 'localhost', port: echo.address().port };
    const good = { host: '127.0.0.1', port: socks.address().port, user: 'me', pass: 'pw' };
    assert.deepEqual(await proxy.test(good, at), { ok: true, ip: '198.51.100.9' });
    await assert.rejects(proxy.test({ ...good, pass: 'wrong' }, at), /rejected the username or password/);
    await assert.rejects(proxy.test({ ...good, port: 1 }, at), /Nothing answers|Can't reach/);
  } finally { socks.close(); echo.close(); }
  // settings
  assert.equal(proxy.fromSettings({ privateConnection: false }), null);
  assert.throws(() => proxy.fromSettings({ privateConnection: true, proxyHost: '', proxyPort: 1080 }), /address/);
  assert.throws(() => proxy.fromSettings({ privateConnection: true, proxyHost: 'x.example', proxyPort: 0 }), /port/);
  assert.equal(proxy.fromSettings({ privateConnection: true, proxyHost: 'x.example', proxyPort: 1080, proxyUser: 'u' }).host, 'x.example');
  // kill switch: a version without ZerowClient's mod is not started at all
  const config = require('../src/main/config');
  const { GameSession } = require('../src/main/launch');
  config.load();
  config.setSettings({ privateConnection: true, proxyHost: 'proxy.example', proxyPort: 1080 });
  config.upsertInstance({ id: 'vanilla-test', name: 'Vanilla', version: '1.20.1', loader: 'vanilla' });
  await assert.rejects(new GameSession().launch({ instanceId: 'vanilla-test', account: { type: 'offline', name: 'x', uuid: '0', accessToken: '0' } }), /only ZerowClient on 1\.21\.11/);
  config.setSettings({ privateConnection: false });
});
