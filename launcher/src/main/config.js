'use strict';
// Launcher settings and game profiles ("instances"), stored in zerow.json.
const fs = require('fs');
const crypto = require('crypto');
const { P, ensure, safeSegment } = require('./paths');

/** Versions the Zerow in-game mod (HUD, pause menu, hot reload, own FPS code) is built for. */
const ZEROW_MOD_VERSIONS = ['1.21.11'];

const DEFAULTS = {
  settings: {
    ramMode: 'auto', ramMB: 4096, gc: 'g1', priority: 'above', gpuRouting: true, powerBoost: true, gpuFocus: true, hideFromServerLists: true, guardPacks: true, guardTransfers: true, guardLinks: true, cleanOldLogs: true, privateConnection: false, proxyHost: '', proxyPort: 1080, proxyUser: '',
    afterLaunch: 'minimize', showSnapshots: false, showOld: false,
    windowW: 0, windowH: 0,
    msClientId: '',
    friendsBroker: '', friendsIce: '',
    aiModel: 'claude-sonnet-5-5',
    // Zerow's own in-game FPS code (sent to the mod through the bridge and a system property)
    occlusionCulling: true, entityDistance: 64, blockEntityDistance: 48, particleLimit: 2000, unfocusedFps: 30,
    musicWidget: true, clockWidget: true, profileWidget: true, clock24h: true,
    fxGlass: true, fxBlur: true, fxBloom: true, fxHolo: true,
  },
  instances: [
    { id: 'zerow-main', name: 'Zerow', version: '1.21.11', loader: 'fabric', shaders: false, preset: 'balanced',
      options: { renderDistance: 12, simulationDistance: 8, maxFps: 260, enableVsync: false, fov: 70 }, playtimeMs: 0, lastPlayed: 0 },
  ],
  selected: 'zerow-main',
};

let cache = null;

function merge(base, over) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over === undefined ? base : over;
  const out = { ...base };
  for (const k of Object.keys(over || {})) out[k] = k in base ? merge(base[k], over[k]) : over[k];
  return out;
}

function load() {
  if (cache) return cache;
  ensure(P.root);
  let saved = {};
  if (fs.existsSync(P.config)) {
    try { saved = JSON.parse(fs.readFileSync(P.config, 'utf8')); } catch {
      // damaged: keep a copy so profiles and playtime can be recovered, then start from defaults
      try { fs.copyFileSync(P.config, P.config + '.damaged-' + Date.now()); } catch { /* ignore */ }
    }
  }
  if (saved.ipGuard === false) {   // the old single switch: keep "off" for all three parts
    saved.guardPacks = saved.guardTransfers = saved.guardLinks = false;
  }
  delete saved.ipGuard;
  cache = merge(DEFAULTS, saved);
  return cache;
}

function save() {
  const tmp = P.config + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cache, null, 2));
  try {
    fs.renameSync(tmp, P.config);
  } catch {
    // Windows: antivirus or a backup tool can hold the file for a moment - write it directly instead
    fs.copyFileSync(tmp, P.config);
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

function setSettings(patch) { load(); cache.settings = { ...cache.settings, ...patch }; save(); return cache.settings; }

function upsertInstance(inst) {
  load();
  if (!inst.id) inst.id = 'i-' + crypto.randomBytes(4).toString('hex');
  else safeSegment(inst.id, 'profile id');
  const i = cache.instances.findIndex((x) => x.id === inst.id);
  const base = { loader: 'vanilla', shaders: false, engine: 'auto', boost: true, preset: 'balanced', options: {}, playtimeMs: 0, lastPlayed: 0 };
  if (i >= 0) cache.instances[i] = { ...cache.instances[i], ...inst };
  else cache.instances.push({ ...base, ...inst });
  save();
  return cache.instances.find((x) => x.id === inst.id);
}

function removeInstance(id) {
  load();
  if (cache.instances.length <= 1) throw new Error('You need at least one profile.');
  cache.instances = cache.instances.filter((x) => x.id !== id);
  if (cache.selected === id) cache.selected = cache.instances[0].id;
  save();
}

function select(id) { load(); if (cache.instances.some((x) => x.id === id)) { cache.selected = id; save(); } }
function instance(id) { return load().instances.find((x) => x.id === id); }
function zerowModSupported(inst) { return inst.loader === 'fabric' && ZEROW_MOD_VERSIONS.includes(inst.version); }

module.exports = { load, save, setSettings, upsertInstance, removeInstance, select, instance, zerowModSupported, ZEROW_MOD_VERSIONS };
