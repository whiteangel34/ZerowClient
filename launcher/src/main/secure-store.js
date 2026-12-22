'use strict';
// Encrypted files for private player data: accounts (login tokens), friends and chat history,
// the AI key. Uses Electron's safeStorage, which on Windows is DPAPI tied to this Windows user:
// another user, another PC or a copied file cannot read it.
//
//   write  -> "ZWE1" + encrypted bytes, written atomically
//   read   -> new format, the older raw safeStorage format, or old plain JSON (migrated on the next write)
//
// When encryption is not available (Linux without a keyring, tests), files that hold secrets are
// not written at all (kept for this session only) unless the caller allows plain text.
const fs = require('fs');

let safeStorage = null;
try { ({ safeStorage } = require('electron')); } catch { /* plain Node (tests) */ }
if (safeStorage && typeof safeStorage.encryptString !== 'function') safeStorage = null;

const MAGIC = Buffer.from('ZWE1');

function available() {
  try { return !!(safeStorage && safeStorage.isEncryptionAvailable()); } catch { return false; }
}

/** Plain text is only acceptable where Windows encryption cannot exist: never on Windows. */
function plainAllowed() {
  return process.platform !== 'win32' && !available();
}

/**
 * Reads an encrypted (or legacy) file.
 * @returns {{ text: string|null, encrypted: boolean, locked: boolean }}
 *   locked = the file is encrypted but encryption is not available right now: do not overwrite it.
 */
function read(file) {
  let raw;
  try { raw = fs.readFileSync(file); } catch { return { text: null, encrypted: false, locked: false }; }
  if (raw.length >= 4 && raw.subarray(0, 4).equals(MAGIC)) {
    if (!available()) return { text: null, encrypted: true, locked: true };
    try { return { text: safeStorage.decryptString(raw.subarray(4)), encrypted: true, locked: false }; } catch { return { text: null, encrypted: true, locked: true }; }
  }
  // older ZerowClient builds wrote safeStorage output without the marker (starts with "v10")
  if (raw.length > 3 && raw.subarray(0, 3).toString('latin1') === 'v10') {
    if (!available()) return { text: null, encrypted: true, locked: true };
    try { return { text: safeStorage.decryptString(raw), encrypted: true, locked: false }; } catch { return { text: null, encrypted: true, locked: true }; }
  }
  return { text: raw.toString('utf8'), encrypted: false, locked: false };
}

/**
 * Writes text encrypted. Returns false (and writes nothing) when it cannot be encrypted and
 * plain text is not allowed.
 */
function write(file, text, { allowPlain = plainAllowed() } = {}) {
  let data;
  if (available()) data = Buffer.concat([MAGIC, safeStorage.encryptString(text)]);
  else if (allowPlain) data = Buffer.from(text, 'utf8');
  else return false;
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.copyFileSync(tmp, file);
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
  return true;
}

function readJson(file) {
  const r = read(file);
  if (r.text == null) return { ...r, data: null };
  try { return { ...r, data: JSON.parse(r.text) }; } catch { return { ...r, data: null, damaged: true }; }
}

function writeJson(file, data, opts) { return write(file, JSON.stringify(data), opts); }

/** Overwrites a file's bytes before deleting it (best effort: SSDs and backups may keep copies). */
function shred(file) {
  try {
    const n = fs.statSync(file).size;
    if (n > 0 && n < 50 * 1024 * 1024) fs.writeFileSync(file, Buffer.alloc(n));
    fs.rmSync(file, { force: true });
  } catch { /* gone already */ }
}

module.exports = { available, plainAllowed, read, write, readJson, writeJson, shred, MAGIC };
