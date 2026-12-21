'use strict';
// Everything that makes the game faster from outside: GPU routing, JVM flags,
// memory sizing, process priority, power plan and game-option presets.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 15000, ...opts }, (err, stdout, stderr) =>
      resolve({ ok: !err, code: err ? err.code : 0, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

// ------------------------------------------------------------------ GPU routing
/**
 * Hybrid-GPU laptops (Intel/AMD iGPU + NVIDIA/AMD dGPU) often run Java on the weak
 * integrated GPU. Windows' per-app graphics preference (the same switch as
 * Settings > System > Display > Graphics) pins java/javaw to the high-performance GPU.
 */
async function routeToDedicatedGpu(exePaths) {
  if (process.platform !== 'win32') return { ok: false, reason: 'Only needed on Windows.' };
  const key = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences';
  const results = [];
  for (const exe of exePaths) {
    if (!fs.existsSync(exe)) continue;
    const r = await run('reg', ['add', key, '/v', exe, '/t', 'REG_SZ', '/d', 'GpuPreference=2;', '/f']);
    results.push({ exe, ok: r.ok });
  }
  return { ok: results.length > 0 && results.every((r) => r.ok), results };
}

async function listGpus() {
  if (process.platform !== 'win32') return [];
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion,AdapterRAM | ConvertTo-Json -Compress']);
  if (!r.ok || !r.stdout.trim()) return [];
  try {
    const j = JSON.parse(r.stdout);
    return (Array.isArray(j) ? j : [j]).map((g) => ({ name: g.Name, driver: g.DriverVersion, vram: g.AdapterRAM }));
  } catch { return []; }
}

function isIntegratedName(name = '') {
  return /intel\(r\) (u?hd|iris)|intel.*graphics|amd radeon\(tm\) graphics|radeon\(tm\) .*graphics|vega \d+ graphics|microsoft basic render/i.test(name);
}

// ------------------------------------------------------------------ power plan
const POWER_PLANS = {
  balanced: '381b4222-f694-41f0-9685-ff5bb260df2e',
  high: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c',
  saver: 'a1841308-3541-4fab-bc81-f71556f20b4a',
};
async function getPowerPlan() {
  if (process.platform !== 'win32') return null;
  const r = await run('powercfg', ['/getactivescheme']);
  const m = r.stdout.match(/([0-9a-f]{8}-[0-9a-f-]{27})\s+\((.+)\)/i);
  if (!m) return null;
  const guid = m[1].toLowerCase();
  const kind = Object.entries(POWER_PLANS).find(([, g]) => g === guid);
  return { guid, name: m[2], kind: kind ? kind[0] : 'custom' };
}
/**
 * The plan to go back to after playing is also written to disk, so it is restored even if the
 * launcher was closed (or crashed) while the game ran - otherwise Windows would stay on High performance.
 */
function powerMarker() { return path.join(require('./paths').P.root, 'restore-power-plan.txt'); }
function rememberPowerPlan(guid) { try { if (guid) fs.writeFileSync(powerMarker(), guid); else fs.rmSync(powerMarker(), { force: true }); } catch { /* ignore */ } }
async function restorePowerPlan(guid) {
  let g = guid;
  if (!g) { try { g = fs.readFileSync(powerMarker(), 'utf8').trim(); } catch { return false; } }
  if (!/^[0-9a-f-]{36}$/i.test(g)) { rememberPowerPlan(null); return false; }
  const ok = process.platform === 'win32' ? (await run('powercfg', ['/setactive', g])).ok : true;
  rememberPowerPlan(null);
  return ok;
}
async function setPowerPlan(kind) {
  if (process.platform !== 'win32' || !POWER_PLANS[kind]) return false;
  return (await run('powercfg', ['/setactive', POWER_PLANS[kind]])).ok;
}

// ------------------------------------------------------------------ priority
function setPriority(pid, level) {
  const map = { normal: os.constants.priority.PRIORITY_NORMAL, above: os.constants.priority.PRIORITY_ABOVE_NORMAL, high: os.constants.priority.PRIORITY_HIGH };
  try { os.setPriority(pid, map[level] ?? map.above); return true; } catch { return false; }
}

// ------------------------------------------------------------------ GPU focus
/**
 * Puts the game first on the graphics card while it runs:
 *  - GPU scheduling priority "High" (falls back to "Above normal"), so the game's frames
 *    are drawn before work from the browser, Discord, overlays and the launcher itself.
 *  - Windows power throttling (EcoQoS / efficiency cores, lazy timers) switched off
 *    for the game, so Windows never treats it as a background app.
 * Both only touch the game process and end with it - nothing is changed system-wide.
 */
const FOCUS_CS = `
using System;
using System.Runtime.InteropServices;
public static class ZerowFocus {
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("gdi32.dll")] static extern int D3DKMTSetProcessSchedulingPriorityClass(IntPtr h, int priorityClass);
  [StructLayout(LayoutKind.Sequential)] struct ThrottleState { public uint Version; public uint ControlMask; public uint StateMask; }
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetProcessInformation(IntPtr h, int infoClass, ref ThrottleState info, uint size);
  public static string Run(int pid) {
    IntPtr h = OpenProcess(0x0200 | 0x1000, false, pid); // SET_INFORMATION | QUERY_LIMITED_INFORMATION
    if (h == IntPtr.Zero) return "{\\"ok\\":false,\\"error\\":" + Marshal.GetLastWin32Error() + "}";
    string gpu = "none";
    try {
      if (D3DKMTSetProcessSchedulingPriorityClass(h, 4) == 0) gpu = "high";          // D3DKMT_SCHEDULINGPRIORITYCLASS_HIGH
      else if (D3DKMTSetProcessSchedulingPriorityClass(h, 3) == 0) gpu = "above";    // ..._ABOVE_NORMAL
    } catch (EntryPointNotFoundException) { }
    bool noThrottle = false;
    try {
      ThrottleState s = new ThrottleState();
      s.Version = 1; s.ControlMask = 0x1 | 0x4; s.StateMask = 0;                     // EXECUTION_SPEED | IGNORE_TIMER_RESOLUTION, both off
      noThrottle = SetProcessInformation(h, 4, ref s, 12);                           // ProcessPowerThrottling
      if (!noThrottle) { s.ControlMask = 0x1; noThrottle = SetProcessInformation(h, 4, ref s, 12); } // Windows 10
    } catch (EntryPointNotFoundException) { }
    CloseHandle(h);
    return "{\\"ok\\":true,\\"gpu\\":\\"" + gpu + "\\",\\"noThrottle\\":" + (noThrottle ? "true" : "false") + "}";
  }
}`;

function focusScript(pid) {
  return `$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition @'\n${FOCUS_CS}\n'@\n[ZerowFocus]::Run(${Number(pid) | 0})`;
}

async function focusGame(pid) {
  if (process.platform !== 'win32' || !pid) return { ok: false, reason: 'Only on Windows.' };
  const encoded = Buffer.from(focusScript(pid), 'utf16le').toString('base64');
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { timeout: 30000 });
  const line = r.stdout.trim().split(/\r?\n/).pop() || '';
  try { return JSON.parse(line); } catch { return { ok: false, reason: (r.stderr || line).trim().slice(0, 200) }; }
}

/** The launcher steps back while you play (and comes back afterwards). */
function stepBack(pids, on) {
  const level = on ? os.constants.priority.PRIORITY_BELOW_NORMAL : os.constants.priority.PRIORITY_NORMAL;
  let n = 0;
  for (const pid of pids) { try { os.setPriority(pid, level); n++; } catch { /* process gone */ } }
  return n;
}

// ------------------------------------------------------------------ memory + JVM
/**
 * Too little RAM -> stutter from constant GC. Too much -> long GC pauses and less
 * RAM for the OS/driver. These numbers follow what the big modpack launchers ship.
 */
function recommendRam({ modded = true, shaders = false, modCount = 0, totalMB = Math.floor(os.totalmem() / 1048576) } = {}) {
  let mb = modded ? 4096 : 2560;
  if (shaders) mb += 1024;
  if (modCount > 60) mb += 1024;
  if (modCount > 150) mb += 2048;
  // never take more than half the machine, never less than 2 GB
  mb = Math.min(mb, Math.floor(totalMB / 2));
  return Math.max(2048, Math.round(mb / 256) * 256);
}

/**
 * G1 tuned for a game client: short pauses, young gen sized for Minecraft's
 * allocation pattern, heap pre-touched so Windows doesn't page it in mid-game.
 * ZGC (Java 21+) is offered as an option for 8+ core CPUs.
 */
function jvmFlags(javaMajor, ramMB, gc = 'g1') {
  const flags = [`-Xms${ramMB}m`, `-Xmx${ramMB}m`];
  if (gc === 'zgc' && javaMajor >= 21) {
    flags.push('-XX:+UseZGC');
    if (javaMajor <= 22) flags.push('-XX:+ZGenerational'); // default (and only mode) from Java 23
    flags.push('-XX:+AlwaysPreTouch', '-XX:+DisableExplicitGC', '-XX:+PerfDisableSharedMem');
    return flags;
  }
  flags.push(
    '-XX:+UnlockExperimentalVMOptions',
    '-XX:+UseG1GC',
    '-XX:G1NewSizePercent=20',
    '-XX:G1ReservePercent=20',
    '-XX:MaxGCPauseMillis=50',
    `-XX:G1HeapRegionSize=${ramMB >= 12288 ? 16 : 8}M`,
    '-XX:+ParallelRefProcEnabled',
    '-XX:+DisableExplicitGC',
    '-XX:+AlwaysPreTouch',
    '-XX:+PerfDisableSharedMem',
  );
  if (javaMajor >= 17) flags.push('-XX:+UseStringDeduplication');
  return flags;
}

// ------------------------------------------------------------------ options.txt presets
const PRESETS = {
  balanced: { renderDistance: 12, simulationDistance: 8, maxFps: 260, enableVsync: false, graphics: 'fast', clouds: 'fast', entityShadows: true, biomeBlendRadius: 2, particles: 1, ao: true, entityDistanceScaling: 1.0 },
  competitive: { renderDistance: 8, simulationDistance: 6, maxFps: 260, enableVsync: false, graphics: 'fast', clouds: 'off', entityShadows: false, biomeBlendRadius: 0, particles: 1, ao: true, entityDistanceScaling: 0.75 },
  potato: { renderDistance: 5, simulationDistance: 5, maxFps: 260, enableVsync: false, graphics: 'fast', clouds: 'off', entityShadows: false, biomeBlendRadius: 0, particles: 2, ao: false, entityDistanceScaling: 0.5 },
};

function readOptions(file) {
  const map = new Map();
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) map.set(line.slice(0, i), line.slice(i + 1));
  }
  return map;
}

/** Writes values while keeping the format each key already uses in this version. */
function applyOptions(gameDir, s) {
  const file = path.join(gameDir, 'options.txt');
  const o = readOptions(file);
  const has = (k) => o.has(k);
  const setNum = (k, v) => o.set(k, String(v));
  const setBool = (k, v) => o.set(k, v ? 'true' : 'false');

  if (s.renderDistance != null) setNum('renderDistance', s.renderDistance);
  if (s.simulationDistance != null) setNum('simulationDistance', s.simulationDistance);
  if (s.maxFps != null) setNum('maxFps', s.maxFps);
  if (s.enableVsync != null) setBool('enableVsync', s.enableVsync);
  if (has('graphicsPreset')) {
    // 1.21.11+: a preset would overwrite the single values below when the game loads
    // them, so mark the settings as custom.
    o.set('graphicsPreset', '"custom"');
  } else if (s.graphics) {
    if (has('fancyGraphics') && !has('graphicsMode')) setBool('fancyGraphics', s.graphics !== 'fast');
    else setNum('graphicsMode', s.graphics === 'fast' ? 0 : s.graphics === 'fancy' ? 1 : 2);
  }
  if (s.clouds) {
    const quoted = (o.get('renderClouds') || '"').startsWith('"');
    const v = s.clouds === 'off' ? 'false' : s.clouds === 'fast' ? 'fast' : 'true';
    o.set('renderClouds', quoted ? `"${v}"` : v);
  }
  if (s.entityShadows != null) setBool('entityShadows', s.entityShadows);
  if (s.biomeBlendRadius != null) setNum('biomeBlendRadius', s.biomeBlendRadius);
  if (s.particles != null) setNum('particles', s.particles);
  if (s.ao != null) {
    const cur = o.get('ao');
    if (cur === 'true' || cur === 'false' || cur == null) setBool('ao', s.ao);
    else setNum('ao', s.ao ? 2 : 0);
  }
  if (s.entityDistanceScaling != null) setNum('entityDistanceScaling', s.entityDistanceScaling);
  if (s.fov != null) setNum('fov', ((s.fov - 70) / 40).toFixed(4)); // stored as -1..1 around 70

  fs.mkdirSync(gameDir, { recursive: true });
  fs.writeFileSync(file, [...o.entries()].map(([k, v]) => `${k}:${v}`).join('\n') + '\n');
}

/**
 * The reverse of applyOptions: the values the player left in options.txt, in the profile's format,
 * so changes made in game (pause menu or Minecraft's own Options) survive the next launch.
 */
function optionsFromFile(gameDir) {
  const o = readOptions(path.join(gameDir, 'options.txt'));
  const out = {};
  const num = (k) => { const v = Number(String(o.get(k)).replace(/"/g, '')); return Number.isFinite(v) ? v : null; };
  const bool = (k) => (o.get(k) === 'true' ? true : o.get(k) === 'false' ? false : null);
  for (const k of ['renderDistance', 'simulationDistance', 'maxFps', 'biomeBlendRadius', 'particles', 'entityDistanceScaling']) {
    if (o.has(k) && num(k) != null) out[k] = num(k);
  }
  for (const k of ['enableVsync', 'entityShadows']) if (bool(k) != null) out[k] = bool(k);
  if (o.has('ao')) { const b = bool('ao'); out.ao = b != null ? b : num('ao') > 0; }
  if (o.has('fov') && num('fov') != null) out.fov = Math.round(70 + 40 * num('fov'));
  if (o.has('renderClouds')) {
    const v = String(o.get('renderClouds')).replace(/"/g, '');
    out.clouds = v === 'false' ? 'off' : v === 'fast' ? 'fast' : 'fancy';
  }
  return out;
}

module.exports = {
  optionsFromFile,
  routeToDedicatedGpu, listGpus, isIntegratedName, getPowerPlan, setPowerPlan, setPriority, rememberPowerPlan, restorePowerPlan,
  recommendRam, jvmFlags, PRESETS, applyOptions, readOptions, run,
  focusGame, focusScript, FOCUS_CS, stepBack,
};
