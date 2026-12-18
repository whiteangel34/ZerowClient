'use strict';
// Every Minecraft version Mojang publishes: manifest, version JSON (incl. inheritsFrom
// for Fabric), libraries + natives, assets (modern, virtual and pre-1.6), log config.
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const { P, ensure } = require('./paths');
const net = require('./net');

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const RESOURCES = 'https://resources.download.minecraft.net/';
const LIBRARIES = 'https://libraries.minecraft.net/';

// ---------------------------------------------------------------- platform / rules
function osName() {
  return process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
}
function archBits() { return ['x64', 'arm64', 'ppc64', 's390x'].includes(os.arch()) ? '64' : '32'; }
function osArch() {
  // Mojang rules use "x86" for 32-bit and "arm64" for ARM.
  const a = os.arch();
  return a === 'ia32' ? 'x86' : a === 'x64' ? 'x86_64' : a;
}

function ruleMatches(rule, features) {
  if (rule.os) {
    if (rule.os.name && rule.os.name !== osName()) return false;
    if (rule.os.arch && rule.os.arch !== osArch()) return false;
    if (rule.os.version) {
      try { if (!new RegExp(rule.os.version).test(os.release())) return false; } catch { return false; }
    }
  }
  if (rule.features) {
    for (const [k, v] of Object.entries(rule.features)) if (!!features[k] !== v) return false;
  }
  return true;
}

/** Mojang rule semantics: no rules = allowed; otherwise the last matching rule decides; none matching = disallowed. */
function allowed(rules, features = {}) {
  if (!rules || !rules.length) return true;
  let result = false;
  for (const r of rules) if (ruleMatches(r, features)) result = r.action === 'allow';
  return result;
}

// ---------------------------------------------------------------- manifest + JSON
async function getManifest(force = false) {
  return net.getJson(MANIFEST, { cacheFor: force ? 0 : 10 * 60 * 1000 });
}

/** Loads (downloading if needed) a version JSON. Custom/loader versions must already be on disk. */
async function loadVersionJson(id) {
  const file = P.versionJson(id);
  const manifest = await getManifest().catch(() => null);
  const entry = manifest && manifest.versions.find((v) => v.id === id);
  if (entry) await net.download(entry.url, file, { sha1: entry.sha1 });
  if (!fs.existsSync(file)) throw new Error(`Version ${id} is not installed and could not be downloaded.`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function libKey(name) {
  // group:artifact[:version][:classifier] -> group:artifact:classifier (version-independent)
  const parts = name.split(':');
  return [parts[0], parts[1], parts[3] || ''].join(':');
}

/** Resolves inheritsFrom chains (Fabric, OptiFine-style installs) into one merged version. */
async function resolveVersion(id) {
  const child = await loadVersionJson(id);
  if (!child.inheritsFrom) return child;
  const parent = await resolveVersion(child.inheritsFrom);
  const merged = { ...parent, ...child };
  // Child libraries win over parent ones with the same group:artifact:classifier.
  // Duplicates inside one JSON are kept on purpose: vanilla lists the same artifact
  // several times with different OS rules (e.g. LWJGL 2 on macOS vs. everything else).
  const childKeys = new Set((child.libraries || []).map((l) => libKey(l.name)));
  merged.libraries = [
    ...(child.libraries || []),
    ...(parent.libraries || []).filter((l) => !childKeys.has(libKey(l.name))),
  ];
  if (parent.arguments || child.arguments) {
    merged.arguments = {
      game: [...((parent.arguments || {}).game || []), ...((child.arguments || {}).game || [])],
      jvm: [...((parent.arguments || {}).jvm || []), ...((child.arguments || {}).jvm || [])],
    };
  }
  if (child.minecraftArguments) merged.minecraftArguments = child.minecraftArguments;
  merged.id = child.id;
  merged.jar = child.jar || parent.jar || parent.id;
  merged.inheritsFrom = child.inheritsFrom;
  merged.assetIndex = parent.assetIndex;
  merged.assets = parent.assets;
  merged.downloads = parent.downloads;
  merged.javaVersion = child.javaVersion || parent.javaVersion;
  merged.logging = parent.logging;
  merged.type = parent.type;
  return merged;
}

// ---------------------------------------------------------------- libraries
function mavenPath(name, ext = 'jar') {
  // group:artifact:version[:classifier][@ext]
  let [coords, e] = name.split('@');
  if (e) ext = e;
  const [group, artifact, version, classifier] = coords.split(':');
  const file = `${artifact}-${version}${classifier ? '-' + classifier : ''}.${ext}`;
  return path.posix.join(group.replace(/\./g, '/'), artifact, version, file);
}

/** Returns { classpath: [{path,url,sha1,size}], natives: [{path,url,sha1,size,exclude}] } for this OS. */
function planLibraries(version, features = {}) {
  const classpath = [];
  const natives = [];
  for (const lib of version.libraries || []) {
    if (!allowed(lib.rules, features)) continue;
    const dl = lib.downloads || {};
    // Legacy natives: separate classifier jar that must be extracted
    if (lib.natives) {
      const cls = lib.natives[osName()];
      if (!cls) continue;
      const classifier = cls.replace('${arch}', archBits());
      const art = dl.classifiers && dl.classifiers[classifier];
      const rel = art ? art.path : mavenPath(lib.name + ':' + classifier);
      natives.push({
        path: path.join(P.libraries, rel),
        url: art ? art.url : (lib.url || LIBRARIES) + rel,
        sha1: art && art.sha1, size: art && art.size,
        exclude: (lib.extract && lib.extract.exclude) || ['META-INF/'],
      });
      if (!dl.artifact) continue; // pure natives library
    }
    if (dl.artifact) {
      if (!dl.artifact.url && !dl.artifact.path) continue;
      const rel = dl.artifact.path || mavenPath(lib.name);
      const entry = { path: path.join(P.libraries, rel), url: dl.artifact.url || LIBRARIES + rel, sha1: dl.artifact.sha1, size: dl.artifact.size };
      classpath.push(entry);
      // 1.19+ ships natives as normal artifacts named "...:natives-<os>"; extract them as well
      if (/:natives-/.test(lib.name)) natives.push({ ...entry, exclude: ['META-INF/'] });
    } else {
      // Fabric / Maven-style library: name + repository url
      const rel = mavenPath(lib.name);
      const base = lib.url ? (lib.url.endsWith('/') ? lib.url : lib.url + '/') : LIBRARIES;
      classpath.push({ path: path.join(P.libraries, rel), url: base + rel, sha1: lib.sha1, size: lib.size });
    }
  }
  return { classpath, natives };
}

function extractNatives(natives, dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  ensure(dir);
  for (const n of natives) {
    if (!fs.existsSync(n.path)) continue;
    const zip = new AdmZip(n.path);
    for (const e of zip.getEntries()) {
      if (e.isDirectory) continue;
      if ((n.exclude || []).some((x) => e.entryName.startsWith(x))) continue;
      if (!/\.(dll|so|dylib|jnilib)$/i.test(e.entryName)) continue;
      // flatten: LWJGL looks for the libraries directly in java.library.path
      fs.writeFileSync(path.join(dir, path.basename(e.entryName)), e.getData());
    }
  }
}

// ---------------------------------------------------------------- assets
async function planAssets(version) {
  const ai = version.assetIndex;
  if (!ai) return { index: null, jobs: [] };
  const indexFile = path.join(P.assets, 'indexes', ai.id + '.json');
  await net.download(ai.url, indexFile, { sha1: ai.sha1 });
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  const jobs = [];
  const seen = new Set();
  for (const obj of Object.values(index.objects)) {
    if (seen.has(obj.hash)) continue;
    seen.add(obj.hash);
    const rel = obj.hash.slice(0, 2) + '/' + obj.hash;
    jobs.push({ url: RESOURCES + rel, dest: path.join(P.assets, 'objects', rel), sha1: obj.hash, size: obj.size });
  }
  return { index, id: ai.id, jobs };
}

/** Pre-1.6 versions read loose files from <gameDir>/resources, 1.6-1.7.2 from assets/virtual/legacy. */
function materializeLegacyAssets(index, assetId, gameDir) {
  if (!index || !(index.map_to_resources || index.virtual)) return null;
  const target = index.map_to_resources ? path.join(gameDir, 'resources') : path.join(P.assets, 'virtual', assetId);
  for (const [name, obj] of Object.entries(index.objects)) {
    const dst = path.join(target, name);
    if (fs.existsSync(dst)) continue;
    ensure(path.dirname(dst));
    fs.copyFileSync(path.join(P.assets, 'objects', obj.hash.slice(0, 2), obj.hash), dst);
  }
  return target;
}

// ---------------------------------------------------------------- full install
/**
 * Makes sure everything a version needs is on disk.
 * progress({stage, done, total, bytes, totalBytes, file})
 */
async function install(versionId, progress = () => {}) {
  progress({ stage: 'Reading version', done: 0, total: 1 });
  const v = await resolveVersion(versionId);

  // client jar (for Fabric: the parent's jar)
  const jarId = v.jar || v.id;
  const jobs = [];
  if (v.downloads && v.downloads.client) {
    jobs.push({ url: v.downloads.client.url, dest: P.versionJar(jarId), sha1: v.downloads.client.sha1, size: v.downloads.client.size });
  }
  const libs = planLibraries(v, {});
  for (const l of [...libs.classpath, ...libs.natives]) jobs.push({ url: l.url, dest: l.path, sha1: l.sha1, size: l.size });

  if (v.logging && v.logging.client && v.logging.client.file) {
    const f = v.logging.client.file;
    jobs.push({ url: f.url, dest: path.join(P.assets, 'log_configs', f.id), sha1: f.sha1, size: f.size });
  }
  // de-duplicate by destination
  const unique = [...new Map(jobs.map((j) => [j.dest, j])).values()];
  await net.downloadAll(unique, (p) => progress({ stage: 'Libraries', ...p }));

  progress({ stage: 'Asset index', done: 0, total: 1 });
  const assets = await planAssets(v);
  await net.downloadAll(assets.jobs, (p) => progress({ stage: 'Assets', ...p }), 32);

  return { version: v, libs, assets };
}

module.exports = {
  getManifest, loadVersionJson, resolveVersion, install, planLibraries, extractNatives,
  materializeLegacyAssets, allowed, mavenPath, osName, archBits, osArch, libKey,
};
