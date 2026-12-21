'use strict';
// Installs Mojang's own Java runtimes (the same ones the official launcher uses),
// so every Minecraft version gets exactly the Java it was built for.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { P, ensure } = require('./paths');
const net = require('./net');

const ALL = 'https://piston-meta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';

function platformKey() {
  const a = os.arch();
  if (process.platform === 'win32') return a === 'arm64' ? 'windows-arm64' : a === 'ia32' ? 'windows-x86' : 'windows-x64';
  if (process.platform === 'darwin') return a === 'arm64' ? 'mac-os-arm64' : 'mac-os';
  return a === 'ia32' ? 'linux-i386' : 'linux';
}

/** Component name and major version the game version asks for (old versions: Java 8). */
function requiredJava(version) {
  const jv = version.javaVersion || {};
  return { component: jv.component || 'jre-legacy', major: jv.majorVersion || 8 };
}

function runtimeHome(component, platform) {
  const base = path.join(P.runtimes, component, platform, component);
  return process.platform === 'darwin' ? path.join(base, 'jre.bundle', 'Contents', 'Home') : base;
}

function javaExe(home, console = false) {
  if (process.platform === 'win32') return path.join(home, 'bin', console ? 'java.exe' : 'javaw.exe');
  return path.join(home, 'bin', 'java');
}

async function ensureRuntime(version, progress = () => {}) {
  const { component, major } = requiredJava(version);
  const all = await net.getJson(ALL, { cacheFor: 6 * 60 * 60 * 1000 });
  let platform = platformKey();
  // Some old runtimes have no ARM build: Windows/macOS run the x64 one through emulation.
  if (!(all[platform] && all[platform][component] && all[platform][component].length)) {
    if (platform === 'windows-arm64') platform = 'windows-x64';
    else if (platform === 'mac-os-arm64') platform = 'mac-os';
  }
  const list = all[platform] && all[platform][component];
  if (!list || !list.length) throw new Error(`Mojang has no ${component} (Java ${major}) for ${platform}.`);
  const info = list[0];
  const root = path.join(P.runtimes, component, platform, component);
  const stamp = path.join(P.runtimes, component, platform, '.version');

  if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === info.manifest.sha1 && fs.existsSync(javaExe(runtimeHome(component, platform)))) {
    return { home: runtimeHome(component, platform), component, major, version: info.version.name };
  }

  progress({ stage: `Java ${major}`, done: 0, total: 1 });
  const manifest = await net.getJson(info.manifest.url);
  const jobs = [];
  const links = [];
  const execs = [];
  for (const [rel, f] of Object.entries(manifest.files)) {
    const dest = path.join(root, rel);
    if (path.relative(root, dest).startsWith('..') || path.isAbsolute(path.relative(root, dest))) continue; // stay inside the runtime folder
    if (f.type === 'directory') ensure(dest);
    else if (f.type === 'link') links.push([dest, f.target]);
    else if (f.type === 'file') {
      const raw = f.downloads.raw;
      jobs.push({ url: raw.url, dest, sha1: raw.sha1, size: raw.size });
      if (f.executable) execs.push(dest);
    }
  }
  await net.downloadAll(jobs, (p) => progress({ stage: `Java ${major}`, ...p }), 12);
  if (process.platform !== 'win32') {
    for (const e of execs) fs.chmodSync(e, 0o755);
    for (const [dest, target] of links) {
      try { fs.rmSync(dest, { force: true }); fs.symlinkSync(target, dest); } catch { /* ignore */ }
    }
  }
  fs.writeFileSync(stamp, info.manifest.sha1);
  return { home: runtimeHome(component, platform), component, major, version: info.version.name };
}

module.exports = { ensureRuntime, requiredJava, javaExe, platformKey };
