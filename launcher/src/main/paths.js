'use strict';
// Where everything lives. On Windows: %APPDATA%\.zerow
const path = require('path');
const os = require('os');
const fs = require('fs');

function baseDir() {
  if (process.env.ZEROW_HOME) return process.env.ZEROW_HOME;
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), '.zerow');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'zerow');
  return path.join(os.homedir(), '.zerow');
}

const root = baseDir();
const P = {
  root,
  versions: path.join(root, 'versions'),
  libraries: path.join(root, 'libraries'),
  assets: path.join(root, 'assets'),
  runtimes: path.join(root, 'runtime'),
  instances: path.join(root, 'instances'),
  cache: path.join(root, 'cache'),
  logs: path.join(root, 'launcher-logs'),
  config: path.join(root, 'zerow.json'),
  accounts: path.join(root, 'accounts.bin'),
  instanceDir: (id) => path.join(root, 'instances', safeSegment(id, 'profile id')),
  versionDir: (id) => path.join(root, 'versions', id),
  versionJson: (id) => path.join(root, 'versions', id, id + '.json'),
  versionJar: (id) => path.join(root, 'versions', id, id + '.jar'),
};

/** One plain folder/file name: no separators, no "." or "..", nothing empty. */
function safeSegment(name, what = 'name') {
  if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[\\/\0]/.test(name) || path.basename(name) !== name) {
    throw new Error(`Invalid ${what}.`);
  }
  return name;
}

function ensure(dir) { fs.mkdirSync(dir, { recursive: true }); return dir; }

module.exports = { P, ensure, safeSegment };
