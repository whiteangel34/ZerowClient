'use strict';
// Fabric loader installs and the Zerow FPS pack, resolved per game version from Modrinth.
const fs = require('fs');
const path = require('path');
const { P, ensure } = require('./paths');
const net = require('./net');

const FABRIC_META = 'https://meta.fabricmc.net/v2';
const MODRINTH = 'https://api.modrinth.com/v2';

// ------------------------------------------------------------------ Fabric
async function fabricGameVersions() {
  const list = await net.getJson(`${FABRIC_META}/versions/game`, { cacheFor: 60 * 60 * 1000 });
  return new Set(list.map((v) => v.version));
}

async function installFabric(gameVersion) {
  try {
    return await installFabricOnline(gameVersion);
  } catch (e) {
    // offline: play with the Fabric profile installed last time
    const local = installedFabric(gameVersion);
    if (local) return local;
    throw e;
  }
}

function installedFabric(gameVersion) {
  let names = [];
  try { names = fs.readdirSync(P.versions); } catch { return null; }
  const mine = names.filter((n) => n.startsWith('fabric-loader-') && n.endsWith('-' + gameVersion) && fs.existsSync(P.versionJson(n)));
  if (!mine.length) return null;
  mine.sort((a, b) => fs.statSync(P.versionJson(b)).mtimeMs - fs.statSync(P.versionJson(a)).mtimeMs);
  return mine[0];
}

async function installFabricOnline(gameVersion) {
  const loaders = await net.getJson(`${FABRIC_META}/versions/loader/${encodeURIComponent(gameVersion)}`, { cacheFor: 60 * 60 * 1000 });
  if (!loaders.length) throw new Error(`Fabric does not support Minecraft ${gameVersion}.`);
  const pick = (loaders.find((l) => l.loader.stable) || loaders[0]).loader.version;
  const profile = await net.getJson(`${FABRIC_META}/versions/loader/${encodeURIComponent(gameVersion)}/${pick}/profile/json`);
  ensure(P.versionDir(profile.id));
  fs.writeFileSync(P.versionJson(profile.id), JSON.stringify(profile, null, 2));
  return profile.id;
}

// ------------------------------------------------------------------ shader support (opt-in)
/**
 * FPS comes from Zerow's own code, not from other mods. The one exception is shader
 * packs: they only run on Iris, and Iris only runs on top of Sodium. So these are
 * installed only when the player turns "Shader support" on.
 */
const SHADER_SUPPORT = [
  { slug: 'sodium', name: 'Sodium' },
  { slug: 'iris', name: 'Iris Shaders' },
];

const MANAGED = '.zerow-managed.json';

async function modrinthVersion(idOrSlug, gameVersion, loader = 'fabric') {
  const q = `loaders=${encodeURIComponent(JSON.stringify([loader]))}&game_versions=${encodeURIComponent(JSON.stringify([gameVersion]))}`;
  const list = await net.getJson(`${MODRINTH}/project/${encodeURIComponent(idOrSlug)}/version?${q}`, { cacheFor: 30 * 60 * 1000 });
  if (!list.length) return null;
  return list.find((v) => v.version_type === 'release') || list.find((v) => v.version_type === 'beta') || list[0];
}

/**
 * Resolves Sodium + Iris (plus their required dependencies) for a game version.
 * Returns { files: [{project, name, filename, url, sha512, size}], skipped: [{name, reason}] }
 */
async function resolveShaderSupport(gameVersion) {
  const files = new Map();
  const skipped = [];
  const projectsDone = new Set();

  async function add(idOrSlug, displayName) {
    if (projectsDone.has(idOrSlug)) return;
    projectsDone.add(idOrSlug);
    let v;
    try { v = await modrinthVersion(idOrSlug, gameVersion); } catch (e) { skipped.push({ name: displayName, reason: e.message }); return; }
    if (!v) { skipped.push({ name: displayName, reason: `no build for ${gameVersion} yet` }); return; }
    projectsDone.add(v.project_id);
    const f = v.files.find((x) => x.primary) || v.files[0];
    files.set(v.project_id, { project: v.project_id, name: displayName, filename: f.filename, url: f.url, sha512: f.hashes.sha512, size: f.size });
    for (const d of v.dependencies || []) {
      if (d.dependency_type === 'required' && d.project_id) await add(d.project_id, d.project_id);
    }
  }

  for (const m of SHADER_SUPPORT) await add(m.slug, m.name);
  return { files: [...files.values()], skipped };
}

/**
 * Puts the resolved files into <instance>/mods (or removes them when pack is empty),
 * replacing older managed files and never touching the player's own mods.
 */
async function syncManaged(gameDir, pack, progress) {
  const modsDir = ensure(path.join(gameDir, 'mods'));
  const managedFile = path.join(modsDir, MANAGED);
  const before = fs.existsSync(managedFile) ? JSON.parse(fs.readFileSync(managedFile, 'utf8')) : [];
  const keep = new Set(pack.files.map((f) => f.filename));
  for (const old of before) if (!keep.has(old)) fs.rmSync(path.join(modsDir, old), { force: true });
  await net.downloadAll(pack.files.map((f) => ({ url: f.url, dest: path.join(modsDir, f.filename), sha512: f.sha512, size: f.size })), progress, 6);
  if (keep.size) fs.writeFileSync(managedFile, JSON.stringify([...keep], null, 2));
  else fs.rmSync(managedFile, { force: true });
  return [...keep];
}

// ------------------------------------------------------------------ render engines
/**
 * ZerowClient render engines (Fabric profiles):
 *  - vulkan: VulkanMod replaces Minecraft's OpenGL renderer with Vulkan (lowest CPU/driver
 *            overhead, highest FPS). Iris shaders only run on OpenGL, so no shaders here.
 *  - opengl: Sodium's rebuilt OpenGL renderer, plus Iris when shader support is on.
 * Both get the "boost" mods that change nothing you can see: Lithium (game logic),
 * FerriteCore (memory), BadOptimizations, Krypton, Moonrise. ImmediatelyFast (batched HUD / text / entity drawing) only on
 * OpenGL, it is not made for VulkanMod.
 * The files live in the launcher's own folder and are loaded with -Dfabric.addMods,
 * so the player's mods folder stays untouched.
 */
const ENGINE_SETS = {
  vulkan: [{ slug: 'vulkanmod', name: 'VulkanMod' }],
  opengl: [{ slug: 'sodium', name: 'Sodium' }],
  shaders: [{ slug: 'iris', name: 'Iris Shaders' }],
  boost: [
    { slug: 'lithium', name: 'Lithium' },                    // game logic, physics, AI
    { slug: 'ferrite-core', name: 'FerriteCore' },           // memory: fewer GC pauses
    { slug: 'badoptimizations', name: 'BadOptimizations' },  // skips client work that isn't needed (lightmap, particles, toasts)
    { slug: 'krypton', name: 'Krypton' },                    // faster network stack (servers)
    { slug: 'moonrise-opt', name: 'Moonrise' },              // Paper's chunk system + lighting for singleplayer: smoother loading
  ],
  boostGl: [
    { slug: 'immediatelyfast', name: 'ImmediatelyFast' },
    { slug: 'moreculling', name: 'MoreCulling' },            // skips block faces you can't see (leaves, glass, item frames)
  ],
};

// mods in the player's own folder that decide the engine for us
const OWN_RENDERERS = /^(sodium|iris|embeddium|rubidium|oculus|canvas|optifabric|vulkanmod)[-_.+]/i;

function ownRenderer(gameDir) {
  try {
    const f = fs.readdirSync(path.join(gameDir, 'mods')).find((n) => n.endsWith('.jar') && OWN_RENDERERS.test(n) && !managedMods(gameDir).has(n));
    return f || null;
  } catch { return null; }
}

/** Whether this PC has a Vulkan driver at all (VulkanMod needs Vulkan 1.2). */
function vulkanAvailable() {
  if (process.env.ZEROW_FORCE_VULKAN === '1') return true;
  if (process.platform === 'win32') {
    const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'vulkan-1.dll');
    return fs.existsSync(sys);
  }
  if (process.platform === 'linux') {
    return ['/usr/lib/x86_64-linux-gnu/libvulkan.so.1', '/usr/lib64/libvulkan.so.1', '/usr/lib/libvulkan.so.1'].some((f) => fs.existsSync(f));
  }
  return false; // macOS: OpenGL engine
}

/**
 * Decides the engine for a profile. Returns { engine, reason }.
 * inst.engine: 'auto' (default) | 'vulkan' | 'opengl'
 */
function pickEngine(inst, gameDir) {
  if (inst.loader !== 'fabric') return { engine: 'vanilla', reason: 'Vanilla profile' };
  const own = gameDir && ownRenderer(gameDir);
  if (own) return { engine: 'own', reason: `Your mods folder has ${own}` };
  const want = inst.engine || 'auto';
  if (want === 'off') return { engine: 'vanilla', reason: 'Engine mods off' };
  if (inst.shaders) return { engine: 'opengl', reason: want === 'vulkan' ? 'Shaders need OpenGL (Iris), so Vulkan is off while shaders are on' : 'Shaders on: OpenGL + Sodium + Iris' };
  if (want === 'opengl') return { engine: 'opengl', reason: 'OpenGL chosen' };
  if (want === 'vulkan') return { engine: 'vulkan', reason: 'Vulkan chosen' };
  if (inst.vulkanFailed) return { engine: 'opengl', reason: 'Vulkan did not start on this PC before' };
  if (!vulkanAvailable()) return { engine: 'opengl', reason: 'No Vulkan driver found' };
  return measuredChoice(inst);
}

/**
 * Auto mode measures instead of guessing: which engine is faster depends on the GPU and
 * driver. First launch: Vulkan. Next launch: OpenGL once, to compare. After that: the one
 * with more FPS in real gameplay on this PC (re-checked when results are close).
 */
function measuredChoice(inst) {
  const m = inst.engineFps || {};
  const v = m.vulkan, g = m.opengl;
  if (!v) return { engine: 'vulkan', reason: 'Measuring: Vulkan first (Auto compares both engines on your PC)' };
  if (!g) return { engine: 'opengl', reason: `Measuring: Vulkan did ${Math.round(v.fps)} FPS, now trying OpenGL once to compare` };
  const capped = (x) => x.cap && x.fps >= x.cap * 0.93;
  if (capped(v) && capped(g)) return { engine: 'vulkan', reason: `Both engines hit your FPS limit (${v.cap})` };
  const win = v.fps >= g.fps ? 'vulkan' : 'opengl';
  const a = Math.round(v.fps), b = Math.round(g.fps);
  return { engine: win, reason: `Measured on your PC: Vulkan ${a} FPS, OpenGL ${b} FPS` };
}

/**
 * Turns one session's stats into a stored measurement. Only focused, in-world seconds
 * count; needs at least 45 of them. Median, then blended with earlier sessions.
 */
function measureSession(inst, engine, stats, cap) {
  if (engine !== 'vulkan' && engine !== 'opengl') return null;
  const fps = stats.filter((x) => x.inWorld && x.focused !== false && x.fps > 0).map((x) => x.fps).sort((a, b) => a - b);
  if (fps.length < 45) return null;
  const med = fps[fps.length >> 1];
  const prev = (inst.engineFps || {})[engine];
  const blended = prev ? prev.fps * 0.5 + med * 0.5 : med;
  return { ...(inst.engineFps || {}), [engine]: { fps: Math.round(blended * 10) / 10, samples: fps.length + (prev ? prev.samples : 0), cap: cap || 0, at: Date.now() } };
}

async function resolveSet(list, gameVersion) {
  const files = new Map();
  const skipped = [];
  const done = new Set();
  async function add(idOrSlug, displayName) {
    if (done.has(idOrSlug)) return;
    done.add(idOrSlug);
    let v;
    try { v = await modrinthVersion(idOrSlug, gameVersion); } catch (e) { skipped.push({ name: displayName, reason: e.message }); return; }
    if (!v) { skipped.push({ name: displayName, reason: `no build for ${gameVersion}` }); return; }
    done.add(v.project_id);
    const f = v.files.find((x) => x.primary) || v.files[0];
    // dependencies arrive as bare project ids: show the file's name instead ("cloth-config", not "9s6osm5g")
    if (displayName === idOrSlug && /^[A-Za-z0-9]{8}$/.test(idOrSlug)) displayName = f.filename.replace(/\.jar$/i, '').replace(/[-_+]v?\d.*$/, '') || idOrSlug;
    files.set(v.project_id, { project: v.project_id, slug: idOrSlug, name: displayName, filename: f.filename, url: f.url, sha512: f.hashes.sha512, size: f.size });
    for (const d of v.dependencies || []) if (d.dependency_type === 'required' && d.project_id) await add(d.project_id, d.project_id);
  }
  for (const m of list) await add(m.slug, m.name);
  return { files: [...files.values()], skipped };
}

/**
 * Resolves the mod files for an engine. If VulkanMod has no build for this game
 * version, falls back to OpenGL. Returns { engine, files, skipped, reason }.
 */
async function resolveEngine(inst, gameDir) {
  const pick = pickEngine(inst, gameDir);
  if (pick.engine === 'vanilla' || pick.engine === 'own') return { ...pick, files: [], skipped: [] };
  const boost = inst.boost === false ? [] : ENGINE_SETS.boost;
  let engine = pick.engine, reason = pick.reason;
  let core = await resolveSet(engine === 'vulkan' ? ENGINE_SETS.vulkan : [...ENGINE_SETS.opengl, ...(inst.shaders ? ENGINE_SETS.shaders : [])], inst.version);
  if (engine === 'vulkan' && !core.files.length) {
    engine = 'opengl';
    reason = `VulkanMod has no build for ${inst.version}`;
    core = await resolveSet(ENGINE_SETS.opengl, inst.version);
  }
  const extra = await resolveSet([...boost, ...(engine === 'opengl' && inst.boost !== false ? ENGINE_SETS.boostGl : [])], inst.version);
  return { engine, reason, files: [...core.files, ...extra.files], skipped: [...core.skipped, ...extra.skipped] };
}

/**
 * First-run configs for engine mods, so nothing changes for the player:
 * BadOptimizations would hide vanilla's tutorial hints ("Move with W, A, S and D"),
 * so its config is created with that one option off. Existing configs are never touched.
 */
function prepareEngineConfigs(gameDir, filePaths) {
  const bo = filePaths.find((f) => /badoptimizations/i.test(path.basename(f)));
  if (!bo) return;
  const target = path.join(ensure(path.join(gameDir, 'config')), 'badoptimizations.txt');
  if (fs.existsSync(target)) return;
  try {
    const AdmZip = require('adm-zip');
    const entry = new AdmZip(bo).getEntry('bo-config-template.txt');
    if (!entry) return;
    let cfg = entry.getData().toString('utf8').replace(/\{([^}]*)\}/g, '$1');
    if (!/^config_version:/m.test(cfg)) return;          // unknown template format: leave it to the mod
    cfg = cfg.replace(/^enable_remove_tutorial_if_not_demo:\s*true/m, 'enable_remove_tutorial_if_not_demo: false');
    fs.writeFileSync(target, cfg);
  } catch { /* the mod writes its own default */ }
}

/**
 * Throughput tuning for fast PCs. Both engines limit how many frames the CPU may
 * prepare ahead of the GPU. One more frame in flight lets CPU and GPU overlap better
 * (higher FPS) at the cost of one extra frame of input delay - nothing at 240+ FPS
 * (+4 ms at most), noticeable at 60 FPS. So it is only switched on where this PC
 * really runs the engine at 240+ FPS without shaders, and switched back below 120.
 * Values the player changed in the engine's own menu are never touched.
 */
const TUNE = {
  vulkan: { file: 'vulkanmod_settings.json', path: ['frameQueueSize'], base: 2, fast: 3 },
  opengl: { file: 'sodium-options.json', path: ['advanced', 'cpu_render_ahead_limit'], base: 3, fast: 4 },
};
function tuneEngine(gameDir, engine, measured, shaders = false) {
  const t = TUNE[engine];
  if (!t) return null;
  const file = path.join(gameDir, 'config', t.file);
  if (!fs.existsSync(file)) return null;                       // the engine writes it on its first start
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  const parent = t.path.slice(0, -1).reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), cfg);
  const key = t.path[t.path.length - 1];
  if (!parent || typeof parent[key] !== 'number') return null;
  const fps = measured && measured.fps ? measured.fps : 0;
  let want = null;
  if (!shaders && fps >= 240 && parent[key] === t.base) want = t.fast;
  else if ((shaders || (fps > 0 && fps < 120)) && parent[key] === t.fast) want = t.base;
  if (want == null) return { value: parent[key], changed: false };
  parent[key] = want;
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
  return { value: want, changed: true };
}

/** Downloads engine files into the launcher's shared folder; returns their paths. */
async function ensureEngineFiles(files, progress) {
  const dir = ensure(path.join(P.root, 'engine-mods'));
  await net.downloadAll(files.map((f) => ({ url: f.url, dest: path.join(dir, f.filename), sha512: f.sha512, size: f.size })), progress, 6);
  return files.map((f) => path.join(dir, f.filename));
}

function managedMods(gameDir) {
  const f = path.join(gameDir, 'mods', MANAGED);
  return fs.existsSync(f) ? new Set(JSON.parse(fs.readFileSync(f, 'utf8'))) : new Set();
}

module.exports = { fabricGameVersions, installFabric, SHADER_SUPPORT, resolveShaderSupport, syncManaged, managedMods, modrinthVersion,
  ENGINE_SETS, pickEngine, resolveEngine, ensureEngineFiles, prepareEngineConfigs, tuneEngine, TUNE, vulkanAvailable, ownRenderer, measuredChoice, measureSession };
