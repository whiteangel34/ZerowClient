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
  assert.strictEqual(socialCore.peerIdOf('069a79f4-44e9-4726-a5be-fca90e38aaf5'), 'zerow-069a79f444e94726a5befca90e38aaf5');
  assert.strictEqual(socialCore.uuidOfPeer('zerow-069a79f444e94726a5befca90e38aaf5'), '069a79f444e94726a5befca90e38aaf5');
  assert.strictEqual(socialCore.uuidOfPeer('evil-peer'), null);
  const st = socialCore.sanitizeStatus({ where: '<script>', world: 'x'.repeat(500), app: 'game' });
  assert.strictEqual(st.where, 'menu');
  assert.strictEqual(st.world.length, 80);
});
