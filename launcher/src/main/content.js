'use strict';
// Mods, resource packs and shader packs per profile: import, list (with icon/name), toggle, delete.
// While the game runs, mod changes are queued (Windows locks loaded jars) and applied on exit.
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { P, ensure, safeSegment } = require('./paths');
const loaders = require('./loaders');

const KINDS = {
  mods: { dir: 'mods', exts: ['.jar'] },
  resourcepacks: { dir: 'resourcepacks', exts: ['.zip'] },
  shaderpacks: { dir: 'shaderpacks', exts: ['.zip'] },
};

const pending = new Map(); // instanceId -> [{op, file, to}]

function kindDir(instanceId, kind) {
  if (!Object.prototype.hasOwnProperty.call(KINDS, kind)) throw new Error('Unknown content type.');
  return ensure(path.join(P.instanceDir(instanceId), KINDS[kind].dir));
}

function guessKind(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.jar') return 'mods';
  if (ext !== '.zip') return null;
  try {
    const zip = new AdmZip(file);
    const names = zip.getEntries().map((e) => e.entryName);
    if (names.some((n) => /(^|\/)shaders\/[^/]+\.(vsh|fsh|glsl|properties)$/i.test(n))) return 'shaderpacks';
    if (names.some((n) => /(^|\/)pack\.mcmeta$/.test(n))) return 'resourcepacks';
  } catch { return null; }
  return null;
}

function readMeta(file, kind) {
  const out = { file: path.basename(file), enabled: !file.endsWith('.disabled'), size: 0, name: path.basename(file).replace(/\.disabled$/, ''), description: '', icon: null };
  try { out.size = fs.statSync(file).size; } catch { /* ignore */ }
  try {
    const zip = new AdmZip(file);
    if (kind === 'mods') {
      const e = zip.getEntry('fabric.mod.json');
      if (e) {
        const j = JSON.parse(e.getData().toString('utf8').replace(/^﻿/, ''));
        out.name = j.name || j.id; out.id = j.id; out.version = j.version;
        out.description = typeof j.description === 'string' ? j.description : '';
        const icon = typeof j.icon === 'string' ? j.icon : j.icon && Object.values(j.icon).pop();
        const ie = icon && zip.getEntry(icon.replace(/^\//, ''));
        if (ie && ie.header.size < 300000) out.icon = 'data:image/png;base64,' + ie.getData().toString('base64');
      }
    } else if (kind === 'resourcepacks') {
      const root = zip.getEntries().find((x) => /(^|\/)pack\.mcmeta$/.test(x.entryName));
      if (root) {
        const prefix = root.entryName.slice(0, -'pack.mcmeta'.length);
        try {
          const j = JSON.parse(root.getData().toString('utf8').replace(/^﻿/, ''));
          const d = j.pack && j.pack.description;
          out.description = typeof d === 'string' ? d.replace(/§./g, '') : Array.isArray(d) ? d.map((x) => (typeof x === 'string' ? x : x.text || '')).join('') : (d && d.text) || '';
          out.format = j.pack && j.pack.pack_format;
        } catch { /* broken mcmeta */ }
        const png = zip.getEntry(prefix + 'pack.png');
        if (png && png.header.size < 300000) out.icon = 'data:image/png;base64,' + png.getData().toString('base64');
      }
    }
  } catch { out.broken = true; }
  return out;
}

function list(instanceId, kind) {
  const dir = kindDir(instanceId, kind);
  const managed = kind === 'mods' ? loaders.managedMods(P.instanceDir(instanceId)) : new Set();
  const exts = KINDS[kind].exts;
  const items = [];
  for (const f of fs.readdirSync(dir)) {
    const base = f.replace(/\.disabled$/, '');
    const full = path.join(dir, f);
    const st = fs.statSync(full);
    const ok = exts.includes(path.extname(base).toLowerCase()) || (kind !== 'mods' && st.isDirectory());
    if (!ok) continue;
    const meta = st.isDirectory() ? { file: f, name: f, enabled: true, size: 0, description: 'Folder pack' } : readMeta(full, kind);
    meta.managed = managed.has(f);
    meta.pending = (pending.get(instanceId) || []).find((p) => p.file === f)?.op || null;
    items.push(meta);
  }
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

/** Copies dropped files into the right folders. Returns [{file, kind}] for live reload. */
function importFiles(instanceId, files, forceKind) {
  const added = [];
  for (const src of files) {
    const kind = forceKind || guessKind(src);
    if (!kind) { added.push({ file: path.basename(src), kind: null, error: 'Not a mod, resource pack or shader pack.' }); continue; }
    const dest = path.join(kindDir(instanceId, kind), path.basename(src));
    fs.copyFileSync(src, dest);
    added.push({ file: path.basename(src), kind });
  }
  return added;
}

function queueOrRun(instanceId, running, kind, job, fn) {
  if (running && kind === 'mods') {
    const q = pending.get(instanceId) || [];
    q.push(job); pending.set(instanceId, q);
    return { queued: true };
  }
  fn();
  return { queued: false };
}

function setEnabled(instanceId, kind, file, enabled, running) {
  const dir = kindDir(instanceId, kind);
  const from = path.join(dir, safeSegment(file, 'file name'));
  const to = enabled ? from.replace(/\.disabled$/, '') : (from.endsWith('.disabled') ? from : from + '.disabled');
  if (from === to) return { queued: false };
  return queueOrRun(instanceId, running, kind, { op: enabled ? 'enable' : 'disable', file, from, to }, () => fs.renameSync(from, to));
}

function remove(instanceId, kind, file, running) {
  const full = path.join(kindDir(instanceId, kind), safeSegment(file, 'file name'));
  return queueOrRun(instanceId, running, kind, { op: 'delete', file, from: full }, () => fs.rmSync(full, { recursive: true, force: true }));
}

/** Called when the game has exited. */
function applyPending(instanceId) {
  const q = pending.get(instanceId) || [];
  pending.delete(instanceId);
  const errors = [];
  for (const j of q) {
    try {
      if (j.op === 'delete') fs.rmSync(j.from, { force: true });
      else if (fs.existsSync(j.from)) fs.renameSync(j.from, j.to);
    } catch (e) { errors.push(`${j.file}: ${e.message}`); }
  }
  return { applied: q.length, errors };
}

/** Mods added while the game runs (not loaded yet) count as staged too. */
function stagedCount(instanceId, loadedAtLaunch) {
  const now = list(instanceId, 'mods').filter((m) => m.enabled && !m.pending).map((m) => m.file);
  const added = now.filter((f) => !loadedAtLaunch.has(f)).length;
  return added + (pending.get(instanceId) || []).length;
}

module.exports = { list, importFiles, setEnabled, remove, applyPending, guessKind, stagedCount, kindDir, KINDS };
