'use strict';
// Privacy housekeeping: old logs are removed, Minecraft's own privacy options are set.
const fs = require('fs');
const path = require('path');
const { P } = require('./paths');

const DAY = 24 * 3600 * 1000;

function files(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(dir, e.name)); } catch { return []; }
}

function instanceDirs() {
  try { return fs.readdirSync(P.instances, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(P.instances, e.name)); } catch { return []; }
}

/**
 * Removes logs. all=false: launcher logs older than 14 days, Minecraft log archives older than
 * 30 days, crash reports older than 90 days. all=true: every log (the running game's are kept).
 * keep: paths in use right now.
 */
function cleanupLogs({ all = false, keep = [] } = {}) {
  const now = Date.now();
  const busy = new Set(keep.map((k) => path.resolve(k)));
  let removed = 0;
  const drop = (f, maxAgeDays) => {
    if (busy.has(path.resolve(f))) return;
    try {
      if (!all && now - fs.statSync(f).mtimeMs < maxAgeDays * DAY) return;
      fs.rmSync(f, { force: true });
      removed++;
    } catch { /* in use or gone */ }
  };
  for (const f of files(P.logs)) drop(f, 14);
  for (const dir of instanceDirs()) {
    for (const f of files(path.join(dir, 'logs'))) drop(f, 30);
    if (!all) for (const f of files(path.join(dir, 'crash-reports'))) drop(f, 90);
  }
  // the launcher's error log is also kept small
  const main = path.join(P.logs, 'main.log');
  try {
    const st = fs.statSync(main);
    if (st.size > 1024 * 1024) { const buf = fs.readFileSync(main); fs.writeFileSync(main, buf.subarray(buf.length - 256 * 1024)); }
  } catch { /* none */ }
  return removed;
}

/** Minecraft's own privacy options, written into options.txt before each launch. */
function applyGameOptions(gameDir, settings) {
  const file = path.join(gameDir, 'options.txt');
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean); } catch { /* first start */ }
  const set = (k, v) => {
    const i = lines.findIndex((l) => l.startsWith(k + ':'));
    if (i >= 0) lines[i] = `${k}:${v}`; else lines.push(`${k}:${v}`);
  };
  // servers list a few online player names in their server-list entry: leave yours out
  set('allowServerListing', settings.hideFromServerLists === false ? 'true' : 'false');
  // Minecraft's optional extra telemetry (the required part cannot be switched off)
  set('telemetryOptInExtra', 'false');
  fs.mkdirSync(gameDir, { recursive: true });
  fs.writeFileSync(file, lines.join('\n') + '\n');
}

module.exports = { cleanupLogs, applyGameOptions };
